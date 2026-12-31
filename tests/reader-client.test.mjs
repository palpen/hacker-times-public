import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

// Exercise the actual browser bytes after bundling the Worker. No custom
// extension, text or file loader should be necessary for these imports.
const bundle = await build({
  entryPoints:['lib/reader/assets.mjs'],bundle:true,platform:'browser',
  format:'esm',target:'es2022',minify:true,write:false,
});
const moduleURL = 'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64');
const {readerAsset} = await import(moduleURL);
const request = (path,opts) => new Request('https://example.com' + path,opts);
const client = await readerAsset(request('/reader.js?v=16')).text();
const theme = await readerAsset(request('/theme.js')).text();

test('production serves only the requested reader resources and reuses the licensed masthead',async()=>{
  const resources = new Map([
    ['/reader.js','text/javascript'], ['/theme.js','text/javascript'], ['/paper.css','text/css'],
    ['/masthead.woff2','font/woff2'], ['/font-license','text/plain'], ['/art/listening.webp','image/webp'],
  ]);
  for(const [path,type] of resources) {
    const response=readerAsset(request(path+'?v=1'));
    assert.equal(response.status,200);
    assert.equal(response.headers.get('content-type').split(';')[0],type);
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.equal(readerAsset(request(path,{method:'HEAD'})).body,null);
    assert.equal(readerAsset(request(path,{method:'POST'})).status,405);
    const etag=response.headers.get('etag');
    if(etag) assert.equal(readerAsset(request(path,{headers:{'if-none-match':etag}})).status,304);
    const body=Buffer.from(await response.arrayBuffer());
    assert.ok(body.byteLength>0);
    if(path==='/masthead.woff2')assert.deepEqual(body,readFileSync('public/fonts/ManufacturingConsent-HackerTimes.woff2'));
    if(path==='/font-license')assert.deepEqual(body,readFileSync('public/fonts/OFL-ManufacturingConsent.txt'));
    if(path==='/art/listening.webp') {
      const hash = '8ff30d90ef95200fc933747480b9316df82fa65740756bbbb335159139052aa3';
      assert.equal(createHash('sha256').update(body).digest('hex'),hash);
      assert.equal(etag,'"'+hash.slice(0,16)+'"');
      assert.equal(response.headers.get('cache-control'),'public, max-age=86400');
      assert.deepEqual(Buffer.from(await readerAsset(request(path)).arrayBuffer()),body);
    }
    if(path==='/paper.css') {
      assert.match(body.toString(),/url\(\/masthead\.woff2\)/);
      assert.match(body.toString(),/@media print/);
    }
  }
  for(const path of ['/','/foo/reader.js','/story/123','/reader-assets/reader.js','/favicon.svg','/art/lead.webp','/listening.webp']){
    assert.equal(readerAsset(request(path)),null);
  }
});

test('the existing production theme remains available when no local reader theme is set',()=>{
  const documentElement={dataset:{}};
  runInNewContext(theme,{
    document:{documentElement},localStorage:{getItem:k=>k==='hacker-times-theme'?'dark':null},
  });
  assert.equal(documentElement.dataset.theme,'dark');
});

test('a previous headlines-only preference cannot hide the paper or its comments',()=>{
  const storage=new Map([['ht.theme','dark'],['ht.compact','true']]);
  const classes=new Set();
  const documentElement={dataset:{},classList:classes};
  runInNewContext(theme,{
    document:{documentElement},localStorage:{getItem:k=>storage.get(k)}
  });
  assert.equal(documentElement.dataset.theme,'dark');
  assert.equal(classes.has('compact'),false);
});

test('Escape returns shortcut search to the focused comment and header search to its toggle',()=>{
  const window=new EventTarget();
  const control=tagName=>({tagName,setAttribute(){},focus(){document.activeElement=this}});
  const comment=control('A'), search=control('BUTTON'), query=control('INPUT');
  const nodes={
    '#issue':{textContent:JSON.stringify({stories:[],front:[]})},
    '#menu-toggle':control('BUTTON'),'#search-toggle':search,'#query':query,
    '#menu-panel':{},'#quick-search':{},'#theme':{}
  };
  const document={querySelector:s=>nodes[s]??null,querySelectorAll:()=>[],addEventListener(){}};
  runInNewContext(client,{window,document,location:{pathname:'/story/42'}});
  const press=key=>window.dispatchEvent(Object.assign(new Event('keydown'),{key}));

  comment.focus();
  press('/');
  assert.equal(document.activeElement,query);
  press('Escape');
  assert.equal(document.activeElement,comment);
  assert.equal(nodes['#quick-search'].hidden,true);

  search.onclick({preventDefault(){}});
  assert.equal(document.activeElement,query);
  press('Escape');
  assert.equal(document.activeElement,search);

  comment.focus();
  press('/');
  comment.focus=()=>{}; // The original comment is no longer focusable.
  press('Escape');
  assert.equal(document.activeElement,search);
});

test('existing bookmarks render on Saved stories without legacy timelines',()=>{
  const state={saved:{42:{id:42,headline:'News & views',publisher:'Paper',category:'Culture'}},
    following:{a:{id:'a',title:'Former timeline'}}};
  const nodes={
    '#issue':{textContent:JSON.stringify({stories:[],front:[]})},'#personal':{},
    '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
    '#menu-panel':{},'#quick-search':{},'#theme':{}
  };
  const document={querySelector:s=>nodes[s]??null,querySelectorAll:()=>[],addEventListener(){}};
  runInNewContext(client,{
    window:new EventTarget(),document,location:{pathname:'/saved'},localStorage:{getItem:()=>JSON.stringify(state)}
  });
  const html=nodes['#personal'].innerHTML;
  assert.ok(html.includes('<a href="/story/42">News &amp; views</a>'));
  assert.ok(html.includes('data-save="42"'));
  assert.doesNotMatch(html,/Former timeline|Following|developing-news|data-follow/);
});

test('removing a focused bookmark keeps Tab at the next saved story',async()=>{
  let saved=JSON.stringify({saved:Object.fromEntries([1,2,3,4].map(id=>[id,{id}]))});
  let click;
  const list={
    set innerHTML(html){
      document.activeElement=null;
      this.children=Array.from(html.matchAll(/data-save="(\d+)"/g),([,id])=>({
        id,focus(){document.activeElement=this},
        button:{
          dataset:{save:id},closest(){return this},matches:s=>s==='[data-save]',
          setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}
        }
      }));
      if(!this.children.length) this.children.push({focus(){document.activeElement=this}});
    },
    get lastElementChild(){return this.children.at(-1)}
  };
  const nodes={
    '#issue':{textContent:JSON.stringify({stories:[],front:[]})},'#personal':list,'#bookmark-status':{},
    '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
    '#menu-panel':{},'#quick-search':{},'#theme':{}
  };
  const document={
    querySelector:s=>nodes[s]??null,
    querySelectorAll:s=>s.endsWith('[data-save]')?list.children.map(row=>row.button).filter(Boolean):[],
    addEventListener(name,fn){if(name==='click') click=fn}
  };
  runInNewContext(client,{
    window:new EventTarget(),document,location:{pathname:'/saved'},
    localStorage:{getItem:()=>saved,setItem:(_,value)=>saved=value}
  });
  async function remove(index){
    const target=list.children[index].button;
    document.activeElement=target;
    await click({target});
  }
  assert.equal(document.activeElement,null);
  await remove(1);
  assert.equal(document.activeElement?.id,'2');
  assert.equal(document.activeElement.tabIndex,-1);
  await remove(2);
  assert.equal(document.activeElement?.id,'2');
  await remove(0);
  await remove(0);
  assert.equal(document.activeElement,list.children[0]);
  assert.deepEqual(JSON.parse(saved).saved,{});
});

for (const removing of [false,true]) {
  function setup() {
    const story={id:42,headline:'News'},key='ht.reader.v1';
    const storage=new Map([[key,JSON.stringify({saved:removing?{42:story}:{}})]]);
    const localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
    function tab(item) {
      const button={
        dataset:{save:'42'},matches:s=>s==='[data-save]',closest:()=>button,
        setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}
      };
      const nodes={
        '#issue':{textContent:JSON.stringify({stories:[item],front:[42]})},
        '#toast':{hidden:true},'#bookmark-status':{},
        '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
        '#menu-panel':{},'#quick-search':{},'#theme':{}
      };
      let click;
      const document={
        querySelector:s=>nodes[s]??null,querySelectorAll:s=>s==='[data-save]'?[button]:[],
        addEventListener(name,fn){if(name==='click')click=fn}
      };
      runInNewContext(client,{
        window:new EventTarget(),document,location:{pathname:'/archive/demo'},localStorage,
        setTimeout(){},clearTimeout
      });
      return {button,nodes,click:()=>click({target:button})};
    }
    return {story,key,storage,localStorage,tab};
  }

  test(`bookmark ${removing?'removal':'save'} announces success without covering links`,async()=>{
    const {story,tab,localStorage}=setup();
    const {button,nodes,click}=tab(story);
    await click();
    assert.equal(nodes['#toast'].hidden,true,'bookmark feedback must not cover the comment link');
    assert.equal(nodes['#bookmark-status'].textContent,removing?'Bookmark removed':'Saved on this device');
    assert.equal(button['aria-pressed'],String(!removing));

    localStorage.setItem=()=>{throw Error('Storage full')};
    await click();
    assert.equal(nodes['#bookmark-status'].textContent,'');
    assert.equal(nodes['#toast'].hidden,false);
    assert.match(nodes['#toast'].textContent,/Device storage unavailable/);
  });

  test(`a stale ${removing?'Remove':'Save'} does not undo another tab's bookmark action`,async()=>{
    const {story,key,storage,tab}=setup();
    const first=tab(story),second=tab({...story,headline:'Older headline'});
    await first.click();
    assert.deepEqual(JSON.parse(storage.get(key)).saved,removing?{}:{42:story});
    assert.equal(second.button.title,removing?'Remove bookmark':'Save story');
    await second.click();
    assert.deepEqual(JSON.parse(storage.get(key)).saved,removing?{}:{42:story});
    assert.equal(second.button.title,removing?'Save story':'Remove bookmark');
  });
}

test('scrolling to the visible front-page footer advances only tracked reading progress',()=>{
  const issue={timestamp:20,front:[2,3],stories:[{id:2,comments:9},{id:3,comments:5}]};
  const previous={base:{time:10,front:[1]},opened:{2:11},saved:{1:{id:1}},
    discussions:{2:4,6:3},following:{a:{id:'a',at:7},c:{id:'c',at:8}}};
  const key='ht.reader.v1',storage=new Map([[key,JSON.stringify(previous)]]);
  const localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const window=Object.assign(new EventTarget(),{innerHeight:800,scrollY:0});
  const nodes={
    '#issue':{textContent:JSON.stringify(issue)},
    '#footer':{getBoundingClientRect:()=>({top:1800-window.scrollY})},
    '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
    '#menu-panel':{},'#quick-search':{},'#theme':{}
  };
  const document={visibilityState:'visible',querySelector:s=>nodes[s]??null,querySelectorAll:()=>[],addEventListener(){}};
  runInNewContext(client,{
    window,document,location:{pathname:'/'},localStorage,AbortSignal,fetch:async()=>Response.json({})
  });
  const progress=()=>JSON.parse(storage.get(key));
  const scroll=y=>{window.scrollY=y;window.dispatchEvent(new Event('scroll'))};
  assert.deepEqual(progress(),previous);
  scroll(1000);
  assert.deepEqual(progress(),previous);
  document.visibilityState='hidden';
  scroll(1050);
  assert.deepEqual(progress(),previous);
  const saved={...previous.saved,8:{id:8}};
  storage.set(key,JSON.stringify({...previous,saved})); // Bookmarked in another tab.
  document.visibilityState='visible';
  scroll(1100);
  assert.deepEqual(progress(),{...previous,saved,base:{time:20,front:[2,3],done:true},
    discussions:{2:9,6:3}});
});

test('pagination and nested replies keep the freshness of a refreshed discussion', async () => {
  let expand;
  const nodes = {
    '#issue': {textContent:JSON.stringify({stories:[{id:42}],front:[42]})},
    '#comments': {dataset:{id:42},hasAttribute:()=>false},
    '#discussion': {addEventListener(type,fn){if(type==='click')expand=fn}},
    '#count': {}, '#comments h2': {}, '#menu-toggle': {setAttribute(){}},
    '#search-toggle': {setAttribute(){}}, '#menu-panel': {}, '#quick-search': {}, '#theme': {},
  };
  const document = {querySelector:s=>nodes[s]??null,querySelectorAll:()=>[],addEventListener(){}};
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    return Response.json({total:12, comments:[], more:true, refreshedAt:12345});
  };
  runInNewContext(client, {
    window:new EventTarget(), document, fetch, AbortSignal,
    location:{pathname:'/story/42',hash:'#comments'},
    localStorage:{getItem:()=>null,setItem(){}}, IntersectionObserver:class {observe(){}},
  });
  await new Promise(resolve=>setImmediate(resolve));
  for (const dataset of [{parent:42,offset:10,depth:0}, {parent:51,offset:2,depth:1}]) {
    expand({target:{closest:()=>({dataset})}});
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.deepEqual(calls, [
    '/api/discussion/42?parent=42&offset=0&sort=ranked&refresh=1',
    '/api/discussion/42?parent=42&offset=10&sort=ranked&since=12345',
    '/api/discussion/42?parent=51&offset=2&sort=ranked&since=12345',
  ]);
});

test('Back restores Newest, pagination, open replies and related headline focus from fresh pages', async () => {
  const history = {replaceState(value){this.state=structuredClone(value)}};
  const tick = () => new Promise(resolve=>setImmediate(resolve));
  async function visit(ids=[43,44],interrupt=false) {
    const window = Object.assign(new EventTarget(), {history,scrollY:0,scrollTo(x,y){this.scrollY=y}});
    const headlines = ids.map(id=>({
      href:'/story/'+id,
      focus(options){document.activeElement=this;this.preventScroll=options?.preventScroll},
    }));
    const newest = {dataset:{order:'newest'},hasAttribute:()=>false,setAttribute(k,v){this[k]=v}};
    const branch = {dataset:{branch:'51'},open:false};
    const more = {dataset:{parent:'42',offset:'10',depth:'0',branch:''},closest:()=>more};
    let click;
    const root = {addEventListener(type,fn){if(type==='click')click=fn}};
    const nodes = {
      '#issue':{textContent:JSON.stringify({stories:[{id:42}],front:[42]})},
      '#comments':{dataset:{id:42},hasAttribute:()=>false}, '#discussion':root, '#count':{},
      '#menu-toggle':{setAttribute(){}}, '#search-toggle':{setAttribute(){}},
      '#menu-panel':{}, '#quick-search':{}, '#theme':{},
    };
    const document = {
      querySelector:s=>nodes[s]??null, addEventListener(){},
      querySelectorAll(s) {
        if(s.startsWith('[data-order]'))return [newest];
        if(s==='#discussion [data-parent]')return [more];
        if(s==='#discussion details')return [branch];
        if(s==='#article .listing a.headline')return headlines;
        return [];
      },
    };
    const calls = [];
    runInNewContext(client,{
      window,document,AbortSignal,location:{pathname:'/story/42',hash:''},
      localStorage:{getItem:()=>null,setItem(){}}, IntersectionObserver:class {observe(){}},
      fetch:async url=>{
        calls.push(url);
        const second=url.includes('offset=10');
        return Response.json({total:12,more:!second,refreshedAt:678,
          comments:second?[{id:51,text:'Updated',childCount:2}]:[]});
      },
    });
    if(interrupt) window.dispatchEvent(new Event('keydown'));
    await tick();
    return {window,document,headlines,newest,branch,more,calls,expand:()=>click({target:more})};
  }
  const first=await visit();
  first.newest.onclick();
  await tick();
  first.expand();
  await tick();
  first.branch.open=true;
  first.window.scrollY=1700;
  first.headlines[0].focus();
  first.window.dispatchEvent(new Event('pagehide'));
  const back=await visit([44,43]);
  assert.deepEqual(back.calls,[
    '/api/discussion/42?parent=42&offset=0&sort=newest&refresh=1',
    '/api/discussion/42?parent=42&offset=10&sort=newest&since=678',
  ]);
  assert.equal(back.newest['aria-pressed'],'true');
  assert.match(back.more.outerHTML,/Updated/);
  assert.equal(back.branch.open,true);
  assert.equal(back.window.scrollY,1700);
  assert.equal(back.document.activeElement,back.headlines[1]);
  assert.equal(back.headlines[1].preventScroll,true);
  assert.equal((await visit([44])).document.activeElement,undefined);
  const interrupted=await visit([43],true);
  assert.equal(interrupted.document.activeElement,undefined);
  assert.equal(interrupted.window.scrollY,0);
});

test('Back restores focused replies by comment ID on the refreshed thread only',()=>{
  const history = {state:{other:1},replaceState(value){this.state=structuredClone(value)}};
  function visit(ids, entry=history) {
    const window = Object.assign(new EventTarget(), {history:entry});
    const branches = ids.map(id => ({parentElement:{id:'comment-'+id}, open:false}));
    const nodes = {
      '#issue':{textContent:JSON.stringify({stories:[{id:42,comments:41}],front:[42]})},
      '#comments':{dataset:{id:42},hasAttribute:key=>key==='data-focused'},
      '#discussion':{}, '.thread-root':{id:'comment-56'}, '[data-refresh]':{},
      '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
      '#menu-panel':{},'#quick-search':{},'#theme':{},
    };
    runInNewContext(client,{
      window,location:{pathname:'/story/42',search:'?thread=56'},
      document:{querySelector:s=>nodes[s],querySelectorAll:s=>s==='#discussion details'?branches:[],addEventListener(){}},
      localStorage:{getItem(){},setItem(){}},IntersectionObserver:class {observe(){}},
    });
    return {branches,leave:()=>window.dispatchEvent(new Event('pagehide'))};
  }
  const first = visit([61,62,63]);
  first.branches[0].open = first.branches[1].open = true;
  first.leave();
  const back = visit([64,61,62]);
  assert.deepEqual(back.branches.map(b=>b.open),[false,true,true]);
  assert.equal(history.state.other,1);
  back.branches[2].open = false;
  back.leave();
  assert.deepEqual(visit([61,62]).branches.map(b=>b.open),[true,false]);
  assert.equal(visit([61],{}).branches[0].open,false);
});

function focusedStory(fetch) {
  const discussion={innerHTML:'Freshly rendered reply tree'};
  const nodes={
    '#issue':{textContent:JSON.stringify({stories:[{id:42,comments:32}],front:[42]})},
    '#comments':{dataset:{id:42},hasAttribute:key=>key==='data-focused'},
    '#discussion':discussion, '#comments h2':{}, '.thread-root':{},
    '[data-refresh]':{},'#correction':{},'#toast':{},
    '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
    '#menu-panel':{},'#quick-search':{},'#theme':{},
  };
  let click, copied;
  const document={querySelector:s=>nodes[s]??null,querySelectorAll:()=>[],addEventListener(type,fn){if(type==='click')click=fn}};
  const storage=new Map();
  const location={origin:'https://reader.example',pathname:'/story/42',search:'?thread=56&extra=1',reload() { this.reloaded=true }};
  runInNewContext(client,{
    window:new EventTarget(),document,location,fetch,URLSearchParams,
    navigator:{clipboard:{async writeText(value){copied=value}}},setTimeout(){},clearTimeout(){},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    IntersectionObserver:class {observe(){}},
    FormData:class {constructor(form){return form.fields}},
  });
  const output={},button={};
  const form={
    action:'https://example.com/api/report',
    fields:new URLSearchParams({id:'42',reason:'Wrong date'}),
    querySelector:sel=>sel==='output'?output:button,
    reset(){this.fields.set('reason','')},
  };
  const submit=()=>nodes['#correction'].onsubmit({preventDefault(){},target:form});
  return {discussion,nodes,location,click,get copied(){return copied},form,output,button,submit};
}

test('a focused thread survives startup and a correction uses a same-origin form request',async()=>{
  const requests=[];
  const story=focusedStory(async(url,options)=>{
    requests.push([url,options]);
    return Response.json({message:'Thank you'});
  });
  const {discussion,nodes,location,click,form,output,button,submit}=story;
  assert.equal(requests.length,0);
  assert.equal(discussion.innerHTML,'Freshly rendered reply tree');
  nodes['[data-refresh]'].onclick();
  assert.equal(location.reloaded,true);
  await click({target:{closest:()=>({matches:selector=>selector==='.share'})}});
  assert.equal(story.copied,'https://reader.example/story/42?thread=56#comments');
  assert.equal(nodes['#toast'].textContent,'Thread link copied');
  await submit();
  assert.equal(requests.length,1);
  const [url,options]=requests[0];
  assert.equal(url,form.action);
  assert.equal(options.method,'POST');
  assert.equal(options.referrerPolicy,'same-origin');
  assert.equal(options.mode,'same-origin');
  assert.equal(String(options.body),'id=42&reason=Wrong+date');
  assert.equal(output.textContent,'Thank you');
  assert.equal(button.disabled,false);
  assert.equal(form.fields.get('reason'),'');
});

test('a successful correction retry keeps edits made while sending',async()=>{
  const sent=[];
  const {form,output,button,submit}=focusedStory(async(url,{body})=>{
    sent.push(body.get('reason'));
    if(sent.length===1) throw new TypeError('offline');
    return Response.json({message:'Thank you'});
  });
  await submit();
  assert.match(output.textContent,/try again/i);
  assert.equal(form.fields.get('reason'),'Wrong date');
  assert.equal(button.disabled,false);

  const retry=submit();
  assert.equal(button.disabled,true);
  form.fields.set('reason','Wrong date: Monday, not Tuesday');
  await retry;
  assert.deepEqual(sent,['Wrong date','Wrong date']);
  assert.equal(form.fields.get('reason'),'Wrong date: Monday, not Tuesday');
  assert.match(output.textContent,/Thank you.*not sent/i);
  assert.equal(button.disabled,false);

  await submit();
  assert.equal(sent[2],'Wrong date: Monday, not Tuesday');
  assert.equal(form.fields.get('reason'),'');
  assert.equal(output.textContent,'Thank you');
});

test('legacy dated homepages load matching highlights without changing current reading progress',async()=>{
  const requests=[], saved=[];
  const panel={hidden:true}, picks={dataset:{loadPicks:''},closest:()=>panel};
  const nodes={
    '#issue':{textContent:JSON.stringify({stories:[{id:42}],front:[42]})},
    '#menu-toggle':{setAttribute(){}},'#search-toggle':{setAttribute(){}},
    '#menu-panel':{},'#quick-search':{},'#theme':{},
    '#footer':{getBoundingClientRect:()=>({top:100})},
  };
  const document={visibilityState:'visible',querySelector:s=>nodes[s]??null,
    querySelectorAll:s=>s==='[data-load-picks]'?[picks]:[],addEventListener(){}};
  const window=Object.assign(new EventTarget(),{innerHeight:800,scrollY:1000});
  runInNewContext(client,{
    window,document,location:{pathname:'/',search:'?date=2026-12-01'},URLSearchParams,AbortSignal,
    localStorage:{getItem:()=>JSON.stringify({discussions:{42:13}}),setItem:(...args)=>saved.push(args)},
    fetch:async url=>{requests.push(url);return Response.json({body:'Matching highlights'})},
  });
  await new Promise(resolve=>setImmediate(resolve));
  window.dispatchEvent(new Event('scroll'));
  assert.deepEqual(requests,['/api/exchanges?date=2026-12-01']);
  assert.equal(panel.hidden,false);
  assert.equal(picks.innerHTML,'Matching highlights');
  assert.deepEqual(saved,[]);
});
