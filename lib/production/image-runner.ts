import {EditorialModelError,MAX_RESERVED_INPUT_TOKENS} from './editorial-model';
import {fetchImage,reviewImage,imageReviewKey,IMAGE_POLICY,IMAGE_OUTPUT_TOKENS,UnusablePublisherImage,type ImageResult} from './images';
import {generateIllustration,illustrationKey,type IllustrationResult} from './illustrations';
import type {ProductionEnv,Source,Staged} from './types';
type Operation=(path:string,args?:Record<string,unknown>)=>Promise<unknown>;
export type ImagePlan={complete:boolean;source?:Source;id?:number;illustrate?:Staged['story']};
const budgetRejected=(error:unknown)=>error instanceof Error&&'status' in error&&error.status===429;

/** Publisher images take precedence, including article-body alternatives. */
export async function processImage(env:ProductionEnv,plan:ImagePlan,op:Operation){
 const source=plan.source!,identity={generatedAt:source.generatedAt,id:plan.id};
 const done=(args:Record<string,unknown>={})=>op('image-done',{...identity,...args});
 if(env.MODEL_API_ENABLED!=='true'||!env.OPENAI_API_KEY)return done();
 const model=env.EDITORIAL_MODEL||'gpt-6-luna';
 const inputPrice=Number(env.MODEL_INPUT_USD_PER_MILLION),outputPrice=Number(env.MODEL_OUTPUT_USD_PER_MILLION);
 const dailyLimit=Number(env.MODEL_DAILY_LIMIT_MICRO_USD),monthlyLimit=Number(env.MODEL_MONTHLY_LIMIT_MICRO_USD);
 if(![inputPrice,outputPrice,dailyLimit,monthlyLimit].every(x=>Number.isFinite(x)&&x>0))return done();
 const deadline=Date.now()+45_000;
 let unresolved=false;
 const usableEvidence:({url:string;unusable:true}|{url:string;reviewKey:string;hash:string})[]=[];
 for(const url of [source.imageCandidate,...(source.imageAlternatives??[])].filter((s):s is string=>!!s)){
  if(Date.now()>=deadline){unresolved=true;break;}
  let asset;try{asset=await fetchImage(url);}catch(error){
   if(error instanceof UnusablePublisherImage)usableEvidence.push({url,unusable:true});else unresolved=true;
   continue;
  }
  const candidate={...source,imageCandidate:url},key=await imageReviewKey(candidate,model,asset.hash);
  const cost=Math.ceil(MAX_RESERVED_INPUT_TOKENS*inputPrice+IMAGE_OUTPUT_TOKENS*outputPrice);
  let reservation:{state:string;created?:boolean;result?:ImageResult};
  try{reservation=await op('model-reserve',{key,cost,dailyLimit,monthlyLimit}) as typeof reservation;}
  catch(error){if(budgetRejected(error))return done();throw error;}
  let result=reservation.result;
  if(reservation.state!=='completed'){
   if(!reservation.created){unresolved=true;continue;}
   let usage;
   try{const reviewed=await reviewImage(candidate,asset,{apiKey:env.OPENAI_API_KEY,model,maxOutputTokens:IMAGE_OUTPUT_TOKENS});result=reviewed.result;usage=reviewed.usage;}
   catch(error){
    // A refusal or failed review is not evidence that the publisher lacks a usable image.
    if(!(error instanceof EditorialModelError)||!error.usage){unresolved=true;continue;}
    usage=error.usage;result={approved:false,alt:'',policy:IMAGE_POLICY,hash:asset.hash,indeterminate:true};
   }
   await op('model-complete',{key,result,actualCost:Math.ceil(usage.inputTokens*inputPrice+usage.outputTokens*outputPrice)});
  }
  if(result?.approved)return done({key,asset});
  if(!result||result.indeterminate)unresolved=true;
  else usableEvidence.push({url,reviewKey:key,hash:asset.hash});
 }
 if(!plan.illustrate||unresolved||env.EDITORIAL_ILLUSTRATION_ENABLED!=='true')return done();
 const key=await illustrationKey(source.url);
 let slot:{state:string;result?:IllustrationResult};
 try{slot=await op('illustration-reserve',{...identity,key,publisherChecks:usableEvidence}) as typeof slot;}
 catch(error){if(budgetRejected(error))return done();throw error;}
 if(slot.state==='completed'&&slot.result)return done({illustrationKey:key});
 if(slot.state!=='created')return done();
 let generated;
 try{generated=await generateIllustration(source,plan.illustrate,{apiKey:env.OPENAI_API_KEY,model,maxOutputTokens:384},env.OPENAI_ILLUSTRATION_API_KEY||env.OPENAI_API_KEY,async retryReason=>{
  try{
   const retry=await op('illustration-reserve',{...identity,key,publisherChecks:usableEvidence,retryReason}) as {state:string};
   return retry.state==='created';
  }catch(error){if(budgetRejected(error))return false;throw error;}
 });}
 catch(error){
  console.warn(JSON.stringify({event:'editorial_illustration_skipped',reason:error instanceof EditorialModelError?error.kind:'invalid_or_timeout'}));
  return done();
 }
 if(!generated)return done();
 return done({illustrationKey:key,illustration:generated});
}
