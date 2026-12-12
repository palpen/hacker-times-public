import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {latest,archive,dates,refresh,findStory,search} from '../src/data.mjs';
import {edit} from '../src/editorial.mjs';
const schema=readFileSync(new URL('../schema/data.sql',import.meta.url),'utf8');
const fixture={HT_FETCH:async()=>{throw new Error('offline')}};
const base=await latest(fixture);
const today=base.editionDate,day1='2026-12-11';
function db() {
  const sql=new DatabaseSync(':memory:');
  sql.exec(schema);
  return {
    raw:sql,
    prepare(stmt){
      const s=sql.prepare(stmt);
      return {bind:(...args)=>({
        first:async()=>s.get(...args)||null,
        run:()=>s.run(...args),
        all:async()=>({results:s.all(...args)})
      })};
    },
    batch:async functions=>{
      sql.exec('BEGIN');
      try {functions.forEach(f=>f.run());sql.exec('COMMIT');}
      catch(error){sql.exec('ROLLBACK');throw error;}
    }
  };
}
const clone=(overrides={})=>{
  const {_fallback,...edition}=base;
  return {...edition,...overrides};
};

test('saved editions include stories, discussion highlights and archive dates',async()=>{
  assert.equal(base._fallback,true);
  assert.ok(base.stories.length>10);
  assert.ok(base.discussionHighlights.items.length>0);
  const datesList=await dates(fixture);
  assert.ok(datesList.length>=31);
  assert.equal(datesList[0],today);
  const older=await archive(fixture,day1);
  assert.equal(older.editionDate,day1);
});

test('scheduled refresh only requests editions and archive dates',async()=>{
  const paths=[];
  const env={HT_FETCH:async url=>{
    const {pathname}=new URL(url);
    paths.push(pathname);
    return Response.json(pathname==='/api/archive'?{dates:[today]}:clone());
  }};
  const result=await refresh(env);
  assert.deepEqual(result,{edition:clone()});
  assert.equal(paths[0],'/api/edition');
  assert.ok(paths.every(path=>path==='/api/edition'||path==='/api/archive'));
});

test('Show HN, URL, publisher and original-title search including off-front-page stories',async()=>{
  const matches=await search(fixture,'SHOW HN');
  assert.ok(matches.length>1);
  assert.ok(matches.every(s=>/^show hn:/i.test(s.title)));
  const skiva=await search(fixture,'show hn: retro game console');
  assert.ok(skiva.some(s=>s.id===50838363));
  const byURL=await search(fixture,'simedw.com');
  assert.equal(byURL.length,1);
  assert.ok(byURL[0].dates.length>=2);
  assert.equal(byURL[0].id,50838363);
  assert.equal((await findStory(fixture,'50838363')).title,byURL[0].title);
  assert.equal((await search(fixture,'simedw.com',{date:'2026-11-20'})).length,0);
  assert.equal((await search(fixture,'simedw.com',{date:day1,category:'Games'})).length,1);
  assert.equal((await search(fixture,'simedw.com',{category:'Science'})).length,0);
  const lead=await findStory(fixture,50857431);
  const copy=edit(lead);
  assert.ok((await search(fixture,copy.headline)).some(s=>s.id===lead.id));
  assert.ok((await search(fixture,copy.deck)).some(s=>s.id===lead.id));
  const results=await search(fixture,'',{limit:3});
  assert.deepEqual(await search(fixture,'',{limit:1,offset:1}),[results[1]]);
});
test('coalesce repeated requests and only issue safe read-only requests',async()=>{
  const calls=[];
  const env={HT_FETCH:async(url,init)=>{
    calls.push([url,init.method,init.redirect,init.credentials]);
    return Response.json(clone());
  }};
  const [a,b]=await Promise.all([latest(env),latest(env)]);
  assert.equal(a,b);
  assert.equal(a._fallback,undefined);
  assert.equal(await latest(env),a);
  assert.deepEqual(calls,[['https://hackertimes.ca/api/edition','GET','manual','omit']]);
  assert.equal(await archive(env,'2026-11-31'),null);
  assert.equal(await archive(env,'../../'),null);
  assert.equal(await findStory(env,'/wrong'),null);
  assert.equal(calls.length,1);
});
test('invalid upstream responses leave last good edition available',async()=>{
  for(const response of [new Response('Bad Gateway',{status:502}),Response.json({stories:[]}),
    Response.json(clone({stories:[{...base.stories[0],url:'invalid'}]})),
    Response.json(clone(),{headers:{'Content-length':'5000000'}})]) {
    const data=await latest({HT_FETCH:async()=>response});
    assert.equal(data.publicationVersion,base.publicationVersion);
    assert.equal(data._fallback,true);
  }
});
test('D1 stores new editions, stable links and repeated-day membership',async()=>{
  const DB=db();
  const story={...base.stories[0],id:8411222,url:'https://example.org/needle',
    title:'Test ArchiveNeedle',headline:'Test ArchiveNeedle',publisher:'Example'};
  const fake=edition=>async()=>Response.json(edition);
  const v1=clone({stories:[story],editionDate:day1,generatedAt:day1+'T16:30:00.000Z',publicationVersion:'v1'});
  const v2=clone({stories:[{...story,headline:'New ArchiveNeedle'}],publicationVersion:'v2'});
  const v3=clone({generatedAt:today+'T22:30:00.000Z',publicationVersion:'v3'});
  for(const expected of [v1,v2,v3]){
    DB.raw.exec('UPDATE ht_edition SET checked=0');
    const e=await latest({DB,HT_FETCH:fake(expected)});
    assert.equal(e.publicationVersion,expected.publicationVersion);
  }
  const offline={DB,HT_FETCH:fixture.HT_FETCH};
  assert.equal(DB.raw.prepare('SELECT count(*) AS n FROM ht_edition').get().n,2);
  assert.equal(DB.raw.prepare('SELECT count(*) AS n FROM ht_story').get().n,v3.stories.length+1);
  assert.equal((await findStory(offline,story.id)).headline,'New ArchiveNeedle');
  const [hit]=await search(offline,'archiveneedle');
  assert.equal(hit.headline,'New ArchiveNeedle');
  assert.deepEqual(hit.dates,[today,day1]);
  DB.raw.exec('UPDATE ht_edition SET checked=0');
  const backup=await latest({DB,HT_FETCH:fixture.HT_FETCH});
  assert.equal(backup.publicationVersion,'v3');
  assert.equal(backup._fallback,true);
  const legacy=await latest({DB,HT_FETCH:fake(v1)});
  assert.equal(legacy.publicationVersion,'v3');
  DB.raw.close();
});
