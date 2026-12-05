'use client';
import '../web/developing-news.css';
import {useEffect,useState,useRef} from 'react';
import {ILLUSTRATION_LABEL} from '../lib/illustration-label';
import {categories,type Edition,type Story} from '../lib/contracts';
import {renderDevelopingSection} from '../lib/developing-news/render';
import type {PublicNews} from '../lib/developing-news/types';
import {summaryText} from '../lib/summary';
import {renderDiscussionHighlights} from '../lib/discussion-markup';
import {installDiscussionCarousel} from '../web/discussion-carousel';
import {editionLayout} from '../lib/layout';
import {editionUpdateTime} from '../lib/edition-time';
import {THEME_KEY,resolveTheme,nextTheme,type Theme} from '../lib/theme';
function dateLabel(value:string){return new Date(value).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'America/Toronto'});}
function SearchIcon(){return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8"/><path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="1.8"/></svg>}
function ThemeIcon({theme}:{theme:Theme}){return theme==='dark'?<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.6" fill="none"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M19 5l-1.4 1.4M6.4 17.6 5 19" stroke="currentColor" strokeWidth="1.6"/></svg>:<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M20.5 14.4A8.6 8.6 0 0 1 9.6 3.5 8.7 8.7 0 1 0 20.5 14.4Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>}
function StoryMeta({s}:{s:Story}){return <div className="story-meta"><a href={s.url} target="_blank" rel="noopener noreferrer">{s.publisher}</a><span aria-hidden="true">·</span><a className="discussion-link" href={'https://news.ycombinator.com/item?id='+s.id} target="_blank" rel="noopener noreferrer" title={`${s.score.toLocaleString()} points on Hacker News`}>{s.comments.toLocaleString()} comments</a></div>}
function Photo({s,lead=false}:{s:Story,lead?:boolean}){const [failed,setFailed]=useState(false);const illustration=s.imageKind==='illustration';if(!s.image||failed||illustration&&!lead)return null;return <figure className={illustration?'story-photo editorial-illustration':'story-photo'}><a href={s.url} target="_blank" rel="noopener noreferrer" tabIndex={-1}><img src={s.image} alt={s.imageAlt||s.headline} width={illustration?1536:undefined} height={illustration?512:undefined} loading={lead?'eager':'lazy'} referrerPolicy="no-referrer" onError={()=>setFailed(true)}/></a><figcaption>{illustration?ILLUSTRATION_LABEL:s.imageCredit||s.publisher}</figcaption></figure>}
function Article({s,lead=false,variant='',showDeck=true,showPhoto=true}:{s:Story,lead?:boolean,variant?:string,showDeck?:boolean,showPhoto?:boolean}){return <article data-story-id={s.id} className={'article '+(lead?'lead ':'')+variant}><h2><a href={s.url} target="_blank" rel="noopener noreferrer">{s.headline}</a></h2>{summaryText(s,!showDeck)&&<p className="deck">{summaryText(s,!showDeck)}</p>}<StoryMeta s={s}/>{showPhoto&&<Photo key={s.id} s={s} lead={lead}/>}</article>}
export default function FrontPage({initialEdition}:{initialEdition:Edition}){
 const [developing,setDeveloping]=useState<PublicNews|null>(null);
 useEffect(()=>{fetch('/api/developing-news').then(r=>r.ok?r.json():null).then(data=>setDeveloping(data as PublicNews|null)).catch(()=>{});},[]);
 const [edition,setEdition]=useState<Edition>(initialEdition);
 const railRef=useRef<HTMLDivElement>(null);
 function scrollRail(left:number){railRef.current?.scrollBy({left,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
 const [section,setSection]=useState('Today');const [query,setQuery]=useState('');const [searchOpen,setSearchOpen]=useState(false);
 const [about,setAbout]=useState(false);const [archive,setArchive]=useState(false);const [dates,setDates]=useState<string[]>([]);
 const [error,setError]=useState('');const [loading,setLoading]=useState(false);const [archived,setArchived]=useState(false);
 const [theme,setTheme]=useState<Theme>('light');
 useEffect(()=>{
  const media=window.matchMedia('(prefers-color-scheme: dark)');
  const apply=()=>{let saved=null;try{saved=localStorage.getItem(THEME_KEY)}catch{}const selected=resolveTheme(saved,media.matches);document.documentElement.dataset.theme=selected;document.documentElement.style.colorScheme=selected;setTheme(selected);};
  apply();media.addEventListener('change',apply);return()=>media.removeEventListener('change',apply);
 },[]);
 function chooseTheme(selected:Theme){try{localStorage.setItem(THEME_KEY,selected)}catch{}document.documentElement.dataset.theme=selected;document.documentElement.style.colorScheme=selected;setTheme(selected)}
 function resetTheme(){try{localStorage.removeItem(THEME_KEY)}catch{}const selected=resolveTheme(null,window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=selected;document.documentElement.style.colorScheme=selected;setTheme(selected)}
 useEffect(()=>{fetch('/api/edition').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>setEdition(data as Edition)).catch(()=>setError('The latest edition is unavailable. Showing the saved edition.'));},[]);
 async function loadEdition(date?:string){setLoading(true);setError('');try{const r=await fetch('/api/edition'+(date?'?date='+date:''));if(!r.ok)throw Error();setEdition(await r.json() as Edition);setArchived(!!date);setSection('Today');setQuery('');setArchive(false);}catch{setError('This edition could not be opened. Please try again.');}finally{setLoading(false);}}
 async function openArchive(){setArchive(!archive);setAbout(false);if(!archive){window.scrollTo({top:0,behavior:'smooth'});try{const r=await fetch('/api/archive');if(!r.ok)throw Error();setDates((await r.json() as {dates:string[]}).dates);}catch{setError('Past editions are temporarily unavailable.');}}}
 const stories=edition.stories;
 const updated=editionUpdateTime(edition.generatedAt);
 const {categories:shownCategories,lead,expanded,features,rail,desks}=editionLayout(edition);
 const sections=['Today',...shownCategories];
 const filtered=stories.filter(s=>(section==='Today'||s.category===section||s.topics?.some(t=>t===section))&&(!query||`${s.headline} ${s.summary} ${s.publisher}`.toLowerCase().includes(query.toLowerCase())));
 const browsing=section!=='Today'||!!query;const stale=Date.now()-Date.parse(edition.generatedAt)>12*3600000;
 useEffect(()=>installDiscussionCarousel(),[edition,browsing]);
 return <main className="paper">
  <a className="skip-link" href="#news">Skip to news</a>
  <header className="masthead"><a className="brand" href="/" aria-label="Hacker Times home"><h1>Hacker Times</h1></a><div className="header-actions"><button className="icon-button" onClick={()=>chooseTheme(nextTheme(theme))} aria-label={theme==='dark'?'Switch to light mode':'Switch to dark mode'} aria-pressed={theme==='dark'} title={theme==='dark'?'Light mode':'Dark mode'}><ThemeIcon theme={theme}/></button><button className="icon-button" onClick={()=>setSearchOpen(!searchOpen)} aria-label="Search this edition" aria-expanded={searchOpen} title="Search"><SearchIcon/></button></div></header>
  <nav className="sections" aria-label="News sections">{sections.map(s=><button key={s} className={section===s?'active':''} onClick={()=>{setSection(s);setQuery('')}} aria-current={section===s?'page':undefined}>{s}</button>)}<a href="/developing-news">Developing News</a></nav>
  {searchOpen&&<form className="search-box" role="search" onSubmit={e=>e.preventDefault()}><label className="sr-only" htmlFor="search">Search this edition</label><input id="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search headlines and publishers" autoFocus type="search"/><button type="button" onClick={()=>{setQuery('');setSearchOpen(false)}}>Close</button></form>}
  {archive&&<section className="archive-box" aria-label="Past editions"><div className="panel-heading"><h2>Past editions</h2><button onClick={()=>setArchive(false)}>Close</button></div><div className="archive-links"><button onClick={()=>loadEdition()}>Latest edition</button>{dates.map(d=><button key={d} onClick={()=>loadEdition(d)}>{new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'})}</button>)}{!dates.length&&<p>No saved editions yet.</p>}</div></section>}
  {error&&<p className="notice" role="status">{error}</p>}
  {stale&&<p className="notice">Saved edition · {dateLabel(edition.generatedAt)}. A newer edition has not been published yet.</p>}
  {archived&&<div className="archive-label">{dateLabel(edition.generatedAt)}<button onClick={()=>loadEdition()}>Back to latest</button></div>}
  <div id="news">
  {browsing?<><h2 className="section-heading">{query?'Search results':section}</h2><div className="story-grid filtered-grid">{filtered.map(s=><Article key={s.id} s={s}/>)}</div>{!filtered.length&&<p className="empty">No matching stories in this edition.</p>}</>:lead?<>
   <section className="top-stories" aria-label="Top stories"><div className="lead-column"><Article s={lead} lead/>{features[1]&&<Article s={features[1]} variant="secondary"/>}</div><aside className="side-column" aria-label="More top stories">{features.slice(2,5).map((s,i)=><Article key={s.id} s={s} variant={i===1?'brief':''} showDeck={i!==1}/>)}</aside></section>
   <section className="story-grid" aria-label="More stories">{features.slice(5,8).map((s,i)=><Article key={s.id} s={s} showDeck={i!==1}/>)}</section>
   {!archived&&<div dangerouslySetInnerHTML={{__html:renderDevelopingSection(developing)}}/>}
   {edition.discussionHighlights!==undefined?<div dangerouslySetInnerHTML={{__html:renderDiscussionHighlights(edition)}}/>:rail.length>0&&<section className="more-stories" aria-labelledby="more-heading"><div className="rail-heading"><h2 id="more-heading">{expanded?'The conversation':'More from the front page'}</h2><div className="rail-controls"><button aria-label="Scroll stories left" onClick={()=>scrollRail(-320)}>←</button><button aria-label="Scroll stories right" onClick={()=>scrollRail(320)}>→</button></div></div><div className="story-rail" ref={railRef} tabIndex={0} aria-label="Scrollable story collection" onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();scrollRail(e.key==='ArrowRight'?300:-300);}}}>{rail.map(s=><article className="rail-card" key={s.id} data-story-id={s.id}><Photo s={s}/><h3><a href={s.url} target="_blank" rel="noopener noreferrer">{s.headline}</a></h3>{summaryText(s,true)&&<p className="deck">{summaryText(s,true)}</p>}<StoryMeta s={s}/></article>)}</div></section>}
   {desks.map(d=><section className="topic-desk" key={d.name} aria-labelledby={'desk-'+d.name.toLowerCase()}><div className="desk-heading"><h2 id={'desk-'+d.name.toLowerCase()}><a href={'#desk-'+d.name.toLowerCase()} onClick={e=>{e.preventDefault();setSection(d.name);window.scrollTo({top:0,behavior:'smooth'})}}>{d.name}</a></h2></div><div className="desk-layout"><Article s={d.stories[0]} variant="desk-feature"/><div className="desk-briefs">{d.stories.slice(1).map((s,i)=><Article key={s.id} s={s} variant="desk-brief" showDeck={i===0} showPhoto={false}/>)}</div></div></section>)}
  </>:<p className="empty">The edition is being prepared.</p>}
  </div>
  <footer><div className="footer-line"><a className="footer-brand" href="#" aria-label="Hacker Times">Hacker Times</a><div><button onClick={openArchive}>Past editions</button><button onClick={()=>{setAbout(!about);setArchive(false)}} aria-expanded={about}>About</button><button disabled={loading} onClick={()=>loadEdition()}>{loading?'Loading…':'Refresh'}</button></div></div>
   {about&&<section className="about-panel"><div className="panel-heading"><h2>About Hacker Times</h2><button onClick={()=>setAbout(false)}>Close</button></div><p>An independent, AI-edited front page from Hacker News, regularly updated. Original reporting and publisher images belong to the linked sources. Generated editorial artwork is labeled AI illustration. Not affiliated with The New York Times or Hacker News.</p><p>{edition.ranking} The site reads accessible source pages; only relevant real images are used, without paywall bypasses.</p><p>Source snapshot: {new Date(edition.generatedAt).toISOString().replace('T',' ').slice(0,16)} UTC. {edition.candidateCount} eligible stories across {edition.sourcePages?.length||1} HN {(edition.sourcePages?.length||1)===1?'page':'pages'} considered. Scores and comments reflect that snapshot.</p><p className="font-credit">Masthead set in <a href="https://github.com/google/fonts/tree/main/ofl/manufacturingconsent" target="_blank" rel="noopener noreferrer">Manufacturing Consent</a>, licensed under the <a href="/fonts/OFL-ManufacturingConsent.txt" target="_blank" rel="noopener noreferrer">SIL Open Font License 1.1</a>.</p><div className="about-actions"><a href="https://news.ycombinator.com/" target="_blank" rel="noopener noreferrer">Visit Hacker News ↗</a><button onClick={resetTheme}>Use device theme</button></div></section>}
  <p className="edition-update footer-update" title="Source batch time for this published edition">Last update: {updated.dateTime?<time dateTime={updated.dateTime}>{updated.label}</time>:updated.label}</p>
  </footer>
 </main>;
}
