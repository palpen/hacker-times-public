import {discussionQuery,requestDiscussionCount,parseDiscussionCount,commentCountLabel,commentCountDescription,updateDiscussionLinks,type DiscussionCount} from './comment-counts';
import type {Story} from '../lib/news';
export type DiscussionStory=Pick<Story,'id'|'headline'>&{comments?:number};
// Transport/style injection is for the self-contained preview; never read from request data.
export type CommentsReaderOptions={developingStory?:string;fetcher?:typeof fetch;stylesReady?:boolean};

const PAGE_SIZE=12, CACHE_LIMIT=24, CACHE_TTL=60_000, POLL_INTERVAL=60_000;
type CommentOrder='ranked'|'newest';
type ThreadBranch={section:HTMLElement;load:()=>Promise<void>;started:()=>boolean;stageRefresh:()=>Promise<(()=>void)|null>};
type Token={type:string;text?:string;href?:string;children?:Token[]};
type Comment={id:number;parentId:number;by:string|null;time:number|null;deleted:boolean;dead:boolean;unavailable:boolean;content:Token[];contentTruncated:boolean;replyCount:number;repliesAvailable:boolean};
type Page=Partial<DiscussionCount>&{storyId:number;parentId:number;depth:number;comments:Comment[];page:{offset:number;limit:number;total:number;nextOffset:number|null;truncated:boolean;partial:boolean};fetchedAt:string};
const integer=(value:unknown,min=0):value is number=>Number.isSafeInteger(value)&&Number(value)>=min;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const hnUrl=(id:number)=>'https://news.ycombinator.com/item?id='+id;
export function safeCommentHref(value:unknown){
 if(typeof value!=='string'||value.length>2500||/[\u0000-\u0020\u007f\\]/.test(value))return null;
 try{const url=new URL(value);return (url.protocol==='https:'||url.protocol==='http:')&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
function tokens(input:unknown,budget={nodes:0,chars:0},depth=0):Token[]{
 if(!Array.isArray(input)||depth>16)throw Error('Invalid comment content');
 return input.map(value=>{
  if(!record(value)||++budget.nodes>2400)throw Error('Invalid comment content');
  if(value.type==='text'){
   if(typeof value.text!=='string'||(budget.chars+=value.text.length)>40000)throw Error('Invalid comment content');
   return {type:'text',text:value.text};
  }
  if(value.type==='br')return {type:'br'};
  if(typeof value.type==='string'&&['p','em','strong','code','pre','a'].includes(value.type))return {type:value.type,children:tokens(value.children,budget,depth+1),...(value.type==='a'?{href:safeCommentHref(value.href)||undefined}:{})};
  throw Error('Invalid comment content');
 });
}
export function validateCommentPage(input:unknown,storyId:number,parentId:number,offset:number,order:CommentOrder='ranked'):Page{
 if(!record(input)||input.storyId!==storyId||input.parentId!==parentId||!integer(input.depth)||input.depth>7||!Array.isArray(input.comments)||input.comments.length>PAGE_SIZE||!record(input.page))throw Error('Invalid discussion response');
 const p=input.page;
 if(p.offset!==offset||p.limit!==PAGE_SIZE||!integer(p.total)||p.total>1_000_000||p.total<offset+input.comments.length||typeof p.partial!=='boolean'||typeof p.truncated!=='boolean'||(p.nextOffset!==null&&(!integer(p.nextOffset)||p.nextOffset!==offset+PAGE_SIZE||p.nextOffset>=600||p.nextOffset>=p.total)))throw Error('Invalid discussion pagination');
 const ids=new Set<number>();
 const comments=input.comments.map(value=>{
  if(!record(value)||!integer(value.id,1)||ids.has(value.id)||!integer(value.parentId,1)||(order==='ranked'?value.parentId!==parentId:value.parentId===value.id)||!(value.by===null||typeof value.by==='string'&&value.by.length<=128)||!(value.time===null||integer(value.time)&&value.time<=8_640_000_000_000)||!integer(value.replyCount)||['deleted','dead','unavailable','contentTruncated','repliesAvailable'].some(key=>typeof value[key]!=='boolean'))throw Error('Invalid comment');
  ids.add(value.id);
  return {id:value.id,parentId:value.parentId,by:value.by,time:value.time,deleted:value.deleted,dead:value.dead,unavailable:value.unavailable,content:tokens(value.content),contentTruncated:value.contentTruncated,replyCount:value.replyCount,repliesAvailable:value.repliesAvailable} as Comment;
 });
 return {...(parseDiscussionCount(input,storyId)??{}),storyId,parentId,depth:input.depth,comments,page:{offset,limit:PAGE_SIZE,total:p.total,nextOffset:p.nextOffset as number|null,truncated:p.truncated,partial:p.partial},fetchedAt:typeof input.fetchedAt==='string'?input.fetchedAt:''};
}
export function appendCommentContent(parent:HTMLElement,content:Token[]){
 for(const token of content){
  if(token.type==='text'){parent.appendChild(document.createTextNode(token.text||''));continue;}
  if(!['br','p','em','strong','code','pre','a'].includes(token.type))continue;
  const href=token.type==='a'?safeCommentHref(token.href):null;
  const node=document.createElement(token.type==='a'&&!href?'span':token.type);
  if(href){node.setAttribute('href',href);node.setAttribute('target','_blank');node.setAttribute('rel','noopener noreferrer nofollow');}
  if(token.type!=='br')appendCommentContent(node,token.children||[]);
  parent.appendChild(node);
 }
}
function element<K extends keyof HTMLElementTagNameMap>(tag:K,className='',text=''){
 const node=document.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;
}
function append(parent:HTMLElement,...children:HTMLElement[]){for(const child of children)parent.appendChild(child);}
function sourceLink(id:number,text:string){const link=element('a','comment-source-link',text);link.href=hnUrl(id);link.target='_blank';link.rel='noopener noreferrer';return link;}

let stylesheet:{url:string;promise:Promise<void>}|undefined;
export function loadCommentsStyles(url:string|undefined):Promise<void>{
 if(!url||!/^\/reader-assets\/comments-[a-f0-9]{16}\.css$/.test(url))return Promise.reject(Error('Invalid discussion stylesheet'));
 if(stylesheet?.url===url)return stylesheet.promise;
 const link=document.createElement('link');link.rel='stylesheet';link.href=url;
 const promise=new Promise<void>((resolve,reject)=>{
  const timeout=setTimeout(()=>{link.remove();reject(Error('Discussion stylesheet timed out'));},15000);
  link.addEventListener('load',()=>{clearTimeout(timeout);resolve();},{once:true});
  link.addEventListener('error',()=>{clearTimeout(timeout);link.remove();reject(Error('Discussion stylesheet unavailable'));},{once:true});
  document.head.appendChild(link);
 });
 stylesheet={url,promise};
 void promise.catch(()=>{if(stylesheet?.promise===promise)stylesheet=undefined;});
 return promise;
}

/** Progressive enhancement only: unsupported dialog browsers retain the original HN links. */
export async function createCommentsReader(stories:DiscussionStory[],date?:string,commentsCssAsset?:string,publicationVersion?:string,options:CommentsReaderOptions={}){
 const version=publicationVersion?.startsWith('legacy-')?undefined:publicationVersion;
 if(publicationVersion?.startsWith('legacy-')&&!/^legacy-\d{4}-\d{2}-\d{2}$/.test(publicationVersion)||version!==undefined&&!/^(e-[a-f0-9]{24}|bundled-[a-f0-9]{16})$/.test(version))throw Error('Invalid publication version');
 if(options.developingStory&&(!/^s-[a-f0-9]{20}$/.test(options.developingStory)||date||publicationVersion))throw Error('Invalid developing story');
 if(!options.stylesReady)await loadCommentsStyles(commentsCssAsset);
 const byId=new Map(stories.map(story=>[story.id,story]));
 const context={date,version,developingStory:options.developingStory};
 const fetcher=options.fetcher??fetch;
 const cache=new Map<string,{expires:number;value:Page}>();
 const pending=new Map<string,{controller:AbortController;promise:Promise<Page>}>();
 let dialog:HTMLDialogElement|null=null,heading:HTMLElement,count:HTMLElement,snapshot:HTMLElement,storyTitle:HTMLElement,original:HTMLAnchorElement,body:HTMLElement,close:HTMLButtonElement;
 let generation=0,activeId=0,lastId=0,opener:HTMLElement|null=null,scrollX=0,scrollY=0;
 let refreshButton:HTMLButtonElement,rankedButton:HTMLButtonElement,newestButton:HTMLButtonElement,updateStatus:HTMLElement;
 let order:CommentOrder='ranked',rootBranch:ThreadBranch|undefined,refreshing=false;
 const expandedBranches=new Set<ThreadBranch>();
 let displayedCount:number|null=null,latestCount:DiscussionCount|null=null;
 let pollTimer:ReturnType<typeof setInterval>|undefined,pollRequest:AbortController|undefined,lastCheck=0;
 const historyOwner='comments-'+Date.now()+'-'+Math.random().toString(36).slice(2);
 let awaitingBack=false,queuedOpen:{story:DiscussionStory;trigger:HTMLElement}|null=null;
 const ownHistory=()=>typeof history!=='undefined'&&history.state?.htDiscussion?.owner===historyOwner;
 function recordHistory(storyId:number){
  if(typeof history==='undefined'||typeof history.pushState!=='function')return;
  try{const state={...(record(history.state)?history.state:{}),htDiscussion:{owner:historyOwner,storyId}};if(ownHistory())history.replaceState(state,'');else history.pushState(state,'');}catch{}
 }
 function abort(){for(const request of pending.values())request.controller.abort();pending.clear();}
 function dismiss(updateHistory=true){
  if(updateHistory)queuedOpen=null;
  if(!activeId)return;
  generation++;activeId=0;abort();stopPolling();expandedBranches.clear();document.documentElement.classList.remove('comments-open');
  if(dialog?.open)dialog.close();
  body?.replaceChildren();
  const target=opener?.isConnected&&!opener.closest('[hidden]')?opener:document.getElementById('news');
  if(target){if(target.id==='news')target.setAttribute('tabindex','-1');target.focus({preventScroll:true});}
  window.scrollTo({left:scrollX,top:scrollY,behavior:'instant'});
  if(updateHistory&&ownHistory()){awaitingBack=true;try{history.back();}catch{awaitingBack=false;}}
 }
 function ensureDialog(){
  if(dialog)return true;
  const candidate=element('dialog','comments-dialog');
  if(typeof candidate.showModal!=='function')return false;
  dialog=candidate;dialog.setAttribute('aria-labelledby','comments-heading comments-story-title');
  const shell=element('div','comments-shell'),header=element('header','comments-header');
  const top=element('div','comments-topline');top.appendChild(element('p','comments-kicker','Hacker Times'));
  close=element('button','comments-close','Close');close.type='button';close.setAttribute('aria-label','Close discussion');close.addEventListener('click',()=>dismiss());top.appendChild(close);
  heading=element('h2','comments-heading');heading.id='comments-heading';
  count=element('strong','comments-count');count.title='Comment count at publication';heading.appendChild(count);
  snapshot=element('span','comments-snapshot','Comment count at publication');snapshot.id='comments-snapshot';
  storyTitle=element('p','comments-story-title');storyTitle.id='comments-story-title';dialog.setAttribute('aria-describedby',snapshot.id);
  const summary=element('div','comments-summary');append(summary,heading,snapshot);
  original=sourceLink(1,'Post your comments, open the discussion on Hacker News');original.classList.add('comments-original');
  const toolbar=element('div','comments-toolbar'),sort=element('div','comments-order');
  sort.setAttribute('role','group');sort.setAttribute('aria-label','Comment order');
  rankedButton=element('button','comments-order-button','HN order');rankedButton.type='button';
  newestButton=element('button','comments-order-button','Newest');newestButton.type='button';
  rankedButton.addEventListener('click',()=>switchOrder('ranked'));
  newestButton.addEventListener('click',()=>switchOrder('newest'));
  append(sort,rankedButton,newestButton);
  refreshButton=element('button','comments-refresh','Refresh comments');refreshButton.type='button';
  refreshButton.addEventListener('click',()=>void refreshDiscussion());
  append(toolbar,sort,refreshButton);
  updateStatus=element('span','comments-update');updateStatus.setAttribute('role','status');
  append(header,top,summary,storyTitle,toolbar,updateStatus,original);body=element('div','comments-scroll');append(shell,header,body);dialog.appendChild(shell);
  dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});dialog.addEventListener('close',()=>{if(activeId&&!dialog?.open)dismiss();});
  // A click must both begin and end outside the sheet, so drags cannot dismiss it.
  let outside=false;
  const isOutside=(event:MouseEvent)=>{const box=dialog!.getBoundingClientRect();return event.target===dialog&&(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom);};
  dialog.addEventListener('pointerdown',event=>{outside=isOutside(event);});
  dialog.addEventListener('click',event=>{if(outside&&isOutside(event))dismiss();outside=false;});
  dialog.addEventListener('keydown',event=>{
   if(event.key!=='Tab')return;
   const controls=Array.from(dialog!.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]')).filter(node=>node.tabIndex>=0&&!node.closest('[hidden]')&&!('disabled' in node&&(node as HTMLButtonElement).disabled)&&node.getClientRects().length>0);
   const first=controls[0],last=controls.at(-1);if(!first||!last){event.preventDefault();close.focus();return;}
   const outside=!dialog!.contains(document.activeElement);
   if(event.shiftKey&&(document.activeElement===first||outside)){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&(document.activeElement===last||outside)){event.preventDefault();first.focus();}
  });
  document.body.appendChild(dialog);return true;
 }
 async function request(storyId:number,parentId:number,offset:number,order:CommentOrder,fresh=false):Promise<Page>{
  const query=discussionQuery(storyId,context);
  query.set('offset',String(offset));
  if(parentId!==storyId)query.set('parentId',String(parentId));
  if(order==='newest')query.set('sort','newest');
  const key=query.toString(),saved=cache.get(key);
  if(!fresh&&saved&&saved.expires>Date.now()){cache.delete(key);cache.set(key,saved);return saved.value;}
  cache.delete(key);const inflight=pending.get(key);if(inflight)return inflight.promise;
  if(fresh)query.set('refresh','1');
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(Error('Discussion request timed out'));controller.abort();},25_000);});
  const work=(async()=>{
   const response=await fetcher('/api/comments?'+query,{signal:controller.signal,credentials:'same-origin',headers:{Accept:'application/json'}});
   if(!response.ok)throw Error('Discussion is unavailable');
   const value=validateCommentPage(await response.json(),storyId,parentId,offset,order);
   if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
   cache.set(key,{expires:Date.now()+CACHE_TTL,value});while(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value!);
   return value;
  })();
  const promise=Promise.race([work,deadline]);pending.set(key,{controller,promise});
  try{return await promise;}finally{clearTimeout(timer);if(pending.get(key)?.promise===promise)pending.delete(key);}
 }
 function showCount(value:DiscussionCount){
  if(latestCount&&Date.parse(latestCount.commentCountAt)>Date.parse(value.commentCountAt))return;
  latestCount=value;
  count.textContent=commentCountLabel(value.commentCount);count.title=commentCountDescription(value.commentCountAt);
  snapshot.textContent=count.title;snapshot.hidden=false;dialog!.setAttribute('aria-describedby',snapshot.id);
  updateDiscussionLinks(value);
 }
 function stopPolling(){
  clearInterval(pollTimer);pollTimer=undefined;pollRequest?.abort();pollRequest=undefined;
 }
 async function checkDiscussion(){
  if(!activeId||document.hidden||refreshing||pollRequest||displayedCount===null||Date.now()-lastCheck<POLL_INTERVAL-100)return;
  const storyId=activeId,epoch=generation,controller=new AbortController();
  lastCheck=Date.now();pollRequest=controller;
  try{
   const value=await requestDiscussionCount(storyId,context,fetcher,controller.signal);
   if(!value||controller.signal.aborted||epoch!==generation)return;
   showCount(value);
   if(latestCount===value){
    if(value.commentCount!==displayedCount)updateStatus.textContent='Discussion updated';
    else if(updateStatus.textContent==='Discussion updated')updateStatus.textContent='';
   }
  }catch{/* Keep the visible discussion available if the count check fails. */}
  finally{if(pollRequest===controller)pollRequest=undefined;}
 }
 document.addEventListener?.('visibilitychange',()=>{
  if(document.hidden){pollRequest?.abort();pollRequest=undefined;}
  else void checkDiscussion();
 });
 function switchOrder(next:CommentOrder){
  if(!activeId||order===next||refreshing)return;
  generation++;abort();stopPolling();order=next;
  startThread();
 }
 function startThread(){
  refreshing=false;displayedCount=null;lastCheck=Date.now();
  expandedBranches.clear();updateStatus.textContent='';
  refreshButton.removeAttribute('aria-disabled');
  rankedButton.setAttribute('aria-pressed',String(order==='ranked'));
  newestButton.setAttribute('aria-pressed',String(order==='newest'));
  rootBranch=threadPage(activeId,activeId,true,generation,order);
  body.replaceChildren(rootBranch.section);body.scrollTop=0;
  void rootBranch.load();
  pollTimer=setInterval(()=>void checkDiscussion(),POLL_INTERVAL);
 }
 async function refreshDiscussion(){
  if(!activeId||!rootBranch||refreshing||pending.size)return;
  const epoch=generation,root=rootBranch;
  refreshing=true;refreshButton.setAttribute('aria-disabled','true');
  pollRequest?.abort();pollRequest=undefined;
  updateStatus.textContent='Refreshing comments…';
  try{
   const apply: (()=>void)[]=[],failed:ThreadBranch[]=[];
   for(const branch of [root,...expandedBranches]){
    if(epoch!==generation)return;
    if(!branch.section.isConnected||branch.section.closest('[hidden]'))continue;
    try{
     const update=await branch.stageRefresh();if(update)apply.push(update);
    }catch(error){
     if(branch===root)throw error;
     failed.push(branch);
    }
   }
   if(epoch!==generation)return;
   const scroll=body.scrollTop,focused=document.activeElement;
   const bounds=body.getBoundingClientRect();
   const anchors=scroll>0?Array.from(body.querySelectorAll<HTMLElement>('.comment-node')).flatMap(node=>{
    if(node.closest('[hidden]'))return [];
    const header=node.firstElementChild?.firstElementChild;
    const end=node.firstElementChild?.children[1]?.firstElementChild;
    const rect=header?.getBoundingClientRect();
    if(!rect||Math.max(rect.bottom,end?.getBoundingClientRect().bottom??0)<=bounds.top||rect.top>=bounds.bottom)return [];
    return [{node,top:rect.top}];
   }):[];
   for(const update of apply)update();
   for(const branch of expandedBranches)if(!branch.section.isConnected)expandedBranches.delete(branch);
   if(focused instanceof HTMLElement&&focused.isConnected&&dialog!.contains(focused)&&document.activeElement!==focused)focused.focus({preventScroll:true});
   const anchor=anchors.find(({node})=>node.isConnected&&!node.closest('[hidden]'));
   const currentTop=anchor?.node.firstElementChild?.firstElementChild?.getBoundingClientRect().top;
   body.scrollTop=anchor&&currentTop!==undefined?scroll+currentTop-anchor.top:scroll;
   if(failed.some(branch=>branch.section.isConnected))updateStatus.textContent='Comments refreshed. Some replies couldn’t be updated.';
   else updateStatus.textContent=latestCount&&latestCount.commentCount!==displayedCount?'Discussion updated':'Comments refreshed';
  }catch{
   if(epoch===generation)updateStatus.textContent='Couldn’t refresh comments. Try again.';
  }finally{
   if(epoch===generation){refreshing=false;refreshButton.removeAttribute('aria-disabled');}
  }
 }
 function threadPage(storyId:number,parentId:number,root:boolean,epoch:number,sort:CommentOrder='ranked'):ThreadBranch{
  const section=element('section','comment-page'),status=element('p','comments-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
  const list=element('ol','comment-list'),note=element('p','comments-note'),more=element('button','comments-load','Load more');more.type='button';more.hidden=true;
  note.hidden=true;append(section,status,list,note,more);
  let nextOffset:number|null=0,busy=false,partial=false,started=false,loadedPages=0;
  let rows=new Map<number,ReturnType<typeof renderComment>>();
  function row(comment:Comment){
   const existing=rows.get(comment.id);
   if(existing){existing.update(comment);return existing;}
   return renderComment(comment,storyId,epoch,sort);
  }
  function updatePage(page:Page,firstPage=page){
   const currentCount=parseDiscussionCount(page,storyId);
   if(currentCount)showCount(currentCount);
   if(root&&firstPage.page.offset===0)displayedCount=parseDiscussionCount(firstPage,storyId)?.commentCount??byId.get(storyId)?.comments??(firstPage.page.total===0?0:null);
   nextOffset=page.page.nextOffset;
   const shown=rows.size,label=root?(sort==='newest'?'comments and replies':'top-level comments'):'replies';
   const total=page.page.total.toLocaleString('en-US');
   status.textContent=shown?`${shown.toLocaleString('en-US')} loaded · ${total} ${label}`:root?(sort==='newest'&&page.commentCount?'No visible comments in Newest on this page.':'No comments yet. Check the original discussion for the latest.'):'No replies are available.';
   note.textContent=[partial?'Some comments are unavailable. The original discussion may have more.':'',page.page.truncated?'This view is limited to the first 600 comments in this thread. Continue on Hacker News for the rest.':''].filter(Boolean).join(' ');note.hidden=!note.textContent;
   more.textContent=root?'Load more comments':'Load more replies';more.hidden=nextOffset===null;
  }
  async function load(){
   if(busy||refreshing||nextOffset===null||epoch!==generation)return;
   started=true;busy=true;more.disabled=true;section.setAttribute('aria-busy','true');
   const offset=nextOffset;status.textContent=offset?'Loading more comments…':root?'Loading discussion…':'Loading replies…';
   try{
    // Opening or reopening a discussion should revalidate its first page,
    // even when this reader already has that page cached.
    const page=await request(storyId,parentId,offset,sort,root&&offset===0);if(epoch!==generation)return;
    let first:HTMLElement|null=null;
    for(const comment of page.comments){
     if(rows.has(comment.id))continue;
     const item=row(comment);rows.set(comment.id,item);list.appendChild(item.node);first??=item.node;
    }
    loadedPages++;partial||=page.page.partial;updatePage(page);
    if(offset&&document.activeElement===more&&first){first.tabIndex=-1;first.focus({preventScroll:true});}
   }catch(error){
    if(epoch!==generation||(error instanceof DOMException&&error.name==='AbortError'))return;
    status.textContent='Comments could not be loaded. Try again, or read the discussion on Hacker News.';more.textContent='Try again';more.hidden=false;
   }finally{busy=false;if(epoch===generation){more.disabled=false;section.setAttribute('aria-busy','false');}}
  }
  async function stageRefresh(){
   const pages:Page[]=[];
   let offset:number|null=0;
   while(offset!==null&&pages.length<Math.max(1,loadedPages)&&epoch===generation){
    const page:Page=await request(storyId,parentId,offset,sort,true);
    pages.push(page);offset=page.page.nextOffset;
   }
   if(epoch!==generation)return null;
   return ()=>{
    if(!section.isConnected)return;
    const last=pages[pages.length-1];
    const updated=new Map<number,ReturnType<typeof renderComment>>();
    for(const {comments} of pages)for(const comment of comments){
     if(!updated.has(comment.id))updated.set(comment.id,row(comment));
    }
    // Keep previously loaded rows that fell beyond the refreshed ranked pages.
    // They can include the reader's current comment or an expanded reply.
    if(last.page.nextOffset!==null||pages.some(page=>page.page.partial)){
     for(const [id,existing] of rows)if(!updated.has(id))updated.set(id,existing);
    }
    for(const [id,existing] of rows)if(!updated.has(id))existing.node.remove();
    let index=0;
    for(const {node} of updated.values()){
     const current=list.children[index++]??null;if(current!==node)list.insertBefore(node,current);
    }
    rows=updated;loadedPages=pages.length;started=true;partial=pages.some(page=>page.page.partial);
    updatePage(last,pages[0]);
   };
  }
  more.addEventListener('click',()=>void load());
  return {section,load,started:()=>started,stageRefresh};
 }
 function renderComment(initial:Comment,storyId:number,epoch:number,sort:CommentOrder){
  const item=element('li','comment-node'),article=element('article','comment'),metadata=element('header','comment-meta');
  const author=element('span','comment-author'),permalink=sourceLink(initial.id,'View comment');
  append(metadata,author,permalink);
  if(sort==='newest'&&initial.parentId!==storyId)metadata.appendChild(sourceLink(initial.parentId,'Parent comment'));
  const collapse=element('button','comment-collapse','Collapse thread');collapse.type='button';collapse.setAttribute('aria-expanded','true');
  const content=element('div','comment-content');content.id=`comment-${epoch}-${initial.id}`;collapse.setAttribute('aria-controls',content.id);
  collapse.addEventListener('click',()=>{content.hidden=!content.hidden;collapse.setAttribute('aria-expanded',String(!content.hidden));collapse.textContent=content.hidden?'Expand thread':'Collapse thread';});
  metadata.appendChild(collapse);append(article,metadata,content);
  const text=element('div','comment-text'),details=element('div','comment-details');
  append(content,text,details);item.appendChild(article);
  let replies:ThreadBranch|undefined,toggle:HTMLButtonElement|undefined,previous:Comment|undefined;
  function update(comment:Comment){
   if(!previous||comment.by!==previous.by){
    author.textContent=comment.by||'Unknown author';article.setAttribute('aria-label',comment.by?`Comment by ${comment.by}`:'Comment');
   }
   if(!previous||comment.time!==previous.time){
    permalink.textContent='View comment';
    if(comment.time!==null){
     const date=new Date(comment.time*1000);
     const time=element('time','',date.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}));
     time.dateTime=date.toISOString();permalink.replaceChildren(time);
    }
   }
   if(!previous||comment.deleted!==previous.deleted||comment.dead!==previous.dead||comment.unavailable!==previous.unavailable||
      comment.contentTruncated!==previous.contentTruncated||JSON.stringify(comment.content)!==JSON.stringify(previous.content)){
    text.replaceChildren();
    if(comment.unavailable||comment.deleted||comment.dead)text.appendChild(element('p','comment-unavailable',comment.unavailable?'This comment is unavailable.':comment.deleted?'This comment was deleted.':'This comment is no longer visible on Hacker News.'));
    else if(comment.content.length)appendCommentContent(text,comment.content);else text.appendChild(element('p','comment-unavailable','This comment has no text.'));
    if(comment.contentTruncated)text.appendChild(sourceLink(comment.id,'Comment shortened. Read the full comment ↗'));
   }
   previous=comment;
   if(sort==='newest')return;
   const replyCount=`${comment.replyCount.toLocaleString('en-US')} ${comment.replyCount===1?'reply':'replies'}`;
   if(!comment.repliesAvailable){
    if(replies)expandedBranches.delete(replies);
    replies=undefined;toggle=undefined;details.replaceChildren();
    if(comment.replyCount)details.appendChild(sourceLink(comment.id,`Continue ${replyCount} on Hacker News ↗`));
    return;
   }
   if(!replies){
    const branch=threadPage(storyId,comment.id,false,epoch);
    replies=branch;branch.section.hidden=true;branch.section.id=`replies-${epoch}-${comment.id}`;
    toggle=element('button','comment-replies-toggle');toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls',branch.section.id);
    toggle.addEventListener('click',()=>{
     if(refreshing)return;
     const visible=branch.section.hidden;branch.section.hidden=!visible;
     toggle!.setAttribute('aria-expanded',String(visible));
     toggle!.textContent=visible?'Hide replies':'Show '+toggle!.dataset.replyCount;
     if(visible){expandedBranches.add(branch);if(!branch.started())void branch.load();}
     else expandedBranches.delete(branch);
    });
    append(details,toggle,branch.section);
   }
   toggle!.dataset.replyCount=replyCount;
   toggle!.textContent=replies.section.hidden?'Show '+replyCount:'Hide replies';
  }
  update(initial);
  return {node:item,update};
 }
 function open(story:DiscussionStory,trigger:HTMLElement){
  if(awaitingBack){queuedOpen={story,trigger};return;}
  if(activeId===story.id&&dialog?.open){close.focus();return;}
  const alreadyOpen=!!dialog?.open;
  generation++;abort();stopPolling();activeId=story.id;lastId=story.id;opener=trigger;recordHistory(story.id);
  order='ranked';latestCount=null;
  if(!alreadyOpen){scrollX=window.scrollX;scrollY=window.scrollY;}
  // Story.comments is the saved edition's HN descendants total, not a live thread-page total.
  const hasCount=typeof story.comments==='number';
  count.textContent=hasCount?`${story.comments!.toLocaleString('en-US')} ${story.comments===1?'comment':'comments'}`:'Comments';
  count.title=hasCount?'Comment count at publication':'';snapshot.textContent=count.title;snapshot.hidden=!hasCount;
  dialog!.setAttribute('aria-describedby',hasCount?snapshot.id:'');
  storyTitle.textContent=story.headline;original.href=hnUrl(story.id);
  document.documentElement.classList.add('comments-open');
  if(!alreadyOpen)dialog!.showModal();close.focus({preventScroll:true});startThread();
 }
 window.addEventListener?.('popstate',()=>{
  awaitingBack=false;
  if(ownHistory()){
   const story=byId.get(history.state.htDiscussion.storyId);if(!story)return;
   const trigger=story.id===lastId&&opener?.isConnected?opener:document.querySelector<HTMLElement>(`[data-story-id="${story.id}"] .discussion-link`)||document.getElementById('news');
   if(trigger)open(story,trigger);
  }else{const next=queuedOpen;queuedOpen=null;dismiss(false);if(next)open(next.story,next.trigger);}
 });
 return {open:(storyId:number,trigger:HTMLElement)=>{const story=byId.get(storyId);if(!story||!ensureDialog())return false;open(story,trigger);return true;},close:dismiss,cacheSize:()=>cache.size,pendingCount:()=>pending.size};
}
