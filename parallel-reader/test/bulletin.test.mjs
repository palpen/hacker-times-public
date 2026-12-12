import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {rss,mailRoute} from '../src/bulletin.mjs';

const origin='https://paper.example.org';
const generatedAt='2026-12-13T11:58:00Z';
function story(id,fields={}) {
  return {id,title:'Original '+id,headline:'Headline '+id,placement:'section',
    summarySource:'article',publisher:'Publisher',url:'https://example.org/'+id,
    summary:'Some additional context on this topic.',category:'Science',...fields};
}

test('RSS keeps permanent story URLs and escapes XML labels and HTML descriptions',()=>{
  const stories=[story(1,{
    time:1797039980,headline:'An <unknown> & "escaped" headline',category:'Arts & Culture',
    summary:'An embedded <em>element</em> and some more text.'
  }),story(2,{summarySource:'unavailable',publisher:'News & Views',category:''})];
  const xml=rss(origin,{generatedAt,stories});
  assert.match(xml,/<title>An &lt;unknown&gt; &amp; &quot;escaped&quot; headline<\/title>/);
  assert.match(xml,/<category>Arts &amp; Culture<\/category>/);
  assert.match(xml,/<category>News<\/category>/);
  assert.match(xml,/&amp;lt;em&amp;gt;element&amp;lt;\/em&amp;gt;/);
  assert.match(xml,/<description>News &amp;amp; Views<\/description>/);
  assert.ok(xml.includes('<link>'+origin+'/story/1</link><guid isPermaLink="true">'+origin+'/story/1</guid>'));
  assert.ok(xml.includes('<pubDate>'+new Date(stories[0].time*1000).toUTCString()+'</pubDate>'));
  assert.ok(xml.includes('<pubDate>'+new Date(generatedAt).toUTCString()+'</pubDate>'));
});

test('RSS includes only front-page stories, in order and bounded to 40',()=>{
  const stories=[story(0),story('1'),story(2,{placement:'section-only'}),story(3,{placement:'discussion'}),
    ...Array.from({length:42},(_,i)=>story(i+4))];
  const xml=rss(origin,{generatedAt,stories});
  assert.deepEqual(Array.from(xml.matchAll(/<link>https:\/\/paper.example.org\/story\/(\d+)<\/link>/g),m=>Number(m[1])),
    Array.from({length:40},(_,i)=>i+4));
  assert.doesNotMatch(rss(origin,{generatedAt,stories:[]}),/<item>/);
});

const get=(env,path)=>mailRoute(new Request(origin+path),env);
const post=(env,path,body,headers={Origin:origin})=>mailRoute(new Request(origin+path,{
  method:'POST',headers,body:new URLSearchParams(body)
}),env);

test('retired mail endpoints return 410 without reading storage or calling a provider',async t=>{
  const request=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected network request')});
  const env={get DB(){throw Error('Unexpected storage access')}};
  for(const path of ['/api/mail','/api/mail/sample?mode=old','/api/mail/run','/api/mail/subscribe',
    '/api/mail/other','/confirm-subscription?token=old']){
    for(const response of [await get(env,path),await post(env,path,{})]){
      assert.equal(response.status,410);
      assert.doesNotMatch(await response.text(),/<form|href="\/subscribe"/);
    }
  }
  assert.equal(request.mock.callCount(),0);
  assert.equal(await get(env,'/feed.xml'),null);
});

const token='a'.repeat(64);
const link='/unsubscribe?token='+token;
function fixture(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('../schema/mail.sql',import.meta.url),'utf8'));
  const seed=db.prepare('INSERT INTO mail_subscribers VALUES (?,?,?,?)');
  seed.run('reader@example.org','legacy',token,Date.now());
  seed.run('other@example.org','legacy','b'.repeat(64),Date.now());
  const env={DB:{
    batch:statements=>statements.map(s=>s.run()),
    prepare(sql){
      const stmt=db.prepare(sql);
      return {bind(...args){return {
        first:()=>stmt.get(...args),
        run:()=>({meta:stmt.run(...args)})
      }}};
    }
  }};
  const preferences=()=>db.prepare('SELECT modes FROM mail_subscribers ORDER BY unsub').all().map(r=>r.modes);
  return {env,preferences};
}

test('a legacy unsubscribe link requires an explicit same-origin POST and updates only the matching subscriber',async t=>{
  const {env,preferences}=fixture(t);
  const response=await get(env,link);
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/<form action="\/unsubscribe" method="post">/);
  assert.doesNotMatch(html,/@example.org/);
  assert.equal((await post(env,'/unsubscribe',{token},{Origin:'https://elsewhere.example.org'})).status,403);
  assert.equal((await post(env,'/unsubscribe',{token:'bad'})).status,410);
  assert.equal((await post(env,'/unsubscribe',{token:'x'.repeat(3000)})).status,400);
  assert.deepEqual(preferences(),['legacy','legacy']);
  assert.equal((await post(env,'/unsubscribe',{token})).status,200);
  assert.deepEqual(preferences(),['legacy']);
  assert.equal((await get(env,link)).status,410);
});

test('a mail client can still unsubscribe in one click with the original token',async t=>{
  const {env,preferences}=fixture(t);
  const response=await post(env,link,{'List-Unsubscribe':'One-Click'},{});
  assert.equal(response.status,200);
  assert.deepEqual(preferences(),['legacy']);
});
