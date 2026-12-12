import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
const origin='https://hacker-times-next.pspenano.chatgpt.site';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('drizzle/0000_independent_reader.sql','utf8'));
const env={HT_FETCH:async()=>{throw Error('offline')},DB:{prepare(sql){const stmt=db.prepare(sql);let args=[];return{bind(...params){args=params;return this},first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}},batch:stmts=>stmts.map(s=>s.run())}};
const fetchPath=(p,opts)=>worker.fetch(new Request(origin+p,opts),env);
test('public routes and failover reader',async()=>{
 for(const path of ['/','/section/ai','/section/games','/discussion','/show','/ask','/launch','/weekend','/archive','/archive/2026-12-11','/archive/2026-12-12','/subscribe','/about','/saved','/search?q=Show+HN','/search?q=Cloudflare&from=2026-11-15','/search?q=Vevo','/story/50817238','/story/50838363','/story/50857431']){
  const r=await fetchPath(path),body=await r.text();assert.equal(r.status,200,path);
  assert.match(body,path==='/'?/<title>Hacker Times<\/title>/:/<title>[^<]+Hacker Times<\/title>/,path);
  const navigation=body.slice(body.indexOf('<header'),body.indexOf('<main'))+body.slice(body.indexOf('<footer'));
  assert.doesNotMatch(navigation,/Next Edition|briefing|email|\/api\/mail|\/feed\/|Developing|Following/i,path);
  assert.match(navigation,/href="\/saved"/,path);
  assert.doesNotMatch(body,/\/developing-news|data-follow|class="timeline"|>Developing(?: news| coverage)?<|>Full timeline</i,path);
  assert.doesNotMatch(body.slice(body.indexOf('<body>')),/catch[ -]up|headlines only|class="rail"|id="(?:catch-link|layout)"|data-done/i,path);
  assert.match(body,/<main id="content">/);assert.ok(!body.includes('[object Object]'),path);assert.ok(!body.includes('href="undefined"'));
  const payload=JSON.parse(body.split('id="issue">')[1].split('</script>')[0]);assert.ok(payload.front.length>=30);
  assert.ok(!Object.hasOwn(payload,'threads'),path);
  if(path==='/')assert.match(body,/art\/listening.webp/);
  if(path==='/saved'){
   assert.match(body,/<h1>Saved stories<\/h1>/);
   assert.doesNotMatch(body.slice(body.indexOf('<main')),/following|followed stories/i);
  }
  if(path==='/discussion')assert.match(body,/<h1>Trending Comments on Hacker News<\/h1>/);
  if(path==='/search?q=Show+HN')assert.match(body,/retro game console for my kids/);
  if(path==='/search?q=Vevo')assert.match(body,/href="\/story\/50817238">Vevo/);
  if(path==='/story/50838363')assert.match(body,/card\/50838363.png/);
  if(path==='/archive/2026-12-12')assert.ok(body.includes('<h1>Edition of Dec 12, 2026</h1>'));
 }
});
test('the footer is navigation only',async()=>{
 for(const path of ['/','/saved','/about']){
  const html=await (await fetchPath(path)).text();
  const footer=html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/)[1];
  for(const url of ['/','/archive','/subscribe','/about','https://hackertimes.ca/'])assert.ok(footer.includes('href="'+url+'"'));
  assert.doesNotMatch(html,/End of this edition/);
  assert.doesNotMatch(footer,/data-done|Mark as caught up|<button/);
 }
});
test('only the main RSS feed is offered and retired reader and feed URLs redirect directly',async()=>{
 const page=await (await fetchPath('/subscribe')).text();
 const main=page.match(/<main id="content">([\s\S]*?)<\/main>/)[1];
 assert.match(main,/<a [^>]*href="\/feed\.xml"/);
 assert.doesNotMatch(main,/briefing|email|\/api\/mail|\.eml|\/feed\/|<form/i);
 const feed=await fetchPath('/feed.xml');
 assert.equal(feed.status,200);
 assert.match(await feed.text(),/<rss version="2.0">/);
 const redirects=[['/catch-up','/'],['/briefing','/'],['/developing-news','/'],['/developing-news/','/'],
  ['/developing-news/s-ed3079f5c889b5c0ca1e','/'],['/developing-news/old-timeline','/']];
 for(const mode of ['morning','evening','sunday']){
  redirects.push(['/briefing/'+mode,'/'],['/feed/'+mode+'.xml','/feed.xml']);
 }
 for(const [path,target] of redirects){
  const r=await fetchPath(path);
  assert.equal(r.status,301,path);
  assert.equal(new URL(r.headers.get('location'),origin).href,origin+target,path);
 }
 for(const path of ['/api/mail/sample','/api/mail/sample?mode=evening'])assert.equal((await fetchPath(path)).status,410,path);
});
test('stable social cards, unknown routes and escaping',async()=>{
 assert.equal((await fetchPath('/card/50838363.png')).headers.get('content-type'),'image/png');
 for(const path of ['/story/0','/archive/nonsense','/admin','/discussion/x'])assert.equal((await fetchPath(path)).status,404);
 assert.ok(!(await(await fetchPath('/search?q=%3Cscript%3Etest%3C%2Fscript%3E')).text()).includes('<script>test</script>'));
 assert.equal((await fetchPath('/api/report',{method:'POST'})).status,403);
});
test('correction report is stored privately in isolated D1',async()=>{
 const post=()=>fetchPath('/api/report',{method:'POST',headers:{origin},body:new URLSearchParams({id:'50838363',reason:'Private test feedback'})});
 assert.equal((await post()).status,200);assert.equal((await post()).status,429);
 assert.equal(db.prepare('select count(*) as n from reader_reports').get().n,1);
 assert.ok(!(await(await fetchPath('/story/50838363')).text()).includes('Private test feedback'));
});

test('discussion updates work even after a story leaves the front page',async t=>{
 const seen=[];
 t.mock.method(globalThis,'fetch',async url=>{
  seen.push(url);
  return Response.json({id:50838668,descendants:42});
 });
 const result=await(await fetchPath('/api/counts?details=1&ids=50838668,0,50838668,abc,12345')).json();
 assert.deepEqual(Object.keys(result),['50838668']);
 assert.equal(result['50838668'].comments,42);
 assert.ok(result['50838668'].headline);
 assert.deepEqual(seen,['https://hacker-news.firebaseio.com/v0/item/50838668.json']);
});

test('discussion titles and reply bubbles are the links across the paper',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync('drizzle/0000_independent_reader.sql','utf8'));
 const testEnv={DB:{...env.DB,prepare(sql){
  const stmt=sqlite.prepare(sql);let args=[];
  return{bind(...params){args=params;return this},first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};
 }},HT_FETCH:async url=>{
  if(!url.includes('hn.algolia.com/'))return new Response(null,{status:503});
  const id=Number(url.split('/').at(-1));
  const row=(cid,parent_id,text)=>({id:cid,story_id:id,type:'comment',created_at_i:1700000000,author:'person'+cid,parent_id,text,children:[]});
  const root=row(id+1,id,'Why would saving a smaller file make the browser load so much faster than before?');
  root.children=Array.from({length:22},(_,i)=>row(id+i+2,root.id,'An answer.'));
  return Response.json({type:'story',id,children:[root]});
 }};
 const read=async path=>(await worker.fetch(new Request(origin+path),testEnv)).text();
 const cold=await read('/');
 assert.match(cold,/data-load-picks=""/);
 const api=JSON.parse(await read('/api/exchanges'));
 assert.equal(api.body.match(/class="pick"/g).length,3);
 const storyId=Number(api.body.match(/href="\/story\/(\d+)"/)[1]);
 const thread='/story/'+storyId+'?thread='+(storyId+1)+'#comments';
 for(const path of ['/','/discussion','/story/'+storyId]){
  const text=await read(path);
  assert.match(text,/22 replies/,path);
  assert.doesNotMatch(text,/How we choose comments|started a thread|replies to replies|direct\)|23 participants|Read thread on HN|Read article|Read post|pick-links|The maker replies|Question and reply|From the field/);
  if(path==='/'){
   assert.ok(text.includes('<h2><a href="/discussion">Trending Comments on Hacker News</a></h2>'));
   assert.doesNotMatch(text,/More discussions/i);
  }
  const cards=[...text.matchAll(/<article class="pick">([\s\S]*?)<\/article>/g)];
  assert.ok(cards.length,path);
  for(const [,card] of cards){
   const cited=card.match(/<blockquote cite="([^"]+)"/)[1];
   assert.match(cited,/^\/story\/\d+\?thread=\d+#comments$/);
   assert.ok(card.includes('<a class="thread-size" href="'+cited+'"'),path);
   assert.doesNotMatch(card,/target="_blank"|news\.ycombinator\.com/);
   assert.match(card,/<a class="thread-size"[^>]+><svg[^>]*>.*?<\/svg> <strong>22 replies<\/strong><\/a>/);
  }
  assert.ok(text.includes('class="thread-size" href="'+thread+'"'),path);
 }
});

test('opening a thread refreshes before rendering the selected comment, not the full discussion',async()=>{
 const story=50838363,root=50860904;
 let revision=0;
 const responses={
  [story]:{id:story,type:'story',kids:[1,root],descendants:600},
  [root]:{id:root,parent:story,type:'comment',by:'reader',time:1000,kids:[31]},
 };
 const indexed=(id,parent_id,children=[])=>({id,parent_id,children,story_id:story,type:'comment',author:'reader',created_at_i:1000,text:'Reply '+id});
 const scoped={...env, HT_FETCH:async(url,init)=>{
  if(!url.startsWith('https://hn.algolia.com/')&&!url.startsWith('https://hacker-news.firebaseio.com/'))return new Response(null,{status:503});
  if(init.cache!=='no-store')return new Response(null,{status:503});
  const id=parseInt(url.split('/').at(-1));
  if(url.includes('algolia'))return Response.json(indexed(root,story,[indexed(31,root,[indexed(32,31)])]));
  if(id===root)return Response.json({...responses[root],text:'Opening '+(++revision)+' &lt;script&gt;'});
  return Response.json(responses[id]||null);
 }};
 const visit=async thread=>worker.fetch(new Request(origin+'/story/'+story+'?thread='+thread+'#comments'),scoped);
 for(const n of [1,2]){
  const res=await visit(root);
  assert.equal(res.headers.get('cache-control'),'no-store');
  const text=await res.text();
  const comments=text.split('<section id="comments"')[1].split('</section>')[0];
  assert.ok(comments.includes('id="comment-'+root+'"'));
  assert.ok(comments.includes('Opening '+n+' &lt;script&gt;'));
  assert.match(comments,/2 replies to reader/);
  assert.match(comments,/Reply 31[\s\S]+<details>[\s\S]+Reply 32/);
  assert.ok(comments.includes('href="/story/'+story+'#comments">All 600 comments'));
  assert.doesNotMatch(comments,/news.ycombinator.com|Loading discussion/);
  assert.doesNotMatch(text,/data-load-picks/);
 }
 assert.match(await (await visit(31)).text(),/thread is unavailable/);
 assert.equal((await visit('invalid')).status,404);
});
