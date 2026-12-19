import {RequestError} from '../security';
import {CollectionError,parseCollectionDetails,type CollectionDetails} from '../collection-error';
import {canReuseArchive} from './archived-copy';
import {recoverFromFeed} from './publisher-feed';
import type {Candidate} from '../contracts';
import type {OfficialItem} from '../reporting';
import {editorialRequestKey,unresolvedEditorialStatus} from './editorial-checkpoints';
import {MAX_SNAPSHOT_AGE_MS} from './selection';
import {isProviderOverload,generateEditorialCopy,reviewEditorialDraft,publisherFor,EditorialModelError,MAX_EDITORIAL_ATTEMPTS,MAX_RESERVED_INPUT_TOKENS} from './editorial-model';
import {collectSnapshot,collectSource} from './collect';
import {articleLogEvent} from './run-log';
import {processImage,type ImagePlan} from './image-runner';
import type {ProductionEnv,Root,Snapshot,Publication,Source} from './types';
class EditorialRetryError extends RequestError {constructor(readonly delayMs=1_000){super('Editorial generation has a bounded accounted retry available',503);}}
type BudgetScope='daily'|'monthly'|'both';
class ModelBudgetDenied extends RequestError {
 constructor(readonly scope:BudgetScope){super('Model budget limit reached; no API call made',429);}
}
const budgetEditorialStatus='summary_unavailable_budget';
type LocalRequest=(request:Request)=>Promise<Response>;
type RunEnv=ProductionEnv & {_runToken?:string;_localRequest?:LocalRequest};
export async function call(env:RunEnv,path:string,args:Record<string,unknown>={}){
 const request=new Request('https://newsroom.internal/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...args,...(env._runToken?{_runToken:env._runToken}:{})})});
 // An alarm already runs inside this object. Dispatch local storage operations
 // directly instead of making re-entrant network requests to the same object.
 // Collection batches retain separate invocations for their subrequest budgets.
 const response=await (env._localRequest&&path!=='collect-items'?env._localRequest(request):env.NEWSROOM.get(env.NEWSROOM.idFromName('production-v1')).fetch(request));
 if(!response.ok){
  const failure=await response.json() as {error:string;collection?:unknown;code?:unknown;budgetScope?:unknown};
  const scope=failure.budgetScope;
  if(path==='model-reserve'&&response.status===429&&failure.code==='model_budget_denied'&&(scope==='daily'||scope==='monthly'||scope==='both'))throw new ModelBudgetDenied(scope);
  const details=parseCollectionDetails(failure.collection);if(details)throw new CollectionError(failure.error,details);throw new RequestError(failure.error,response.status);
 }
 return response.json();
}
export function enabled(value:string|undefined,name:string){if(value!=='true')throw new RequestError(name+' is disabled pending launch authorization',503);}
export async function collect(env:ProductionEnv){
 enabled(env.MUTATIONS_ENABLED,'Mutations');enabled(env.LIVE_FETCH_ENABLED,'Live collection');
 const root=await call(env,'root') as Root;const snapshot=await collectSnapshot(root,async(ids,at)=>{
  const items:(OfficialItem|null)[]=[];
  // Each private DO invocation makes at most 32 external requests. The parent
  // only performs discovery plus eight internal calls, below the Free limit.
  for(let i=0;i<ids.length;i+=32)items.push(...await call(env,'collect-items',{ids:ids.slice(i,i+32),at}) as (OfficialItem|null)[]);
  return items;
 });
 await call(env,'snapshot',{snapshot});return snapshot;
}
export async function sourceFor(env:ProductionEnv,generatedAt:unknown,id:unknown){
 enabled(env.LIVE_FETCH_ENABLED,'Live source collection');
 const snapshot=await call(env,'selection',{generatedAt}) as Snapshot;
 const existing=await call(env,'get-source',{generatedAt,id}) as Source|null;
 const source=existing??await call(env,'source',{generatedAt,source:await collectSource(snapshot,Number(id))}) as Source;
 return {source,snapshot};
}
function positiveConfig(value:string|undefined,name:string,integer=false){
 const n=Number(value);if(!value||!Number.isFinite(n)||n<=0||(integer&&!Number.isSafeInteger(n)))throw new RequestError(name+' must be explicitly configured',503);return n;
}
async function writeCopy(env:RunEnv,source:Source,selected:Candidate){
 const model=env.EDITORIAL_MODEL||'gpt-6-luna';
 const maxOutputTokens=env.MODEL_MAX_OUTPUT_TOKENS?positiveConfig(env.MODEL_MAX_OUTPUT_TOKENS,'Output token bound',true):1024;
 if(maxOutputTokens>4096)throw new RequestError('Output token bound exceeds policy',503);
 let result:Awaited<ReturnType<typeof generateEditorialCopy>>;
 if(source.kind==='unavailable'||source.kind==='archived_summary')result=await generateEditorialCopy(source,selected,{apiKey:'',model,maxOutputTokens});
 else{
  enabled(env.MODEL_API_ENABLED,'Model API');if(!env.OPENAI_API_KEY)throw new RequestError('OpenAI credential is not configured',503);
  const inputPrice=positiveConfig(env.MODEL_INPUT_USD_PER_MILLION,'Verified input price'),outputPrice=positiveConfig(env.MODEL_OUTPUT_USD_PER_MILLION,'Verified output price');
  const dailyLimit=positiveConfig(env.MODEL_DAILY_LIMIT_MICRO_USD,'Approved daily model spending limit',true),monthlyLimit=positiveConfig(env.MODEL_MONTHLY_LIMIT_MICRO_USD,'Approved monthly model spending limit',true);
  const cost=Math.ceil(MAX_RESERVED_INPUT_TOKENS*inputPrice+maxOutputTokens*outputPrice);
  // Request-policy identity includes the corrected transport and copy-format policy.
  // Historical reservations remain counted and cannot be silently refunded.
  const key=await editorialRequestKey(env,selected,source),identity={key,generatedAt:source.generatedAt,storyId:selected.id};
  const reserve={...identity,cost,dailyLimit,monthlyLimit};
  type CopyResult=Awaited<ReturnType<typeof generateEditorialCopy>>;
  const reserveCopy=()=>call(env,'model-reserve',reserve) as Promise<{state:string;created?:boolean;retryAt?:number;attempt?:number;retryable?:boolean;draft?:unknown;receipt?:unknown;result?:CopyResult}>;
  const withoutSummary=(error:unknown)=>{
   if(!(error instanceof ModelBudgetDenied))throw error;
   console.info(JSON.stringify({event:'hacker_times.editorial_budget_fallback',scope:error.scope,generatedAt:source.generatedAt,storyId:selected.id}));
   return generateEditorialCopy({...source,kind:'unavailable',status:budgetEditorialStatus},selected,{apiKey:'',model,maxOutputTokens});
  };
  let reservation:Awaited<ReturnType<typeof reserveCopy>>;
  try{reservation=await reserveCopy();}catch(error){return withoutSummary(error);}
  if(reservation.state==='unknown_resolved'||(reservation.state==='reserved'&&'unknownResolvedAt' in reservation)){
   return generateEditorialCopy({...source,kind:'unavailable',status:unresolvedEditorialStatus},selected,{apiKey:'',model,maxOutputTokens});
  }
  if(reservation.state==='reserved'&&reservation.receipt){
   const saved=await call(env,'model-editorial-settle',identity) as {result:CopyResult};
   reservation={state:'completed',result:saved.result};
  }
  if(reservation.state==='reserved'&&!reservation.created){
   const recovery=await call(env,'model-rejected',{key,generatedAt:source.generatedAt,storyId:selected.id}) as {recovered:boolean;retryable:boolean};
   if(recovery.recovered){try{reservation=await reserveCopy();}catch(error){return withoutSummary(error);}}
  }
  if(reservation.state==='completed'&&reservation.result){
   // Reuse editorial copy, never old selection metadata. A history candidate
   // can omit hnPage/hnRank, so spreading it over the old story leaves stale keys.
   const {headline,summary,shortSummary,summarySource,publisher,image,imageAlt,imageCredit,articleStatus}=reservation.result.story;
   result={...reservation.result,story:{...selected,headline,summary,shortSummary,summarySource,publisher,image,imageAlt,imageCredit,articleStatus}};
  }else if(reservation.state==='failed'&&reservation.draft){
   try{result=reviewEditorialDraft(source,selected,reservation.draft);}
   catch{throw new RequestError('Retained editorial draft still fails validation; no API call made',409);}
  }else{
   if(!reservation.created&&reservation.state==='failed'&&reservation.retryable&&reservation.retryAt&&reservation.retryAt>Date.now()&&(reservation.attempt??1)<MAX_EDITORIAL_ATTEMPTS)throw new EditorialRetryError(Math.min(60_000,Math.max(1_000,reservation.retryAt-Date.now())));
   if(!reservation.created)throw new RequestError(reservation.state==='failed'?'Editorial output retry limit reached':'Prior model call has an uncertain outcome; review usage before any retry',409);
   try{result=await generateEditorialCopy(source,selected,{apiKey:env.OPENAI_API_KEY,model,maxOutputTokens});}
   catch(error){
    await call(env,'failure',{generatedAt:source.generatedAt,storyId:selected.id,kind:error instanceof EditorialModelError?error.kind:'transient',details:error instanceof EditorialModelError?error.details:null});
    if(error instanceof EditorialModelError&&((error.kind==='validation'&&error.details?.phase==='http'&&error.details.httpStatus===403)||isProviderOverload(error.kind,error.details))){
     const rejected=await call(env,'model-rejected',{key,generatedAt:source.generatedAt,storyId:selected.id}) as {retryable:boolean};
     if(rejected.retryable)throw new EditorialRetryError(isProviderOverload(error.kind,error.details)?30_000*2**((reservation.attempt??1)-1):1_000);
    }
    if(error instanceof EditorialModelError&&error.kind==='validation'&&error.usage&&error.details?.phase==='output'){
     const failed=await call(env,'model-failed',{key,generatedAt:source.generatedAt,storyId:selected.id,draft:error.draft,actualCost:Math.ceil(error.usage.inputTokens*inputPrice+error.usage.outputTokens*outputPrice)}) as {retryable:boolean};
     if(failed.retryable)throw new EditorialRetryError();
    }
    throw new RequestError(error instanceof EditorialModelError&&error.kind==='safety_stop'?'Editorial safety stop recorded; no retry or fallback':'Editorial generation failed; reservation retained for review',503);
   }
   if(result.requested){
    await call(env,'model-editorial-receipt',{...identity,result});
    await call(env,'model-editorial-settle',identity);
   }else{
    await call(env,'model-complete',{key,result,actualCost:0});
   }
  }
 }
 return result;
}
export async function summarize(env:RunEnv,args:Record<string,unknown>){
 let source:Source|undefined;
 let phase:'source_error'|'editorial_error'|'recovery_error'|'stage_error'='source_error';
 const log=(outcome:Parameters<typeof articleLogEvent>[0],details:unknown)=>console.info(JSON.stringify(articleLogEvent(outcome,details)));
 try{
  const initial=await sourceFor(env,args.generatedAt,args.id);
  source=initial.source;
  phase='editorial_error';
  const selected=initial.snapshot.selectedStories.find(x=>x.id===initial.source.id)!;
  const status=await call(env,'status',{generatedAt:source.generatedAt}) as {articles:{id:number;revision:number}[]};
  const staged=status.articles.find(x=>x.id===selected.id);if(staged)return {id:selected.id,revision:staged.revision,unchanged:true};
  let result=await writeCopy(env,source,selected);
  // Only insufficient source evidence can trigger a different source and a
  // new paid reservation. A budget-denied story is already a final fallback.
  if(result.story.summarySource==='unavailable'&&source.kind!=='hn_post'&&source.kind!=='publisher_feed'&&
     !['unavailable_http_404','unavailable_http_410','fetch_url_rejected'].includes(source.status)&&result.story.articleStatus!==unresolvedEditorialStatus&&result.story.articleStatus!==budgetEditorialStatus){
   phase='recovery_error';
   const pin={generatedAt:source.generatedAt,id:source.id,sourceFingerprint:source.fingerprint};
   let recovered:Source|null=null;
   if(source.kind==='unavailable'&&canReuseArchive(selected))recovered=await call(env,'recover-archive',pin) as Source|null;
   if(!recovered){
    const feed=await recoverFromFeed(selected.url,source.generatedAt,source.feedUrl);
    if(feed)recovered=await call(env,'recover-feed',{...pin,...feed}) as Source;
   }
   if(recovered){source=recovered;phase='editorial_error';result=await writeCopy(env,source,selected);}
  }
  // The Sites newspaper uses concise decks. Reuse the fully authored compact
  // sentence rather than clipping the long summary or making another API call.
  // Publisher identity comes from this pinned source, including cached copy.
  const story={...result.story,publisher:publisherFor(selected,source),summary:result.story.shortSummary??result.story.summary};
  phase='stage_error';
  const receipt=await call(env,'stage',{generatedAt:source.generatedAt,story,sourceFingerprint:source.fingerprint});
  if(!story.summary){if(story.articleStatus!==budgetEditorialStatus)log(story.articleStatus===unresolvedEditorialStatus?'editorial_unresolved':'insufficient_source',source);}
  else if(source.htmlRedirect||source.kind==='publisher_feed'||source.kind==='archived_summary')log('recovered',source);
  return receipt;
 }catch(error){
  log(phase,source??args);
  throw error;
 }
}
// Hard article count plus a soft deadline leave ample room below cron's wall limit.
// A source request can take 40s and a model request 25s; no new article after 90s.
export async function runEdition(env:ProductionEnv,localRequest?:LocalRequest){
 enabled(env.AUTO_EDITORIAL_ENABLED,'Automatic editorial workflow');
 enabled(env.MUTATIONS_ENABLED,'Mutations');
 const execution:RunEnv={...env,...(localRequest?{_localRequest:localRequest}:{})};
 const claim=await call(execution,'run-claim') as {claimed:boolean;token:string;collectionDeferred?:boolean};
 if(!claim.claimed)return {published:false,...(claim.collectionDeferred?{checkpoint:'collection_wait'}:{busy:true})};
 const scoped:RunEnv={...execution,_runToken:claim.token},started=Date.now();let continuationDelayMs=30*60_000;
 let collectionFailure:{httpStatus:number;details:CollectionDetails|null}|undefined;
 try{
  const status=await call(scoped,'status') as {pending:string|null};
  // Collection is its own checkpoint: never combine it with an editorial batch.
  if(!status.pending){
   try{const snapshot=await collect(scoped);continuationDelayMs=1_000;return {published:false,generatedAt:snapshot.generatedAt,checkpoint:'collected'};}
   catch(error){
    // No pinned batch exists yet, so the ordinary pending-batch alarm cannot
    // recover this failure. Retain fixed diagnostics and let storage bound retries.
    collectionFailure={httpStatus:error instanceof RequestError?error.status:500,details:error instanceof CollectionError?parseCollectionDetails(error.details):null};
    throw error;
   }
  }
  if(Date.now()-Date.parse(status.pending)>MAX_SNAPSHOT_AGE_MS)return {published:false,generatedAt:status.pending,checkpoint:'expired'};
  const snapshot=await call(scoped,'selection',{generatedAt:status.pending}) as Snapshot;
  const before=await call(scoped,'status',{generatedAt:snapshot.generatedAt}) as {missingIds:number[];cursor:number|null};
  const allIds=snapshot.selectedStories.map(x=>x.id),cursor=before.cursor===null?-1:allIds.indexOf(before.cursor);
  const ordered=[...allIds.slice(cursor+1),...allIds.slice(0,cursor+1)].filter(id=>before.missingIds.includes(id));
  const blockedIds:number[]=[];let attempted=0,retryDelay=0;
  for(const id of ordered){
   if(attempted>=3||Date.now()-started>=90_000)break;
   attempted++;
   await call(scoped,'run-progress',{generatedAt:snapshot.generatedAt,id});
   try{await summarize(scoped,{generatedAt:snapshot.generatedAt,id});}
   catch(error){
    const check=await call(scoped,'status',{generatedAt:snapshot.generatedAt}) as {safetyStop:unknown};
    if(check.safetyStop)throw error;
    if(error instanceof EditorialRetryError)retryDelay=Math.max(retryDelay,error.delayMs);
    // Keep every required article. Independent missing articles may progress,
    // but unknown reservations are never retried and prevent complete publication.
    if(error instanceof RequestError&&(error.status===409||error.status===502||error.status===503)){blockedIds.push(id);continue;}
    throw error;
   }
  }
  const after=await call(scoped,'status',{generatedAt:snapshot.generatedAt}) as {missingIds:number[]};
  if(after.missingIds.length<before.missingIds.length||retryDelay)continuationDelayMs=retryDelay||1_000;
  if(after.missingIds.length)return {published:false,generatedAt:snapshot.generatedAt,attempted,blockedIds,missingIds:after.missingIds,checkpoint:'staged'};
  // Start discussions in a fresh invocation after the final article. Each
  // checkpoint collects at most four threads, independent of reader visits.
  if(attempted){continuationDelayMs=1_000;return {published:false,generatedAt:snapshot.generatedAt,attempted,blockedIds,missingIds:[],checkpoint:'staged'};}
  const image=await call(scoped,'image-next',{generatedAt:snapshot.generatedAt}) as ImagePlan;
  if(!image.complete){
   await processImage(scoped,image,(path,args)=>call(scoped,path,args));
   continuationDelayMs=1_000;return {published:false,generatedAt:snapshot.generatedAt,checkpoint:'images'};
  }
  const discussions=await call(scoped,'prepare-discussions',{generatedAt:snapshot.generatedAt}) as {complete:boolean};
  if(!discussions.complete){continuationDelayMs=1_000;return {published:false,generatedAt:snapshot.generatedAt,checkpoint:'discussions'};}
  const validation=await call(scoped,'validate',{generatedAt:snapshot.generatedAt});
  if(env.PUBLICATION_ENABLED!=='true')return {validation,published:false};
  const publication=await call(scoped,'publish',{generatedAt:snapshot.generatedAt});
  const persisted=await call(scoped,'edition') as Publication;
  return {publication,verifiedVersion:persisted.version,generatedAt:persisted.edition.generatedAt};
 }finally{await call(scoped,'run-release',{continuationDelayMs,...(collectionFailure?{collectionFailure}:{})});}
}
