import {WorkerEntrypoint} from 'cloudflare:workers';
import {developingRoute,developingList,developingRequest} from '../lib/developing-news/routes';
import {withDevelopingNews} from '../lib/developing-news/render';
export {DevelopingNews} from '../lib/developing-news/tracker';
import {assetResponse} from '../lib/asset-response';
import {secureResponse,RequestError} from '../lib/security';
import {withSubmissionAges} from '../lib/submission-age-document';
import {withFooterTimestamp} from '../lib/footer-timestamp';
import {withSectionHeadingLinks} from '../lib/section-heading-document';
import {withMobileSections} from '../lib/mobile-sections-document';
import {withCurrentDiscussionReader} from '../lib/discussion-reader-document';
import {createCommentsService} from '../lib/comments-core';
import type {ProductionEnv,Publication} from '../lib/production/types';
import {observeRun} from '../lib/production/run-log';
import {readinessResponse} from '../lib/production/readiness';
import {call,enabled,collect,runEdition} from '../lib/production/runner';
import type {ImageAsset} from '../lib/production/images';
import type {PublisherRecoveryStatus} from '../lib/publisher-recovery';
export {Newsroom} from '../lib/production/newsroom';

// Only the monitor's named service binding reaches this read-only entrypoint.
export class PublisherRecoveryObserver extends WorkerEntrypoint<ProductionEnv> {
 async read():Promise<PublisherRecoveryStatus>{
  return await call(this.env,'publisher-recovery-status') as PublisherRecoveryStatus;
 }
}
const comments=createCommentsService({readDevelopingStory:async(request,bindings,threadId)=>{
 try{const query=new URLSearchParams({threadId,storyId:new URL(request.url).searchParams.get('storyId')!});const response=await developingRequest(bindings as unknown as ProductionEnv,'/comments-context?'+query);return response.ok?await response.json() as {stories:{id:number}[]}:null;}catch{return null;}
},readEdition:async(_req,bindings,date,version)=>{
 try{const p=await call(bindings as unknown as ProductionEnv,'edition',{...(date?{date}:{}),...(version?{version}:{})}) as Publication;return ((!version||version===p.version)&&(!date||date===p.edition.editionDate))?p.edition:null;}catch{return null;}
}});
const worker={
 async fetch(request:Request,env:ProductionEnv):Promise<Response>{
  try{
   const url=new URL(request.url),path=url.pathname;let response:Response;
   // Manual administration is removed, not replaced with weaker authentication.
   // Return before reading headers/body or touching the private namespace.
   let decodedPath=path;try{decodedPath=decodeURIComponent(path);}catch{/* Invalid paths are not admin routes. */}
   if(decodedPath==='/admin'||decodedPath.startsWith('/admin/'))return secureResponse(new Response(request.method==='HEAD'?null:'Not found',{status:404,headers:{'Cache-Control':'no-store'}}));
    if(!['GET','HEAD'].includes(request.method))throw new RequestError('Method not allowed',405);
    const developing=await developingRoute(request,env);
    if(developing)response=developing;
    else if(path==='/healthz')response=Response.json({mode:'production',publicationEnabled:env.PUBLICATION_ENABLED==='true',scheduleEnabled:env.SCHEDULE_ENABLED==='true',editorialIllustrationEnabled:env.EDITORIAL_ILLUSTRATION_ENABLED==='true'});
    else if(path==='/readyz')response=await readinessResponse(env);
    else if(/^\/images\/[a-f0-9]{64}$/.test(path)){
     const hash=path.slice('/images/'.length),asset=await call(env,'image',{hash}) as ImageAsset;
     const headers={'Content-Type':asset.mime,'Cache-Control':'public, max-age=31536000, immutable',ETag:'"'+hash+'"'};
     response=request.headers.get('if-none-match')===headers.ETag?new Response(null,{status:304,headers}):new Response(Uint8Array.from(atob(asset.base64),x=>x.charCodeAt(0)),{headers});
    }
    else if(path==='/api/archive')response=Response.json(await call(env,'archive'));
    else if(path==='/'||path==='/api/edition'){
     const date=url.searchParams.get('date');if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new RequestError('Invalid date');
     const p=await call(env,'edition',date?{date}:{}) as Publication;
     const html=path==='/'?withCurrentDiscussionReader(withMobileSections(withSectionHeadingLinks(withFooterTimestamp(withSubmissionAges(p.html,p.edition))))):'';
     response=path==='/'?new Response(env.DEVELOPING_NEWS?withDevelopingNews(html,date?null:await developingList(env),!date):html,{headers:{'Content-Type':'text/html; charset=utf-8'}}):Response.json({...p.edition,publicationVersion:p.version,persisted:true});
     response.headers.set('X-Edition-Version',p.version);response.headers.set('Cache-Control','no-store');
    }else if(path==='/api/comments'){
     enabled(env.LIVE_FETCH_ENABLED,'Live comments');
     response=await comments(request,env as Cloudflare.Env);
    }else response=assetResponse(request)??new Response('Not found',{status:404});
   if(request.method==='HEAD')response=new Response(null,{status:response.status,headers:response.headers});
   return secureResponse(response);
  }catch(error){return secureResponse(Response.json({error:error instanceof RequestError?error.message:'Service unavailable; the prior edition has not been replaced'},{status:error instanceof RequestError?error.status:503}));}
 },
 async scheduled(event:ScheduledController,env:ProductionEnv,ctx:ExecutionContext){
  // All live switches default off. Without explicit automatic editorial opt-in,
  // this only pins a metadata batch. Completed stages survive interrupted runs.
  if(env.SCHEDULE_ENABLED!=='true'||env.MUTATIONS_ENABLED!=='true'||env.LIVE_FETCH_ENABLED!=='true')return;
  if(env.DEVELOPING_NEWS_ENABLED==='true')ctx.waitUntil(developingRequest(env,'/tick','POST').catch(()=>new Response('Deferred')));
  ctx.waitUntil(observeRun('cron',async()=>{
   const slot=String(Math.floor(event.scheduledTime/(30*60_000)));
   const claimed=await call(env,'schedule',{slot}) as {claimed:boolean};if(!claimed.claimed)return {checkpoint:'deduplicated'};
   if(env.AUTO_EDITORIAL_ENABLED==='true')return runEdition(env);
   const status=await call(env,'status') as {pending:string|null};if(status.pending)return {checkpoint:'pending',generatedAt:status.pending};
   const snapshot=await collect(env);return {checkpoint:'collected',generatedAt:snapshot.generatedAt};
  }));
 }
};
export default worker;
