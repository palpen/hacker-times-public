// Independent reader. Only public GET requests to fixed Hacker Times endpoints.
// D1 holds the newest snapshot per UTC day and every story ever served by this reader.
import { sourceEdition, sourceArchive, sourceDates } from './seed.mjs';
import { edit } from './editorial.mjs';

const source = 'https://hackertimes.ca/api/';
const minute = 60000;
const dayMs = 86400000;
const defaultEnv = {};
const stores = new WeakMap();
const stateFor = env => {
  env ||= defaultEnv;
  if (!stores.has(env)) stores.set(env, {memo:new Map(), pending:new Map(), recent:new Map()});
  return stores.get(env);
};
const isoDay = value => typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const currentDay = () => new Date().toISOString().slice(0,10);
const validTime = s => typeof s==='string' && Number.isFinite(Date.parse(s));
const validText = s => typeof s==='string' && s.length<=16000;
const count = n => Number.isSafeInteger(n)&&n>=0;
const validId = n => count(n)&&n>0;
function validLink(url) {
  if (typeof url!=='string'||url.length>4096) return false;
  try {
    const u=new URL(url);
    return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;
  } catch {return false;}
}
function storyOK(s) {
  return s&&validId(s.id)&&validId(s.time)&&validText(s.title)&&validText(s.headline)
    &&validLink(s.url)&&validText(s.publisher)&&validText(s.summary)&&validText(s.category)
    &&count(s.comments)&&count(s.score)&&(!s.topics||Array.isArray(s.topics)&&s.topics.every(validText));
}
function editionOK(d,day) {
  return d&&isoDay(d.editionDate)&&(!day||d.editionDate===day)&&validTime(d.generatedAt)
    && d.generatedAt.startsWith(d.editionDate+'T')&&validText(d.publicationVersion)
    && Array.isArray(d.stories)&&d.stories.length&&d.stories.length<=126&&d.stories.every(storyOK);
}
// Only inflate older editions when needed, never on an ordinary front-page read.
let baseEdition,history;
async function unpack(blob) {
  const raw=atob(blob);
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  const stream=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).json();
}
const starter=async()=>baseEdition??=await unpack(sourceEdition);
const earlier=async()=>history??=await unpack(sourceArchive);
const descending=(a,b)=>a===b?0:a<b?1:-1;
const newest=(a,b)=>!a?b:!b?a:a.generatedAt>=b.generatedAt?a:b;
const fallback=data=>data?{...data,_fallback:true}:null;

async function readSource(env,path) {
  let res;
  try {
    res=await (env?.HT_FETCH||fetch)(source+path,{
      method:'GET',redirect:'manual',credentials:'omit',headers:{Accept:'application/json'},
      signal:AbortSignal.timeout(3800)
    });
    if (!res.ok||res.redirected||!/^application\/json\b/i.test(res.headers.get('content-type')||'')
        || Number(res.headers.get('content-length'))>3200000) {console.warn('Reader source response',res.status);await res.body?.cancel();return null;}
    const reader=res.body.getReader(), decoder=new TextDecoder();
    let n=0, data='';
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      n+=value.length;
      if(n>3200000){await reader.cancel();return null;}
      data+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(data+decoder.decode());
  } catch(e) {console.warn("Edition fetch failed", e?.message?.slice(0,160));return null;}
}

// Keep only resolved values across requests. If a Worker invocation is cancelled
// while another call awaits it, the next read can retry.
async function memo(env,key,ttl,load) {
  const {memo,pending}=stateFor(env);
  const cached=memo.get(key);
  if(cached?.expires>Date.now()) return cached.value;
  if(pending.has(key)) return pending.get(key);
  const task=load(cached?.value).then(value=>{
    if(value!==null&&value!==undefined) {
      memo.delete(key);
      memo.set(key,{value,expires:Date.now()+(value?._fallback?Math.min(30000,ttl):ttl)});
      if(memo.size>48) memo.delete(memo.keys().next().value);
    }
    return value;
  }).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}
async function first(env,sql,...args) {
  if(!env?.DB) return null;
  try {return await env.DB.prepare(sql).bind(...args).first();} catch {return null;}
}
async function rows(env,sql,...args) {
  if(!env?.DB) return [];
  try {return (await env.DB.prepare(sql).bind(...args).all()).results||[];} catch {return [];}
}
function parsed(row) {
  try{return row?.data?JSON.parse(row.data):null;}catch{return null;}
}
const normalized = value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const textByStory=new WeakMap();
function searchable(s) {
  if (textByStory.has(s)) return textByStory.get(s);
  const copy=edit(s);
  const body=normalized([...new Set([s.title,s.headline,s.url,s.publisher,s.summary,s.shortSummary,
    copy.headline,copy.deck,copy.context,s.category,...(s.topics||[])])].join(' '));
  textByStory.set(s,body);
  return body;
}
function keep(env,d) {
  const {recent}=stateFor(env);
  if(recent.get(d.editionDate)?.generatedAt>=d.generatedAt) return;
  recent.set(d.editionDate,d);
  if(recent.size>38) recent.delete([...recent.keys()].sort()[0]);
}
async function persist(env,d,known) {
  keep(env,d);
  if(!env?.DB) return;
  const day=d.editionDate,stamp=d.generatedAt,db=env.DB;
  try {
    if(known?.publicationVersion===d.publicationVersion) {
      await db.prepare('UPDATE ht_edition SET checked=? WHERE day=? AND revision=?')
        .bind(Date.now(),day,d.publicationVersion).run();
      return;
    }
    // A single atomic batch protects against a half-written local index. Day
    // membership survives new editions dropping stories later the same day.
    const doc=JSON.stringify(d);
    if(doc.length>1500000) return;
    const parts=[db.prepare(`INSERT INTO ht_edition(day,stamp,revision,checked,data) VALUES(?,?,?,?,?)
      ON CONFLICT(day) DO UPDATE SET stamp=excluded.stamp, revision=excluded.revision,
      checked=excluded.checked, data=excluded.data WHERE excluded.stamp >= ht_edition.stamp`)
      .bind(day,stamp,d.publicationVersion,Date.now(),doc)];
    for (let i=0;i<d.stories.length;i+=35) {
      const chunk=d.stories.slice(i,i+35).map(s=>({s,body:searchable(s)}));
      parts.push(db.prepare(`INSERT INTO ht_story(id,stamp,days,body,data)
        SELECT json_extract(value,'$.s.id'), ?, json_array(?), json_extract(value,'$.body'),json_extract(value,'$.s')
        FROM json_each(?) WHERE 1
        ON CONFLICT(id) DO UPDATE SET
          body=CASE WHEN excluded.stamp>=ht_story.stamp THEN excluded.body ELSE ht_story.body END,
          data=CASE WHEN excluded.stamp>=ht_story.stamp THEN excluded.data ELSE ht_story.data END,
          stamp=max(ht_story.stamp,excluded.stamp),
          days=CASE WHEN instr(ht_story.days,?)>0 THEN ht_story.days ELSE json_insert(ht_story.days,'$[#]',?) END`)
        .bind(stamp,day,JSON.stringify(chunk),day,day));
    }
    await db.batch(parts);
  } catch(e) {console.warn('Reader archive write deferred',e?.name);}
}
async function stored(env,day) {
  const row=day?await first(env,'SELECT data,checked FROM ht_edition WHERE day=?',day)
    :await first(env,'SELECT data,checked FROM ht_edition ORDER BY day DESC LIMIT 1');
  const val=parsed(row);
  return editionOK(val,day)?{edition:val,checked:row.checked}:null;
}

export async function latest(env) {
  return memo(env,'latest',90_000,async stale=>{
    const db=await stored(env);
    if(db?.checked>Date.now()-90_000&&db.edition.editionDate===currentDay()) {
      keep(env,db.edition);
      return db.edition;
    }
    const d=await readSource(env,'edition');
    if(editionOK(d)&&(!db||d.generatedAt>=db.edition.generatedAt)&&(!stale||d.generatedAt>=stale.generatedAt)) {
      await persist(env,d,db?.edition);
      return d;
    }
    return fallback(newest(newest(stale,db?.edition),await starter()));
  });
}
export async function dates(env) {
  return memo(env,'dates',10*minute,async()=>{
    const [remote,local]=await Promise.all([readSource(env,'archive'),rows(env,'SELECT day FROM ht_edition ORDER BY day DESC LIMIT 3660')]);
    const dates=Array.isArray(remote?.dates)?remote.dates.slice(0,62):[];
    return [...new Set([...dates,...local.map(r=>r.day),...stateFor(env).recent.keys(),...sourceDates].filter(isoDay))].sort(descending);
  });
}
export async function archive(env,day) {
  if (!isoDay(day)||day>currentDay()) return null;
  if (day===currentDay()) {
    const current=await latest(env);
    if(current.editionDate===day) return current;
  }
  const ended=Date.parse(day)+dayMs;
  return memo(env,'day:'+day,ended<=Date.now()?6*60*minute:minute,async stale=>{
    const store=await stored(env,day);
    const prior=newest(newest(store?.edition,stateFor(env).recent.get(day)),stale);
    if(store?.checked>ended) return store.edition;
    if(sourceDates.includes(day)&&day<sourceDates[0]) {
      const saved=(await earlier()).find(d=>d.editionDate===day);
      if(saved) return newest(saved,prior);
    }
    if(!(await dates(env)).includes(day)) return prior||null;
    const d=await readSource(env,'edition?date='+day);
    if(editionOK(d,day)&&(!prior||d.generatedAt>=prior.generatedAt)) {
      await persist(env,d,store?.edition);
      return d;
    }
    return fallback(newest(prior,day===sourceDates[0]?await starter():null));
  });
}

export async function findStory(env,id) {
  if(!/^\d{1,15}$/.test(String(id))||!validId(Number(id))) return null;
  id=Number(id);
  const d=await latest(env);
  const direct=d.stories.find(s=>s.id===id);
  if(direct) return direct;
  const seen=[...stateFor(env).recent.values()].sort((a,b)=>descending(a.generatedAt,b.generatedAt));
  for(const day of seen) {
    const match=day.stories.find(s=>s.id===id);
    if(match) return match;
  }
  const persisted=parsed(await first(env,'SELECT data FROM ht_story WHERE id=?',id));
  if(storyOK(persisted)&&persisted.id===id) return persisted;
  for(const e of [await starter(),...await earlier()]) {
    const story=e.stories.find(s=>s.id===id);
    if(story) return story;
  }
  return null;
}

function keyFor(s) {
  const link=new URL(s.url);link.hash='';
  link.hostname=link.hostname.replace(/^www\./,'');
  for(const key of [...link.searchParams.keys()]) if(/^(utm_.*|gclid|fbclid)$/i.test(key)) link.searchParams.delete(key);
  return link.hostname+link.pathname.replace(/\/$/,'')+link.search;
}
let seedIndex;
async function initialIndex() {
  if(!seedIndex){
    const records=[];
    for(const edition of [await starter(),...await earlier()]) {
      for(const s of edition.stories) records.push({s,stamp:edition.generatedAt,days:[edition.editionDate],body:searchable(s)});
    }
    seedIndex=records;
  }
  return seedIndex;
}

// Fill missed end-of-day records gradually while the reader is in use, without
// making every search download an entire month. A periodic job can call refresh.
async function backfill(env,limit) {
  if(currentDay()<=sourceDates[0]) return;
  const local=await rows(env,'SELECT day, checked FROM ht_edition WHERE day>=?',sourceDates[0]);
  const complete=new Set(local.filter(r=>r.checked>=Date.parse(r.day)+dayMs).map(r=>r.day));
  const missing=(await dates(env)).filter(d=>d>=sourceDates[0]&&d<currentDay()&&!complete.has(d));
  for(let i=0;i<Math.min(missing.length,limit);i+=3) {
    await Promise.all(missing.slice(i,Math.min(i+3,limit)).map(day=>archive(env,day)));
  }
}
export async function refresh(env) {
  const edition=await latest(env);
  await backfill(env,6);
  return {edition};
}

export async function search(env,query='',options={}) {
  const q=normalized(query).slice(0,240);
  // "Show HN" is an exact editorial label. A plain token match would catch
  // "show" and the "hn" in "technology" on entirely unrelated stories.
  const prefix=q.match(/^(show hn|ask hn|launch hn|tell hn)(?::|\s|$)/)?.[1];
  const terms=(prefix?q.slice(prefix.length).replace(/^:/,''):q).split(' ').filter(Boolean).slice(0,15);
  const category=normalized(options.category||options.topic||options.section);
  const kind=prefix||normalized(options.kind).replace(/:$/,'');
  const start=options.date||options.from||'', end=options.date||options.to||'';
  if(start&&!isoDay(start)||end&&!isoDay(end)||start&&end&&start>end) return [];
  const limit=Math.min(500,Math.max(1,Math.floor(Number(options.limit)||60)));
  const offset=Math.max(0,Math.floor(Number(options.offset)||0));
  const [base,edition]=await Promise.all([initialIndex(),latest(env)]);
  if(options.date&&options.date>=sourceDates[0]) await archive(env,options.date);
  else await backfill(env,3);
  const matches=new Map();
  function include({s,body,stamp,days}) {
    if(!terms.every(word=>body.includes(word))) return;
    if(category&&!['all','today'].includes(category)&&![s.category,...(s.topics||[])].some(label=>normalized(label)===category)) return;
    if(kind&&kind!=='all'&&!normalized(s.title).startsWith(kind+':')) return;
    if(!days.some(day=>(!start||day>=start)&&(!end||day<=end))) return;
    const key=keyFor(s);
    const prev=matches.get(key);
    if(prev) {
      for(const day of days) prev.days.add(day);
      if(stamp>prev.stamp) {prev.s=s;prev.stamp=stamp;}
    } else matches.set(key,{s,stamp,days:new Set(days)});
  }
  for(const record of base) include(record);
  for(const d of [edition,...stateFor(env).recent.values()]) {
    for(const s of d.stories) include({s,body:searchable(s),stamp:d.generatedAt,days:[d.editionDate]});
  }
  const filters=kind&&kind!=='all'?[kind+':',...terms]:terms;
  const sql=['SELECT stamp,days,data,body FROM ht_story WHERE 1',...filters.map(()=> 'AND instr(body,?)>0')];
  if(start) sql.push('AND stamp>=?');
  if(end) sql.push('AND EXISTS (SELECT 1 FROM json_each(days) WHERE value<=?)');
  sql.push('ORDER BY stamp DESC, id DESC LIMIT 2000');
  const records=await rows(env,sql.join(' '),...filters,...[start,end].filter(Boolean));
  for(const record of records) {
    const s=parsed(record);
    if(storyOK(s)) include({...record,s,days:JSON.parse(record.days)});
  }
  return [...matches.values()].sort((a,b)=>descending(a.stamp,b.stamp)||b.s.time-a.s.time||b.s.id-a.s.id)
    .slice(offset,offset+limit).map(({s,days})=>({...s,dates:[...days].sort(descending)}));
}
