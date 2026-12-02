import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';import {build} from 'esbuild';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ht-comment-counts-'));
try{
 const out=path.join(dir,'counts.mjs');await build({entryPoints:['web/comment-counts.ts'],outfile:out,bundle:true,platform:'node',format:'esm'});
 const {parseDiscussionCount,refreshDiscussionCounts,watchDiscussionCounts,updateDiscussionLinks}=await import(pathToFileURL(out));
 const at='2026-11-16T02:00:00.000Z',payload=(id,count)=>({storyId:id,commentCount:count,commentCountAt:at});
 for(const count of [-1,1.5,'123',null,undefined,Number.MAX_SAFE_INTEGER+1])assert.equal(parseDiscussionCount(payload(1,count),1),null);
 assert.equal(parseDiscussionCount(payload(2,12),1),null);assert.equal(parseDiscussionCount({...payload(1,12),commentCountAt:'bad'},1),null);
 assert.deepEqual(parseDiscussionCount({...payload(1,0),untrusted:'extra'},1),payload(1,0));
 const anchor=id=>({href:'https://news.ycombinator.com/item?id='+id,textContent:'Comments',title:'',dataset:{},isConnected:true,closest:()=>({dataset:{storyId:String(id)}})});
 const links=[anchor(1),anchor(1),anchor(2),anchor(3),anchor(4)];globalThis.document={querySelectorAll:()=>links};
 let active=0,peak=0;const calls=[];const thread='s-aaaaaaaaaaaaaaaaaaaa';
 await refreshDiscussionCounts([1,1,2,3,4,5].map(id=>({id})),thread,async(input,options)=>{
  const query=new URL(input,'https://preview.example').searchParams;const id=Number(query.get('storyId'));calls.push(id);
  assert.equal(query.get('countOnly'),'1');assert.equal(query.get('developingStory'),thread);assert.equal(options.credentials,'same-origin');
  active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,1));active--;
  if(id===3)throw Error('offline');if(id===4)return Response.json(payload(id,null));
  return Response.json(payload(id,id===1?127:0));
 });
 assert.deepEqual(calls,[1,2,3,4]);assert.equal(peak,2);assert.equal(links[0].textContent,'127 comments');assert.equal(links[1].textContent,'127 comments');assert.equal(links[2].textContent,'0 comments');assert.equal(links[3].textContent,'Comments');assert.equal(links[4].textContent,'Comments');assert.match(links[0].title,/Comment count from Hacker News as of/);
 // Homepage hydration only requests visible stories, dedupes repeated cards,
 // keeps the immutable edition context, and updates newly rendered section cards.
 let intersect;
 globalThis.IntersectionObserver=class {
  constructor(callback){intersect=callback;}
  observe(node){node.observed=true;}
  unobserve(node){node.observed=false;}
 };
 const listeners=new EventTarget();
 document.addEventListener=listeners.addEventListener.bind(listeners);
 document.dispatchEvent=listeners.dispatchEvent.bind(listeners);
 const requests=[];
 globalThis.fetch=(input)=>new Promise(resolve=>requests.push({query:new URL(input,'https://reader.example').searchParams,resolve}));
 const version='e-0123456789abcdef01234567';
 const scan=watchDiscussionCounts([{id:1},{id:2},{id:3}],{version});
 scan();
 assert.equal(links[4].observed,undefined);
 assert.equal(requests.length,0);
 const entry=(target,isIntersecting=true)=>({target,isIntersecting});
 intersect([entry(links[0]),entry(links[1]),entry(links[2]),entry(links[3],false)]);
 assert.equal(requests.length,2);
 assert.deepEqual(requests.map(r=>r.query.get('storyId')),['1','2']);
 assert.ok(requests.every(({query})=>query.get('version')===version&&query.get('countOnly')==='1'));
 const recent=new Date().toISOString();
 for(const {query,resolve} of requests)resolve(Response.json({...payload(Number(query.get('storyId')),8),commentCountAt:recent}));
 await new Promise(resolve=>setTimeout(resolve,0));
 updateDiscussionLinks(payload(1,2));
 assert.equal(links[0].textContent,'8 comments','an older response cannot overwrite a newer count');
 updateDiscussionLinks({...payload(1,12),commentCountAt:new Date(Date.now()+1000).toISOString()});
 const filtered=anchor(1);
 links[0].isConnected=false;links[0]=filtered;
 scan();intersect([entry(filtered)]);
 assert.equal(filtered.textContent,'12 comments','replacement cards keep a newer count published by the discussion');
 assert.equal(requests.length,2,'replacement card reuses the recent count');
 console.log('PASS: bounded root count hydration, deduplication, saved timestamp, valid zero, unknown/error fallback, strict response validation.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
