import {edit} from './editorial.mjs';

const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
function escape(value) {
  return String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,'')
    .replace(/[&<>"']/g,c=>entities[c]);
}

/** RSS readers use the permanent story URL to recognize a story across editions. */
export function rss(origin,edition) {
  const date=new Date(edition.generatedAt);
  const items=edition.stories
    .filter(s=>Number.isSafeInteger(s.id)&&s.id>0&&!['discussion','section-only'].includes(s.placement))
    .slice(0,40)
    .map(s=>{
      const {headline,deck}=edit(s);
      const url=escape(origin+'/story/'+s.id);
      const submitted=s.time?new Date(s.time*1000):date;
      // RSS descriptions contain HTML, which must itself be escaped inside XML.
      const description=escape(escape(deck||s.publisher));
      return `<item><title>${escape(headline||s.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${submitted.toUTCString()}</pubDate><category>${escape(s.category||'News')}</category><description>${description}</description></item>`;
    }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Hacker Times</title><link>${escape(origin+'/')}</link><description>A newspaper drawn from Hacker News.</description><language>en</language><lastBuildDate>${date.toUTCString()}</lastBuildDate>${items}</channel></rss>`;
}

const headers={
  'Cache-Control':'private, no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',
  'Content-Type':'text/html; charset=utf-8',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
function page(title,status=200,body='') {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} | Hacker Times</title><style>body{font:1.15rem/1.5 Georgia,serif;max-width:35em;margin:8vh auto;padding:1rem;color-scheme:light dark}a{color:inherit}button{font:inherit;padding:.5rem 1rem}</style><main><a href="/">Hacker Times</a><hr><h1>${escape(title)}</h1>${body}<p><a href="/feed.xml">Latest stories via RSS</a></p></main></html>`,{status,headers});
}

async function fields(request) {
  if(!/^application\/x-www-form-urlencoded(?:;.*)?$/i.test(request.headers.get('Content-Type')||'')||
      Number(request.headers.get('Content-Length'))>2048||!request.body)return null;
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let bytes=0,str='';
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>2048){await reader.cancel();return null}
    str+=decoder.decode(value,{stream:true});
  }
  return new URLSearchParams(str+decoder.decode());
}

// Honor opt-out links from previously delivered messages without allowing
// preview crawlers to unsubscribe a reader on GET.
export async function mailRoute(request,env) {
  const url=new URL(request.url);
  const path=url.pathname;
  if(path==='/api/mail'||path.startsWith('/api/mail/')||/^\/confirm-subscription\/?$/.test(path))
    return page('Email editions have been retired.',410);
  if(path!=='/unsubscribe')return null;
  if(!['GET','POST'].includes(request.method))return page('Method not allowed.',405);
  const invalid=()=>page('This link has expired or has already been used.',410);
  try {
    let token=url.searchParams.get('token');
    if(request.method==='POST'){
      const form=await fields(request);
      if(!form)return page('Invalid request.',400);
      // Standard one-click mail clients send the token in the URL and no Origin.
      if(form.get('List-Unsubscribe')!=='One-Click'){
        if(request.headers.get('Origin')!==(env.MAIL_ORIGIN||url.origin))return page('Please use the unsubscribe form.',403);
        token=form.get('token');
      }
    }
    if(!/^[a-f0-9]{64}$/.test(token||''))return invalid();
    if(request.method==='GET'){
      const row=await env.DB.prepare("SELECT 1 FROM mail_subscribers WHERE unsub=? AND modes<>''").bind(token).first();
      if(!row)return invalid();
      return page('Unsubscribe from Hacker Times?',200,
        `<form action="/unsubscribe" method="post"><input type="hidden" name="token" value="${token}"><button type="submit">Unsubscribe</button></form>`);
    }
    // Honor the same opt-out as before, including pending requests for this address.
    const [,result]=await env.DB.batch([
      env.DB.prepare('DELETE FROM mail_pending WHERE email IN (SELECT email FROM mail_subscribers WHERE unsub=?)').bind(token),
      env.DB.prepare('DELETE FROM mail_subscribers WHERE unsub=?').bind(token)
    ]);
    return result.meta?.changes?page('You’re unsubscribed.'):invalid();
  }catch{return page('Unsubscribe is temporarily unavailable. Please try again later.',503)}
}
