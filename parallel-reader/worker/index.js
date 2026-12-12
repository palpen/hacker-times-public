import * as data from '../src/data.mjs';
import * as view from '../src/views.mjs';
import {edit,enrich} from '../src/editorial.mjs';
import {discussion,highlights,focusedThread} from '../src/discussion.mjs';
import {rss,mailRoute} from '../src/bulletin.mjs';
import {socialCard} from '../src/card.mjs';
import paper from '../assets/paper.css';
import js from '../assets/reader.client';
import theme from '../assets/theme.client';
import masthead from '../assets/ManufacturingConsent-HackerTimes.woff2';
import license from '../assets/OFL-ManufacturingConsent.txt';
import art from '../assets/lead.webp';

const canonical='https://hacker-times-next.pspenano.chatgpt.site';
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const send=(body,type,age=0)=>new Response(body,{headers:{'content-type':type,'cache-control':age?'public, max-age='+age:'no-store','x-content-type-options':'nosniff'}});
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const routeError=()=>json({error:'Not found'},404);
const redirect=location=>new Response(null,{status:301,headers:{location}});
const formats={show:'Show HN',ask:'Ask HN',launch:'Launch HN'};
const themes={Technology:'Technology',AI:'AI',Software:'Software',Games:'Games',Science:'Science',Business:'Business',Culture:'Culture'};
const base=env=>env.MAIL_ORIGIN||canonical;
async function report(req,env){
 if(req.method!=='POST'||!env.DB||req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return json({error:'Submit this form on the story page.'},403);
 if(Number(req.headers.get('content-length'))>8192)return json({error:'Too long.'},413);
 const form=new URLSearchParams(await req.text()),id=Number(form.get('id')),reason=(form.get('reason')||'').trim();
 if(reason.length<8||reason.length>900||!Number.isSafeInteger(id)||!await data.findStory(env,id))return json({error:'Please enter 8–900 characters.'},400);
 const now=Date.now(),stmt=env.DB.prepare('INSERT INTO reader_reports(id,story_id,reason,created) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM reader_reports WHERE story_id=? AND created>?)<20 AND NOT EXISTS (SELECT 1 FROM reader_reports WHERE story_id=? AND reason=?)');
 const result=await stmt.bind(crypto.randomUUID(),id,reason,now,id,now-86400000,id,reason).run();
 return result.meta?.changes?json({message:'Thank you. Your report is in the review queue.'}):json({error:'Already reported or the daily limit has been reached.'},429);
}
async function route(req,env){
 const url=new URL(req.url),path=url.pathname,params=url.searchParams;
 const origin=url.hostname.endsWith('.chatgpt.site')?url.origin:base(env);
 const mail=await mailRoute(req,{DB:env.DB,MAIL_ORIGIN:base(env)});if(mail)return mail;
 if(path==='/api/report')return report(req,env);
 if(!['GET','HEAD'].includes(req.method))return json({error:'Method not allowed'},405);
 // Keep old section links and feed subscriptions working.
 if(path==='/developing-news'||path.startsWith('/developing-news/'))return redirect('/');
 if(/^\/(?:catch-up|briefing(?:\/(?:morning|evening|sunday))?)\/?$/.test(path))return redirect('/');
 if(/^\/feed\/(?:morning|evening|sunday)\.xml$/.test(path))return redirect('/feed.xml');
 switch(path){
  case '/reader.js':return send(js,'text/javascript;charset=utf-8',60);
  case '/theme.js':return send(theme,'text/javascript;charset=utf-8',60);
  case '/paper.css':return send(paper,'text/css;charset=utf-8',60);
  case '/masthead.woff2':return send(decode(masthead),'font/woff2',86400);
  case '/font-license':return send(license,'text/plain;charset=utf-8',86400);
  case '/art/listening.webp':return send(decode(art),'image/webp',86400);
  case '/favicon.svg':return send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="4" fill="#1c1a17"/><text x="6" y="31" font-family="serif" font-size="32" fill="#fff">H</text><circle cx="33" cy="8" r="3" fill="#ee5433"/></svg>','image/svg+xml',86400);
  case '/robots.txt':return send('User-agent: *\nDisallow: /api/\nDisallow: /search\nDisallow: /saved\n','text/plain',86400);
 }
 const picks=(stories,opts={})=>highlights(stories,{db:env.DB,fetcher:env.HT_FETCH,...opts});
 const m=path.match(/^\/api\/(discussion|exchanges|counts)(?:\/(\d{1,15}))?$/);
 if(m){
  if(m[1]==='counts'){
   const selected=new Set((params.get('ids')||'').split(',').slice(0,12).filter(id=>/^[1-9]\d{0,14}$/.test(id)));
   // Only query HN for valid stories from our own current or archived editions.
   const batch=[];
   for(const id of selected){
    const s=await data.findStory(env,id);
    if(s)batch.push(s);
   }
   const result=(s,count)=>[s.id,params.get('details')==='1'?{...view.mini(s),comments:count}:count];
   return json(Object.fromEntries(await Promise.all(batch.map(async s=>{
    try{const r=await fetch('https://hacker-news.firebaseio.com/v0/item/'+s.id+'.json',{redirect:'manual',signal:AbortSignal.timeout(3500)});const it=r.ok?await r.json():null;if(it?.id===s.id&&Number.isSafeInteger(it.descendants))return result(s,it.descendants)}catch{}
    return result(s,s.comments);
   }))));
  }
  const s=m[2]?await data.findStory(env,m[2]):null;if(m[2]&&!s)return routeError();
  if(m[1]==='discussion')return s?json(await discussion(s,{fetcher:env.HT_FETCH,fresh:params.get('refresh')==='1',sort:params.get('sort'),offset:Number(params.get('offset')||0),parentId:Number(params.get('parent')||s.id)})):routeError();
  const stories=s?[s]:(await data.latest(env)).stories;
  const limit=Math.max(1,Math.min(3,Number(params.get('limit'))||3));
  const selected=await picks(stories,{limit});
  return json({body:view.discussionBlock(selected,stories,!!s)});
 }
 const d=await data.latest(env);
 if(path==='/api/edition')return json({generatedAt:d.generatedAt,version:d.publicationVersion,fallback:!!d._fallback,stories:view.front(d).map(view.mini)});
 const card=path.match(/^\/card\/(front|\d{1,15})\.png$/);
 if(card){
  const s=card[1]==='front'?d.stories[0]:await data.findStory(env,card[1]);if(!s)return routeError();
  const b=edit(s);return send(await socialCard({...b,publisher:s.publisher,kind:b.kind||s.category,date:b.published||s.time}),'image/png',card[1]==='front'?300:86400);
 }
 if(path==='/feed.xml')return send(rss(origin,d),'application/rss+xml;charset=utf-8',240);
 const render=(title,body,opts={})=>view.page({url,origin,edition:d,title,body,...opts});
 const missing=()=>render('Page not found',view.heading('Page not found')+'<p><a href="/">Return to the front page</a></p>',{status:404});
 const list=(title,stories,description='',before='',opts={})=>render(title,view.heading(title,description)+before+view.listing(stories,opts),{stories});
 if(path==='/')return render('',view.home(d,await picks(d.stories,{cachedOnly:true})));
 if(path==='/subscribe')return render('RSS',view.subscribe(origin));
 if(path==='/about')return render('About the paper',view.about());
 if(path==='/saved')return render('Saved stories',view.saved());
 if(path==='/discussion')return render(view.talkTitle,view.discussionPage(d,await picks(d.stories,{limit:6})));
 if(path==='/archive'){
  const days=await data.dates(env),older=await data.archive(env,days.at(-1));
  return render('The archive',view.archiveIndex(days,older?view.front(older).slice(0,6):[]));
 }
 if(path.startsWith('/archive/')){
  const a=await data.archive(env,path.slice(9));
  return a?list('Edition of '+view.calendar(a.editionDate),view.front(a),'Saved front page · '+a.generatedAt.slice(11,16)+' UTC','<p><a class="small-link" href="/archive">All dates</a></p>'):missing();
 }
 if(path==='/search'){
  const q=(params.get('q')||'').trim().slice(0,180);
  const opts={category:params.get('category')||'',from:params.get('from')||'',to:params.get('to')||'',offset:Math.max(0,Math.min(10000,parseInt(params.get('offset'))||0)),limit:25};
  const matches=await data.search(env,q,opts);
  return render('Search',view.results(q,opts,matches),{stories:matches});
 }
 const channel=path.match(/^\/(show|ask|launch)$/);
 if(channel){
  const kind=formats[channel[1]],matches=await data.search(env,kind,{limit:25});
  return list(kind,matches,'In the words of the people who posted them.',view.subNav([['/show','Show HN'],['/ask','Ask HN'],['/launch','Launch HN']],path),{archive:true});
 }
 if(path==='/weekend'){
  const recent=await data.search(env,'',{limit:240});
  return list('Weekend reads',recent.filter(s=>!edit(s).thin&&/\b(history|why|inside|lessons|how|essay|design|research|deep dive|journey)\b/i.test(s.title)).slice(0,14),'Longer reads and discoveries from the archive.');
 }
 if(path.startsWith('/section/')){
  const cat=Object.keys(themes).find(t=>t.toLowerCase()===path.slice(9));
  return cat?list(cat,d.stories.filter(s=>s.category===cat||s.topics?.includes(cat)).sort((a,b)=>Number(edit(a).thin)-Number(edit(b).thin))):missing();
 }
 const story=path.match(/^\/story\/(\d{1,15})$/);
 if(story){
  const raw=await data.findStory(env,story[1]);if(!raw)return missing();
  const s=await enrich(raw,env),b=edit(s);
  const related=d.stories.filter(a=>a.category===s.category&&a.id!==s.id&&!edit(a).thin).slice(0,3);
  const selected=params.get('thread');
  const page=(story,picks,focus)=>render(b.headline,view.storyPage(story,related,picks,focus),{story,desc:b.deck||s.title,canonical:'/story/'+s.id});
  if(selected!==null){
   if(!/^[1-9]\d{0,14}$/.test(selected))return missing();
   // Resolve the actual thread before the browser follows #comments. The
   // count on the edition card can be older than the latest conversation.
   const focus=await focusedThread(s,Number(selected),{fetcher:env.HT_FETCH});
   const response=page(focus?{...s,comments:focus.total}:s,[],focus);
   response.headers.set('cache-control','no-store');
   return response;
  }
  return page(s,await picks([s],{limit:1,cachedOnly:true}));
 }
 return missing();
}
export default {
 async fetch(req,env={}){
  try{const response=await route(req,env);return req.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response}
  catch(err){console.error('Reader unavailable',err?.message);return new Response('This edition is temporarily unavailable. Please retry shortly.',{status:503,headers:{'retry-after':'30'}})}
 },
 async scheduled(event,env,ctx){ctx.waitUntil(data.refresh(env))}
};
