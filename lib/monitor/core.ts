import type {PublisherMailState} from './publisher';
export const INTERVAL_MS=300_000;
export type Check={name:'availability'|'freshness';ok:boolean;detail:string;version?:string;generatedAt?:string;ageSeconds?:number};
export type MonitorState={slot:number;failures:number;alerted:boolean;since?:string;firstFailureChecks?:Check[];checkedAt:string;checks:Check[];emailFailed?:boolean;publisherMail?:PublisherMailState;publisherRecoveryConnected?:boolean};
export const initialState=():MonitorState=>({slot:-1,failures:0,alerted:false,checkedAt:'',checks:[]});

const editionVersion=(value:unknown):string|undefined=>
 typeof value==='string'&&/^e-[a-f0-9]{24}$/.test(value)?value:undefined;
const READINESS_BODY_LIMIT=4096;

// Parse only the small public readiness document. Never retain arbitrary upstream
// text or error bodies, and bound memory even when Content-Length is absent.
async function readReadiness(response:Response):Promise<Record<string,unknown>|null>{
 if(!response.body)return null;
 const reader=response.body.getReader();
 const decoder=new TextDecoder();
 let body='',bytes=0,finished=false;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done){finished=true;break;}
   bytes+=value.byteLength;
   if(bytes>READINESS_BODY_LIMIT)return null;
   body+=decoder.decode(value,{stream:true});
  }
  const data:unknown=JSON.parse(body+decoder.decode());
  return data!==null&&typeof data==='object'&&!Array.isArray(data)?data as Record<string,unknown>:null;
 }catch{return null;}
 finally{
  if(!finished)await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}

export async function probe(fetcher:typeof fetch=fetch,now=Date.now()):Promise<Check[]>{
 return Promise.all((['availability','freshness'] as const).map(async name=>{
  try{
   const response=await fetcher('https://hackertimes.ca'+(name==='freshness'?'/readyz':'/'),{method:name==='freshness'?'GET':'HEAD',redirect:'manual',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10_000)});
   const http='HTTP '+response.status;
   if(name==='availability'){
    if(response.status!==200){await response.body?.cancel();return {name,ok:false,detail:http};}
    return {name,ok:true,detail:http,version:editionVersion(response.headers.get('X-Edition-Version'))};
   }
   // A stale edition is intentionally reported as HTTP 503 with useful JSON.
   // Other non-200 responses are transport/HTTP failures, not publisher causes.
   if(response.status!==200&&(response.status!==503||!response.headers.get('Content-Type')?.toLowerCase().includes('application/json'))){
    await response.body?.cancel();return {name,ok:false,detail:http};
   }
   const data=await readReadiness(response);
   if(!data)return {name,ok:false,detail:response.status===503?http:'Invalid or stale readiness response'};
   const version=editionVersion(data.publicationVersion);
   const timestamp=typeof data.generatedAt==='string'&&data.generatedAt.length<=64?Date.parse(data.generatedAt):NaN;
   const age=now-timestamp;
   const validTime=Number.isFinite(age)&&age>=-60_000;
   const ok=response.status===200&&data.status==='ready'&&!!version&&validTime&&age<=2_700_000;
   let detail=ok?'Fresh edition':'Invalid or stale readiness response';
   if(response.status===503){
    detail=http;
    if(data.status==='stale'&&version&&validTime)detail+=' (stale edition)';
    else if(data.status==='invalid_timestamp')detail+=' (invalid edition timestamp)';
    else if(data.status==='unavailable')detail+=' (publication unavailable)';
   }
   // Only known readiness states may supply evidence; never echo untrusted strings.
   const evidence=data.status==='ready'||data.status==='stale';
   return {name,ok,detail,...(version&&(evidence||data.status==='invalid_timestamp')?{version}:{}),
    ...(evidence&&version&&validTime?{generatedAt:new Date(timestamp).toISOString(),ageSeconds:Math.max(0,Math.floor(age/1000))}:{})};
  }catch{return {name,ok:false,detail:'Request failed, timed out, or returned invalid JSON'};}
 }));
}

export function transition(previous:MonitorState,checks:Check[],slot:number,now:number){
 const healthy=checks.every(check=>check.ok);
 // A long monitoring gap must not turn two widely separated failures into confirmation.
 const consecutive=slot===previous.slot+1;
 const failures=healthy?0:Math.min(2,consecutive?previous.failures+1:1);
 const state:MonitorState={...previous,slot,failures,checkedAt:new Date(now).toISOString(),checks,emailFailed:false};
 if(!healthy&&!previous.since){state.since=state.checkedAt;state.firstFailureChecks=checks;}
 let notification:'failure'|'recovery'|undefined;
 if(!healthy&&failures>=2&&!previous.alerted)notification='failure';
 if(healthy&&previous.alerted)notification='recovery';
 if(healthy&&!previous.alerted){delete state.since;delete state.firstFailureChecks;}
 return {state,notification};
}

function checkLine(check:Check){
 const fields=[check.name+': '+(check.ok?'OK':'FAILED')+' — '+check.detail];
 if(check.version)fields.push('edition '+check.version);
 if(check.generatedAt)fields.push('snapshot '+check.generatedAt);
 if(check.ageSeconds!==undefined)fields.push('age '+Math.floor(check.ageSeconds/60)+'m '+check.ageSeconds%60+'s');
 return fields.join(' · ');
}

export function alertMessage(kind:'failure'|'recovery',state:MonitorState){
 const homepage=state.checks.find(check=>check.name==='availability')?.version;
 const readiness=state.checks.find(check=>check.name==='freshness')?.version;
 return {
  subject:kind==='failure'?'[Hacker Times] Website or refresh failure':'[Hacker Times] Recovered',
  text:[kind==='failure'?'Hacker Times failed two consecutive five-minute checks.':'Hacker Times is healthy again.',
   ...(kind==='failure'&&state.checks.find(check=>check.name==='availability')?.ok?['The website is up. If the publisher needs you to recover an expired edition, you’ll get a separate email with a recovery link.']:[]),
   'Checked: '+state.checkedAt,'First failure: '+(state.since??'unknown'),
   ...state.checks.map(checkLine),
   ...(homepage&&readiness&&homepage!==readiness?['The homepage and readiness returned different edition IDs. The checks may have straddled a publication.']:[]),
   ...(state.firstFailureChecks?.length?['First failed observation:',...state.firstFailureChecks.map(checkLine)]:[]),
   'Website: https://hackertimes.ca/','Freshness: https://hackertimes.ca/readyz',
   'Freshness limit: 45 minutes. The observations describe the public edition, not the underlying publisher failure. This monitor runs separately from the publisher, on Cloudflare.'].join('\n'),
 };
}
