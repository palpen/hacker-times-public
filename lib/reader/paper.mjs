export const paper = String.raw`
@font-face{font-family:Mast;src:url(/masthead.woff2) format('woff2');font-display:swap}
:root{--paper:#fffefa;--ink:#1e1d1a;--gray:#56554f;--light:#68665e;--line:#cecdc5;--accent:#b23d23;--tint:#f4f1e9;--serif:Georgia,'Times New Roman',serif;--sans:Arial,Helvetica,sans-serif;color-scheme:light}
html[data-theme=dark]{--paper:#191917;--ink:#f2efe8;--gray:#d0cdc6;--light:#bdbbb1;--line:#4e4c45;--accent:#ff8d70;--tint:#242420;color-scheme:dark}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{background:var(--paper);color:var(--ink);scroll-padding-top:16px}
body,h1,h2,h3,p,figure,blockquote,dl,dd{margin:0}
body{font:1.125rem/1.45 var(--serif);-webkit-font-smoothing:antialiased}
a,button,input,select,textarea{font:inherit;color:inherit}
a{text-decoration:none}button{border:0;background:none;cursor:pointer;padding:0}
a:hover,button:hover{color:var(--accent)}
a:focus-visible,button:focus-visible,summary:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
svg{flex-shrink:0;vertical-align:middle}
img{display:block;width:100%;height:auto}
.skip{position:absolute;top:-200px;background:var(--paper);padding:10px;z-index:20}
.skip:focus{top:0}
.shell{width:min(92%,1240px);margin:auto}
.mast{position:relative}
.utility,.utility>div,.time,.date,.meta,.actions,.by,small,button,.solid,.small-link,.navigation,.subnav,footer nav,.find,.calendar,.kicker,.dates,figcaption,.notice,form,.evidence{font: .91rem/1.4 var(--sans)}
.utility,.nameplate,.navigation,.utility>div,.actions,.meta,.subnav,.stored,.headline-tools,footer,footer nav{display:flex;align-items:center}
.utility,.nameplate,footer,.stored{justify-content:space-between}
.utility{border-bottom:1px solid var(--line);min-height:46px;padding:3px 0}
.utility>div{gap:5px}
.utility .date{font-size:.825rem;font-weight:500}
.tool{width:36px;height:36px;display:inline-grid;place-items:center}
.utility>div:first-child{margin-left:-7px}.utility>div:last-child{margin-right:-7px}
#theme svg+svg,[data-theme=dark] #theme svg:first-child{display:none}
[data-theme=dark] #theme svg+svg{display:block}
.nameplate{padding:12px 0 17px;position:relative;justify-content:center}
.brand{font:normal clamp(3.6rem,7.4vw,6.25rem)/1.03 Mast,Georgia,serif;white-space:nowrap;letter-spacing:-.025em}
.brand:hover{color:var(--ink)}
.time{position:absolute;bottom:21px;right:0;font-size:.8125rem;color:var(--gray)}
.navigation,.subnav{justify-content:center;gap:clamp(.8rem,2.15vw,2rem);border-top:2px solid var(--ink);border-bottom:1px solid var(--ink);white-space:nowrap;overflow-x:auto;scrollbar-width:none}
.navigation::-webkit-scrollbar,.subnav::-webkit-scrollbar{display:none}
.navigation a,.subnav a{padding:12px 0 10px;border-bottom:3px solid transparent;font-weight:500;font-size:.9rem}
.navigation a[aria-current],.subnav a[aria-current]{font-weight:bold;border-color:var(--accent)}
.actions a,.actions button,.small-link{display:inline-flex;align-items:center;gap:7px;min-height:32px;font-size:inherit}
#menu-panel,#quick-search{padding:20px 0;border-top:1px solid var(--ink)}
#menu-panel nav{display:grid;grid-template-columns:repeat(4,1fr);font:600 1rem/1.3 var(--sans);gap:2px 20px}
#menu-panel a{padding:10px 0;border-bottom:1px solid var(--line)}
#quick-search,.find{display:flex;gap:12px;align-items:center}
#quick-search input,.find input[type=search]{flex:1;min-width:100px}
h1,h2,h3{font-family:var(--serif);font-weight:700;text-wrap:pretty;overflow-wrap:anywhere;color:var(--ink)}
h1{font-size:clamp(2.5rem,4.25vw,3.8rem);letter-spacing:-.042em;line-height:1.025}
h2,h3{font-size:clamp(1.48rem,2.2vw,2rem);line-height:1.1;letter-spacing:-.029em}
h3{font-size:1.5rem}
.opening{display:grid;grid-template-columns:minmax(0,1.95fr) minmax(0,1fr);margin-top:27px}
.opening>section{padding-right:clamp(20px,2.65vw,40px)}
.opening>aside{padding-left:clamp(20px,2.65vw,40px);border-left:1px solid var(--line)}
.story,.pick{min-width:0;overflow-wrap:anywhere}
.kicker{font-weight:700;letter-spacing:.105em;font-size:.75rem;text-transform:uppercase;color:var(--accent);margin-bottom:9px}
.lead .kicker{display:flex;align-items:center;gap:10px}
.lead .kicker:before{content:'';width:25px;height:2px;background:currentColor}
.deck{color:var(--gray);margin-top:10px;font-size:1.07rem;line-height:1.42}
.lead .deck{font-size:clamp(1.18rem,1.6vw,1.36rem);line-height:1.38;margin-top:14px}
.meta{margin:10px 0 0;color:var(--light);font-size:.82rem;line-height:1.4;gap:4px 12px;flex-wrap:wrap}
.meta .publisher{color:var(--ink);font-weight:600;max-width:65%;overflow-wrap:anywhere}
.meta a:hover{color:var(--accent)}
.comment-link{display:inline-flex;align-items:center;gap:5px;color:var(--ink);font-variant-numeric:tabular-nums;min-height:30px}
.bookmark{display:inline-grid;place-items:center;min-width:32px;min-height:32px;margin-left:auto;margin-right:-6px;color:var(--ink)}
.bookmark[aria-pressed=true] svg{fill:var(--accent);stroke:var(--accent)}
.bookmark:hover svg{stroke:var(--accent)}
#bookmark-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.opened .headline{color:var(--light)}
.unread .headline:before{content:'';display:inline-block;vertical-align:middle;margin:0 8px 4px 1px;width:7px;height:7px;border-radius:50%;background:var(--accent)}
figure{margin-top:16px}
figcaption{font-size:.75rem;color:var(--light);text-align:right;margin-top:5px}
.engraving img{aspect-ratio:2.5;object-fit:cover}
.photo img{object-fit:contain;max-height:390px;background:var(--tint)}
.secondary+.secondary,.desks .story+.story,.row+.row,.stored+.stored{border-top:1px solid var(--line);padding-top:20px;margin-top:16px}
.secondary h2{font-size:clamp(1.45rem,2.1vw,1.9rem)}
.secondary .deck{font-size:1.04rem}
.columns,.desks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}
.columns.four{grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--ink);margin-top:24px;padding-top:24px}
.columns>*:not(:first-child){padding-left:22px;border-left:1px solid var(--line)}
.columns>*:not(:last-child){padding-right:22px}
.brief h2,.pick h3{font-size:1.45rem}.brief .deck{font-size:1.025rem}
.section-heading{font-size:1.86rem;padding-top:12px;border-top:3px double var(--ink);margin:34px 0 20px;letter-spacing:-.027em}
.desks{gap:0 32px}
.slim h2{font-size:1.24rem}
.talk{margin-top:30px}
.talk-head{border-top:3px double var(--ink);padding-top:13px;margin-bottom:16px}
.talk-head h2{font-size:1.86rem}
.thread-size,.pick cite{font:normal .91rem/1.5 var(--sans)}
.picks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));row-gap:32px}
.picks:has(>:only-child){grid-template-columns:minmax(0,780px)}
.picks:has(>:last-child:nth-child(2)){grid-template-columns:repeat(2,minmax(0,1fr))}
.pick{display:flex;flex-direction:column}
.pick:not(:nth-child(3n+1)){padding-left:22px;border-left:1px solid var(--line)}
.pick:not(:nth-child(3n)):not(:last-child){padding-right:22px}
.pick blockquote{margin:14px 0 18px;padding-left:15px;border-left:2px solid var(--accent)}
.pick blockquote p{font-size:1.18rem;line-height:1.36;text-wrap:pretty}
.pick cite{display:block;margin-top:8px;color:var(--gray)}
.pick cite:before{content:'— '}
.pick cite a{font-weight:600}
.thread-size{display:inline-flex;align-items:center;align-self:flex-start;gap:6px;min-height:32px;margin-top:auto;color:var(--accent);font-size:.875rem;font-variant-numeric:tabular-nums}
.thread-size:hover strong,.thread-size:focus-visible strong,.talk-head h2 a:hover{text-decoration:underline;text-underline-offset:4px}
.children{padding-left:15px;border-left:2px solid var(--line);margin-left:10px}
.small-link,.actions a:not(.solid),.reading>p a,.evidence a,.dates a,.empty a{font-weight:500;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.actions{gap:18px;flex-wrap:wrap;margin-top:14px;font-size:.885rem}
.actions button{font-weight:600}
.actions button[aria-pressed=true]{color:var(--accent)}
.solid,.actions .solid{background:var(--ink);color:var(--paper);padding:10px 16px;border-radius:3px;font:600 .9rem/1.35 var(--sans);display:inline-block;min-height:38px}
.solid:hover,.actions .solid:hover{background:var(--accent);color:var(--paper)}
footer{border-top:1px solid var(--ink);margin-top:2rem;padding:1.25rem 0;gap:.5rem 1rem;flex-wrap:wrap}
footer .brand{font-size:2.125rem}
footer nav{gap:0 clamp(1rem,2.2vw,2rem);flex-wrap:wrap;font-size:.875rem;color:var(--gray)}
footer nav a{display:inline-flex;align-items:center;min-height:2.5rem}
.heading{margin:32px 0 24px}
.heading p{margin-top:10px;color:var(--gray)}
.listing{max-width:900px;margin-top:20px}
.row h2{font-size:1.65rem}
.row .deck,.context{font-size:1.17rem}
.reading{max-width:790px;margin:38px auto}
.reading>p,.reading>h2{margin-top:1.2em}
.reading .standfirst{font-size:1.35rem;line-height:1.45;margin-top:18px;color:var(--gray)}
.reading .picks{display:block}
.reading .talk-head h2{font-size:1.65rem}.reading .pick blockquote{margin-top:0}
.reading .meta{margin:16px 0 0}
.reading .actions{padding:12px 0;border-block:1px solid var(--line);margin:16px 0}
.reading .evidence{margin-top:26px;border-block:1px solid var(--line);padding:16px 0}
summary{cursor:pointer;font-weight:600}
dl{display:grid;grid-template-columns:130px 1fr;gap:16px;margin:20px 0;overflow-wrap:anywhere}
dt{color:var(--gray)}
input,textarea,select{padding:10px 12px;font:1rem/1.35 var(--sans);border:1px solid var(--line);border-radius:3px;background:var(--paper);min-width:0;max-width:100%}
input[type=checkbox]{accent-color:var(--accent)}
textarea{display:block;width:100%;min-height:96px;margin:10px 0}
#correction{padding:18px 0;border-top:1px solid var(--line)}
output{display:block;margin-top:5px}
.thread-root{border-left:3px solid var(--accent);background:var(--tint);padding:16px 20px;margin:18px 0;overflow-wrap:anywhere}
.thread-root .by{font-weight:600;color:var(--accent)}
.thread-root p{white-space:pre-wrap;margin:8px 0 0}
.focused-thread .comment details:not([open])>summary{color:var(--accent)}
.focused-thread .actions button{margin-left:auto}
.comment{border-top:1px solid var(--line);margin-top:12px;padding-top:16px;overflow-wrap:anywhere}
.comment p{white-space:pre-wrap;margin:6px 0 10px}
.comment summary,.more,.comment .by{font:600 .875rem/1.5 var(--sans)}
.more{border:1px solid var(--line);margin-top:14px;padding:8px}
.subnav{border-top:0;border-color:var(--line);margin-top:10px}
.find{flex-wrap:wrap;padding:16px;background:var(--tint)}
.find label{display:flex;align-items:center;gap:6px}
.find input[type=search]{min-width:min(240px,100%)}
.dates,.notice,.empty{color:var(--gray);margin:10px 0}
.dates{font-size:.86rem}
.notice{background:var(--tint);padding:18px}
.calendar{display:grid;grid-template-columns:repeat(auto-fit,minmax(146px,1fr));gap:10px 22px}
.calendar a{border-bottom:1px solid var(--line);padding:10px 0}
.stored{gap:16px}
.stored a{font:bold 1.38rem/1.2 var(--serif)}
.stored small{display:block;color:var(--gray);margin-top:7px}
#toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--paper);font:1rem/1.35 var(--sans);max-width:92%;padding:12px 18px;z-index:50;box-shadow:0 3px 18px #0002}
@media(max-width:1080px){
.navigation{justify-content:flex-start;gap:20px}
.columns.four{grid-template-columns:1fr 1fr;row-gap:24px}
.columns.four>:nth-child(odd){border-left:none;padding-left:0}
.columns.four>:nth-child(even){padding-right:0}
.desks{grid-template-columns:1fr 1fr}
.opening{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr)}
.secondary .deck{display:none}.meta{gap:4px 9px}
}
@media(max-width:52rem){
footer{padding:1rem 0;gap:.25rem .5rem}
}
@media(max-width:760px){
.shell{width:calc(100% - 36px)}
.nameplate{flex-direction:column;gap:5px;padding:10px 0}.nameplate .brand{font-size:clamp(2.75rem,10vw,4rem)}
.time{position:static;font-size:.75rem;letter-spacing:0}
.navigation{margin-right:-18px;padding-right:18px}
.navigation a{font-size:.86rem;padding:10px 0 8px}
.utility>div{gap:0}
.utility .date{font-size:.78rem}
.opening,.columns.four,.desks,.picks{display:block}
.opening>section,.opening>aside{padding:0;border:0}
.opening{margin-top:18px}
.opening>aside{margin-top:18px;padding-top:20px;border-top:1px solid var(--ink)}
.secondary .deck{display:block}
.columns>*,.columns>*:not(:last-child),.columns>*:not(:first-child),.picks>.pick:nth-child(n){border:0;padding:0}
.columns>*+*,.picks>.pick:nth-child(n)+.pick,.columns.four>*:nth-child(n+2){margin-top:16px;padding-top:18px;border-top:1px solid var(--line)}
h1{font-size:clamp(2rem,7vw,2.6rem)}
.lead .deck,.reading .standfirst,.row .deck{font-size:1.125rem}
.deck{font-size:1.05rem}
.meta{font-size:.8rem;margin-top:6px}
.heading,.reading{margin:24px auto}
#menu-panel nav{grid-template-columns:1fr 1fr}
#quick-search{flex-wrap:wrap}#quick-search label{width:100%}
.find label{width:100%;justify-content:space-between}
dl{grid-template-columns:1fr;gap:6px}dd{margin-bottom:8px}
.children{margin-left:0;padding-left:8px}
}
@media(max-width:570px){
footer{margin-top:1.5rem;justify-content:center}
footer .brand{font-size:clamp(1.5rem,7.6vw,2rem)}
footer nav{flex-basis:100%;justify-content:space-between;column-gap:.625rem}
.nameplate{padding:7px 0 9px}
.nameplate .brand{font-size:clamp(2.4rem,13vw,3.7rem)}
.engraving img{aspect-ratio:2;object-position:40% center}
.utility .date{font-size:.765rem;text-align:center}
.tool{width:32px}
.subnav{justify-content:flex-start}
}
@media(pointer:coarse){.thread-size,footer nav a{min-height:44px}.utility .tool,.bookmark{min-height:44px;min-width:40px}.actions button,.comment-link{min-height:44px}}
@media print{
:root{--paper:white!important;--ink:black!important;--gray:#333!important;--light:#444!important}
.utility,.navigation,.actions,button,.bookmark,.subnav,footer nav,#toast,.comment-link,#comments,.evidence{display:none!important}
.shell{width:100%}
article:not(.reading),.section-heading,figure{break-inside:avoid}
h1{font-size:28pt}h2,h3,.row h2{font-size:16pt}.deck,.row .deck{font-size:11pt}.meta{font-size:9pt}
.brand{font-size:48pt}.heading{margin:12px 0}.section-heading{margin:16px 0}
}
`;
