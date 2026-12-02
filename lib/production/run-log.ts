import {RequestError} from '../security';
import {CollectionError,parseCollectionDetails} from '../collection-error';

type Trigger='cron'|'alarm';
const record=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
const size=(value:unknown)=>Array.isArray(value)?value.length:null;
const timestamp=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)?value:null;
const version=(value:unknown)=>typeof value==='string'&&/^e-[a-f0-9]{24}$/.test(value)?value:null;

/** Fixed allowlist: never serialize a result, error, source, header or provider body. */
export function runLogEvent(trigger:Trigger,value:unknown,errorStatus?:number){
 const result=record(value),publication=record(result.publication),validation=record(result.validation);
 const blocked=size(result.blockedIds),remaining=size(result.missingIds);
 const outcome=errorStatus!==undefined?'failed':publication.published===true?'published':result.busy===true?'busy':result.checkpoint==='collected'?'collected':['deduplicated','collection_wait'].includes(String(result.checkpoint))?'skipped':result.checkpoint==='pending'?'pending':result.checkpoint==='expired'?'blocked':['discussions','images'].includes(String(result.checkpoint))?'progress':result.checkpoint==='staged'?(blocked?'blocked':'progress'):validation.valid===true?'validated':'completed';
 return {event:'hacker_times.background_run',trigger,outcome,generatedAt:timestamp(result.generatedAt),publicationVersion:version(publication.version??result.verifiedVersion),attempted:count(result.attempted),remaining,blocked,httpStatus:errorStatus!==undefined&&Number.isInteger(errorStatus)&&errorStatus>=400&&errorStatus<=599?errorStatus:null};
}

export async function observeRun(trigger:Trigger,operation:()=>Promise<unknown>,write:(line:string)=>void=line=>console.info(line)){
 let result:unknown;
 try{result=await operation();}
 catch(error){
  write(JSON.stringify({...runLogEvent(trigger,null,error instanceof RequestError?error.status:500),...(error instanceof CollectionError?{collection:parseCollectionDetails(error.details)}:{})}));
  // Cloudflare also logs uncaught errors. Do not let an upstream exception's
  // message/cause/stack include source text, credentials or provider payloads.
  throw new Error('Hacker Times background run failed; inspect private stored state.');
 }
 write(JSON.stringify(runLogEvent(trigger,result)));
}

type ArticleOutcome='insufficient_source'|'editorial_unresolved'|'source_error'|'editorial_error'|'recovery_error'|'stage_error'|'recovered';
const knownSourceStatus=new Set([
 'fetched','hn_self_post','source_unavailable','insufficient_source_text','temporarily_rate_limited',
 'fetch_timeout','fetch_network_error','fetch_request_limit','fetch_body_timeout','fetch_body_error',
 'fetch_body_too_large','fetch_url_rejected','fetch_redirect_missing','fetch_redirect_limit',
 'fetch_processing_failed','fetch_decode_failed','non_html','invalid_pdf','pdf_extraction_failed','pdf_no_extractable_text',
]);
/** Emit only fixed codes and numeric identifiers; never URL, source text or provider payload. */
export function articleLogEvent(outcome:ArticleOutcome,value:unknown){
 const row=record(value),status=typeof row.status==='string'?row.status:'';
 return {event:'hacker_times.article_summary',outcome,generatedAt:timestamp(row.generatedAt),storyId:count(row.id),
  sourceStatus:knownSourceStatus.has(status)||/^unavailable_http_[45][0-9]{2}$/.test(status)?status:null,
  recovery:row.kind==='publisher_feed'?'publisher_feed':row.kind==='archived_summary'?'archived_summary':row.htmlRedirect===true?'html_refresh':null};
}
