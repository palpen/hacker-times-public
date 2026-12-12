import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('a previous headlines-only preference cannot hide the paper or its comments',()=>{
  const storage=new Map([['ht.theme','dark'],['ht.compact','true']]);
  const classes=new Set();
  const documentElement={dataset:{},classList:classes};
  runInNewContext(readFileSync(new URL('../assets/theme.client',import.meta.url),'utf8'),{
    document:{documentElement},localStorage:{getItem:k=>storage.get(k)}
  });
  assert.equal(documentElement.dataset.theme,'dark');
  assert.equal(classes.has('compact'),false);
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
  runInNewContext(readFileSync(new URL('../assets/reader.client',import.meta.url),'utf8'),{
    window:new EventTarget(),document,location:{pathname:'/saved'},localStorage:{getItem:()=>JSON.stringify(state)}
  });
  const html=nodes['#personal'].innerHTML;
  assert.ok(html.includes('<a href="/story/42">News &amp; views</a>'));
  assert.ok(html.includes('data-save="42"'));
  assert.doesNotMatch(html,/Former timeline|Following|developing-news|data-follow/);
});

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
  runInNewContext(readFileSync(new URL('../assets/reader.client',import.meta.url),'utf8'),{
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
