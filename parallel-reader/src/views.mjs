import {edit} from './editorial.mjs';
import {threadPath} from './thread-path.mjs';

export const h=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 menu:'M3 6h18M3 12h18M3 18h18',
 search:'M21 21l-5.4-5.4M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
 save:'M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z',
 comment:'M20.5 10.5a8.5 8.5 0 0 1-8.5 8.5 10 10 0 0 1-4.2-1L3 20l1.5-5A8.5 8.5 0 1 1 20.5 10.5Z',
 moon:'M20.8 13.5A9 9 0 0 1 10.5 3.2 9 9 0 1 0 20.8 13.5Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2M12 21v2M3 3l2 2M19 19l2 2M1 12h2M21 12h2M3 21l2-2M19 5l2-2M12 21v2',
 paper:'M3 4h18v16H3zM3 10h18M12 10v10',
 share:'M12 3v12M8 7l4-4 4 4M5 11H3v10h18V11h-2',
 close:'M5 5l14 14M5 19 19 5',
 chevron:'M6 9l6 6 6-6',
};
const ico=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const tool=(name,label,id,other='')=>`<button type="button" id="${id}" class="tool" title="${label}" aria-label="${label}">${ico(name,20)}${other}</button>`;
const toronto='America/Toronto';
const dayFmt=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:toronto});
const timeFmt=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:toronto});
const shortFmt=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:toronto});
const dateFmt=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export const calendar=v=>v&&Number.isFinite(Date.parse(v))?dateFmt.format(new Date(v.slice(0,10))):'';
const age=t=>{const n=Math.max(0,(Date.now()/1000-t)/60);return n<1?'just now':n<60?Math.floor(n)+'m ago':n<1440?Math.floor(n/60)+'h ago':n<10080?Math.floor(n/1440)+'d ago':shortFmt.format(t*1000)};
const ext=(url,label,cls='')=>`<a class="${cls}" href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(label)}</a>`;
export const topics=['Technology','AI','Software','Science','Culture','Business','Games'];
const menuLinks=[['/','Front page'],['/discussion','Discussions'],['/show','Show HN'],['/ask','Ask HN'],['/launch','Launch HN'],['/weekend','Weekend reads'],['/archive','Archive']];
const mainLinks=[['/','Front Page'],...topics.map(t=>['/section/'+t.toLowerCase(),t]),['/show','Show HN'],['/ask','Ask HN']];
const linkList=(links,path)=>links.map(([u,t])=>`<a href="${u}"${path===u?' aria-current="page"':''}>${h(t)}</a>`).join('');
export const subNav=(links,path)=>`<nav class="subnav" aria-label="Browse this section">${linkList(links,path)}</nav>`;
const brand='<a class="brand" href="/" aria-label="Hacker Times home">Hacker Times</a>';
const encode=d=>JSON.stringify(d).replace(/</g,'\\u003c').replace(/>/g,'\\u003e');
export const front=d=>d.stories.filter(s=>['lead','top','section'].includes(s.placement));
export const mini=s=>({id:s.id,headline:edit(s).headline,comments:s.comments,publisher:s.publisher,category:s.category,time:s.time});
export const mainStory=s=>`/story/${s.id}`;
export function page({url,origin,edition:d,body,title,desc,story,stories=[],status=200,canonical}){
 const path=url.pathname,stamp=new Date(d.generatedAt);
 const heading=title?title+' — Hacker Times':'Hacker Times';
 const overview=desc||'Read the latest Hacker News stories and explore trending comments.';
 const model={front:front(d).map(s=>s.id),timestamp:d.generatedAt,stories:[...new Map([...d.stories,...stories,...(story?[story]:[])].map(s=>[s.id,mini(s)])).values()]};
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(heading)}</title><meta name="description" content="${h(overview)}"><link rel="canonical" href="${h(origin+(canonical||url.pathname+url.search))}"><link rel="alternate" type="application/rss+xml" title="Hacker Times" href="/feed.xml"><meta property="og:title" content="${h(title||'Hacker Times')}"><meta property="og:description" content="${h(overview)}"><meta property="og:type" content="${story?'article':'website'}"><meta property="og:url" content="${h(origin+(canonical||url.pathname+url.search))}"><meta property="og:image" content="${h(origin)}/card/${story?.id||'front'}.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
 <link rel="icon" href="/favicon.svg"><link rel="preload" href="/masthead.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/paper.css?v=13">
 <script src="/theme.js?v=12"></script><script type="application/json" id="issue">${encode(model)}</script><script src="/reader.js?v=13" defer></script></head><body>
 <a class="skip" href="#content">Skip to stories</a><div class="shell">
 <header class="mast">
 <div class="utility"><div>${tool('menu','All sections','menu-toggle')}<a href="/search" aria-label="Search" title="Search" class="tool" id="search-toggle">${ico('search',20)}</a></div><div class="date">${dayFmt.format(stamp)}</div><div>${tool('moon','Switch theme','theme',ico('sun',20))}<a href="/saved" class="tool" aria-label="Saved stories" title="Saved stories">${ico('save',20)}</a></div></div>
 <div class="nameplate">${brand}<div class="time">Updated ${timeFmt.format(stamp)} ET</div></div>
 <div id="menu-panel" hidden><nav aria-label="All sections">${linkList([...menuLinks,...mainLinks.slice(1,8),['/saved','Saved stories'],['/subscribe','RSS'],['/about','About the paper']],path)}</nav></div>
 <form id="quick-search" action="/search" hidden><label for="query">Search all editions</label><input type="search" id="query" name="q" placeholder="Stories, original HN titles and publishers" maxlength="180"><button class="solid">Search</button></form>
 <nav class="navigation" aria-label="Main">${linkList(mainLinks,path)}</nav></header>
 ${d._fallback||Date.now()-+stamp>43200000?`<p class="notice">Reading a saved edition from ${dayFmt.format(stamp)}, ${timeFmt.format(stamp)} ET. <a href="/">Check for updates</a></p>`:''}
 <main id="content">${body}</main>
 <footer id="footer">
  ${brand}
  <nav aria-label="Footer">${linkList([['/archive','Archive'],['/subscribe','RSS'],['/about','About'],['https://hackertimes.ca/','Original site']],path)}</nav>
 </footer>
 </div><div id="toast" role="status" hidden></div></body></html>`,{status,headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-cache','x-edition-version':String(d.publicationVersion),'referrer-policy':'strict-origin-when-cross-origin','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; img-src 'self' https://hackertimes.ca data:; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"}})
}
export const label=(name)=>`<div class="kicker">${h(name)}</div>`;
const save=s=>`<button class="bookmark" data-save="${s.id}" aria-label="Save story" aria-pressed="false" title="Save story">${ico('save',17)}</button>`;
export const meta=(s,b=edit(s))=>`<div class="meta">${ext(s.url,s.publisher,'publisher')}<span title="Submitted to Hacker News ${new Date(s.time*1000).toUTCString()}">${age(s.time)} on HN</span><a class="comment-link" href="/story/${s.id}#comments" data-count="${s.id}" aria-label="${s.comments} comments">${ico('comment',15)}<span>${s.comments.toLocaleString('en-US')}</span></a>${save(s)}</div>`;
const image=(s,hero=false)=>{
 const own=s.id===50857431||(!s.image&&hero&&s.category==='AI'&&/\b(audio|voice|speech|hear|sound|video|vision)\b/i.test(s.title+' '+s.summary));
 if(!own&&!/^https:\/\/hackertimes\.ca\/images\/[0-9a-f]{64}$/.test(s.image||''))return '';
 const src=own?'/art/listening.webp':s.image;
 return `<figure class="${own?'engraving':'photo'}"><a href="/story/${s.id}"><img src="${h(src)}" ${hero?'fetchpriority="high"':'loading="lazy"'} alt="${own?'A figure looks up at an engraved profile dissolving into a sound wave.':h(s.imageAlt||s.headline)}"></a><figcaption>${own||s.imageKind==='illustration'?'AI illustration':h(s.imageCredit||s.publisher)}</figcaption></figure>`;
};
export function item(s,variant='',opts={}){
 const b=edit(s),lead=variant==='lead',slim=variant==='slim',pic=lead||opts.picture?image(s,lead):'';
 return `<article class="story ${variant}${b.thin?' thin':''}" data-story="${s.id}">${opts.label||b.kind||lead?label(opts.label||b.kind||s.category):''}
 <${lead?'h1':'h2'}><a class="headline" href="/story/${s.id}">${h(b.headline)}</a></${lead?'h1':'h2'}>
 ${!slim&&b.deck&&!b.thin?`<p class="deck">${h(b.deck)}</p>`:''}
 ${meta(s,b)}${pic}${opts.archive&&s.dates?.length?`<p class="dates">In ${s.dates.length} edition${s.dates.length===1?'':'s'} · ${s.dates.slice(0,3).map(d=>`<a href="/archive/${d}">${calendar(d)}</a>`).join(' · ')}</p>`:''}
 </article>`;
}
const section=(name,href='')=>`<h2 class="section-heading">${href?`<a href="${href}">${h(name)}</a>`:h(name)}</h2>`;
export const listing=(stories,opts={})=>stories.length?`<div class="listing">${stories.map(s=>item(s,'row',opts)).join('')}</div>`:'<p class="empty">No stories matched. <a href="/search">Search all editions</a></p>';
const hn=id=>'https://news.ycombinator.com/item?id='+Number(id);
export const talkTitle='Trending Comments on Hacker News';
export function discussionBlock(picks,stories,single=false){
 return picks.map(pick=>{
  const story=stories.find(s=>s.id===pick.storyId);
  if(!story)return '';
  const thread=threadPath(story.id,pick.id);
  return `<article class="pick">
   ${single?'':`<h3><a href="/story/${story.id}">${h(edit(story).headline)}</a></h3>`}
   <blockquote cite="${thread}"><p>“${h(pick.text)}”</p><cite><a href="${thread}">${h(pick.author)}</a></cite></blockquote>
   <a class="thread-size" href="${thread}" aria-label="${pick.replies} replies to ${h(pick.author)}">${ico('comment',16)} <strong>${pick.replies} replies</strong></a>
  </article>`;
 }).join('');
}
export function discussionSection(picks,stories,mode='front'){
 const single=mode==='story',desk=mode==='desk';
 if(picks&&picks.length===0)return desk?'<p class="empty">No featured comments right now. Explore the full discussions below.</p>':'';
 const title=single?'A comment that got readers talking':`<a href="/discussion">${h(talkTitle)}</a>`;
 const head=desk?'':`<div class="talk-head"><h2>${title}</h2></div>`;
 return `<section class="talk" ${picks===null?'hidden':''}>${head}
  <div class="picks"${picks===null?` data-load-picks="${single?stories[0].id:''}"`:''}>${discussionBlock(picks||[],stories,single)}</div>
 </section>`;
}
export function discussionPage(d,picks){
 return heading(talkTitle)+discussionSection(picks,d.stories,'desk')+section('Stories with the most comments')+
  listing([...d.stories].sort((a,b)=>b.comments-a.comments).slice(0,10));
}
export function home(d,picks){
 const all=front(d),sorted=[...all].sort((a,b)=>Number(edit(a).thin)-Number(edit(b).thin)),[lead,...rest]=sorted;
 const top=rest.slice(0,3),below=rest.slice(3,7),desk=rest.slice(7);
 return `<div id="front">
 <div class="opening"><section>${item(lead,'lead')}</section><aside>${top.map(s=>item(s,'secondary',{label:edit(s).kind||s.category})).join('')}</aside></div>
 <div class="columns four">${below.map(s=>item(s,'brief')).join('')}</div>
 ${discussionSection(picks,d.stories)}
 <div class="desks">${topics.map(cat=>{const selected=desk.filter(s=>s.category===cat);return !selected.length?'':`<section>${section(cat,'/section/'+cat.toLowerCase())}${selected.map((s,i)=>item(s,i?'slim':'brief',{picture:i===0&&!edit(s).thin})).join('')}</section>`}).join('')}</div></div>`;
}
export function heading(title,sub=''){return `<header class="heading"><h1>${h(title)}</h1>${sub?`<p>${h(sub)}</p>`:''}</header>`}
function threadComment(c,depth=0){
 const children=c.replies||[];
 const count=children.length;
 const below=count?children.map(child=>threadComment(child,depth+1)).join(''):'';
 const byline=`<div class="by">${h(c.author)} · <time datetime="${new Date(c.time*1000).toISOString()}">${shortFmt.format(c.time*1000)}</time></div>`;
 const body=`${byline}<p>${h(c.text)}</p>`;
 if(!depth)return `<article class="thread-root" id="comment-${c.id}">${body}</article>`+below;
 // Stop indenting deep conversations, but keep their replies available.
 const branch=count?`<details><summary>${count} ${count===1?'reply':'replies'}</summary><div class="${depth<4?'children':''}">${below}</div></details>`:'';
 return `<article id="comment-${c.id}" class="comment">${body}${branch}</article>`;
}
function selectedDiscussion(s,focus){
 const count=focus?.replyCount;
 const title=focus?count.toLocaleString('en-US')+' '+(count===1?'reply':'replies')+' to '+focus.comment.author:'Comment thread';
 return `<section id="comments" class="focused-thread" data-id="${s.id}" data-focused>
  <h2 class="section-heading">${h(title)}</h2>
  <div class="actions"><a href="/story/${s.id}#comments">All ${s.comments.toLocaleString('en-US')} comments</a><a href="#article">Back to article</a><button data-refresh>Refresh</button></div>
  <div id="discussion">${focus?threadComment(focus.comment):'<p class="notice">This thread is unavailable. Try refreshing or open all comments.</p>'}</div>
 </section>`;
}
export function storyPage(s,related,picks,focus=undefined){
 const b=edit(s);
 return `<article id="article" class="reading" data-story="${s.id}">${label(b.kind||s.category)}<h1>${h(b.headline)}</h1>${b.deck?`<p class="standfirst">${h(b.deck)}</p>`:''}${meta(s)}
 <div class="actions">${ext(s.url,'Read original','solid')}<button class="share">${ico('share',16)} Copy link</button><a href="/story/${s.id}#comments" class="small-link">Discussion</a></div>
 ${image(s,true)}${b.context?`<p class="context">${h(b.context)}</p>`:''}
 ${b.thin?`<p class="notice">${b.deck?'This brief relies on limited evidence from the '+h(b.sourceLabel.toLowerCase())+'.':'Only the original headline is available.'} Read the source for details.</p>`:''}
 ${b.correction?`<p class="notice"><b>Correction</b> ${h(b.correction)}</p>`:''}
 <details class="evidence"><summary>Sources &amp; editorial notes</summary><dl>
 <dt>HN title</dt><dd>${ext(hn(s.id),s.title)}</dd>
 <dt>Publisher</dt><dd>${ext(s.url,s.publisher)}</dd><dt>Published</dt><dd>${calendar(b.published)||'Date unavailable'}${b.updated?' · Updated '+calendar(b.updated):''}</dd>
 <dt>On Hacker News</dt><dd>${dayFmt.format(s.time*1000)} · ${timeFmt.format(s.time*1000)} ET</dd>
 <dt>Basis</dt><dd>${h(b.sourceLabel)}${b.manual?' · AI-edited from the linked source':b.deck?' · AI-edited by Hacker Times':''}</dd>
 <dt>Corrections</dt><dd>${h(b.correction||'None recorded')}</dd></dl>
 <form id="correction" method="post" action="/api/report"><input type="hidden" name="id" value="${s.id}"><label for="reason">Report an error</label><textarea maxlength="900" id="reason" name="reason" placeholder="Which detail should we check? Please omit personal information." required minlength="8"></textarea><button class="solid">Submit report</button> <output role="status"></output></form></details>
 ${focus!==undefined?selectedDiscussion(s,focus):`${discussionSection(picks,[s],'story')}
 <section id="comments" data-id="${s.id}"><h2 class="section-heading"><span id="count">${s.comments.toLocaleString('en-US')}</span> comments</h2>
 <div class="actions"><button data-order="ranked" aria-pressed="true">HN order</button><button data-order="newest" aria-pressed="false">Newest</button><button data-refresh>Refresh</button>${ext(hn(s.id),'Open on HN','small-link')}</div>
 <div id="discussion" aria-live="polite"><p>Loading discussion…</p></div></section>`}
 ${related.length?section('More from '+s.category)+listing(related):''}</article>`;
}
export const saved=()=>heading('Saved stories','Your bookmarks are saved in this browser.')+
 `<div id="personal"><noscript>Enable JavaScript to see your bookmarks.</noscript></div><div class="actions"><a href="/">Front page</a></div>`;
export const subscribe=origin=>`<div class="reading">
 ${heading('Follow Hacker Times with RSS')}
 <p>To get the latest stories, paste this feed address into your RSS reader.</p>
 <p><a href="/feed.xml">${h(origin)}/feed.xml</a></p>
</div>`;
export function results(q,o,stories){
 const next=new URLSearchParams({...o,q,offset:String(o.offset+24)}),prev=new URLSearchParams({...o,q,offset:String(Math.max(0,o.offset-24))});
 return heading('Search the paper')+`<form class="find" action="/search"><input type="search" name="q" aria-label="Search all editions" maxlength="180" value="${h(q)}" placeholder="Search original titles, publishers and articles"><select name="category" aria-label="Section"><option value="">All sections</option>${topics.map(t=>`<option ${t===o.category?'selected':''}>${t}</option>`).join('')}</select><label>From <input type="date" name="from" value="${h(o.from)}"></label><label>To <input type="date" name="to" value="${h(o.to)}"></label><button class="solid">Search</button></form>
 ${section(q?'Results for “'+q+'”':'Recent stories')}${listing(stories.slice(0,24),{archive:true})}
 <div class="actions">${o.offset?`<a href="/search?${h(prev)}">Previous results</a>`:''}${stories.length>24?`<a href="/search?${h(next)}">More results</a>`:''}</div>`;
}
export function archiveIndex(days,picks){
 return heading('The archive','The last available edition from each UTC date.')+
 `<section class="calendar">${days.map(d=>`<a href="/archive/${d}">${calendar(d)}</a>`).join('')}</section>`+section('From the archives')+listing(picks,{archive:true});
}
export const about=()=>`<article class="reading">${heading('About Hacker Times')}<p>This independent edition turns public Hacker News submissions into a newspaper. It reads the latest published <a href="https://hackertimes.ca/">Hacker Times</a> edition and keeps a separate archive. It is unaffiliated with Hacker News or The New York Times.</p>
<h2>How we edit</h2><p>AI-assisted headlines and summaries draw on linked sources. We keep community titles in their authors’ words and label limited evidence. You can read the original Hacker News comment and its replies here, alongside the story. The comments reflect individual views. AI illustrations are labeled and publisher images belong to their sources.</p>
<h2>Reporting an error</h2><p>Use “Sources &amp; editorial notes” on any story to send a correction to the private review queue. Submissions are stored until reviewed. Please leave out personal information. Approved corrections appear alongside the story.</p>
<h2>Reading privately</h2><p>Your bookmarks and reading progress stay in this browser. Removing this site’s local data clears them. Reading an article marks that story as opened. To check for new comments, the reader requests the current counts for up to ten recent story IDs. When you reach the bottom of the front page, this browser remembers which stories were on it so it can highlight new ones next time.</p>
<h2>Credits</h2><p>News and archives from <a href="https://github.com/palpen/hacker-times-public">Hacker Times</a>. Discussions via Hacker News and Algolia. The masthead uses Manufacturing Consent under the <a href="/font-license">SIL Open Font License</a>.</p></article>`;
