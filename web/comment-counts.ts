const COUNT_EVENT='discussion-count-updated';
export type DiscussionContext={date?:string;version?:string;developingStory?:string};
export function discussionQuery(storyId:number,context:DiscussionContext){
 const query=new URLSearchParams({storyId:String(storyId)});
 if(context.date)query.set('date',context.date);
 if(context.version&&!context.version.startsWith('legacy-'))query.set('version',context.version);
 if(context.developingStory)query.set('developingStory',context.developingStory);
 return query;
}
export type DiscussionCount={storyId:number;commentCount:number;commentCountAt:string};
export function parseDiscussionCount(input:unknown,storyId:number):DiscussionCount|null {
 if(!input||typeof input!=='object')return null;
 const value=input as Partial<DiscussionCount>;
 return value.storyId===storyId&&Number.isSafeInteger(value.commentCount)&&value.commentCount!>=0&&typeof value.commentCountAt==='string'&&Number.isFinite(Date.parse(value.commentCountAt))?{storyId,commentCount:value.commentCount!,commentCountAt:value.commentCountAt}:null;
}
export const commentCountLabel=(count:number)=>`${count.toLocaleString('en-US')} ${count===1?'comment':'comments'}`;
export const commentCountDescription=(at:string)=>'Comment count from Hacker News as of '+new Date(at).toLocaleString('en-US');
function updateDiscussionLink(anchor:HTMLAnchorElement,value:DiscussionCount){
 if(anchor.href!=='https://news.ycombinator.com/item?id='+value.storyId||Date.parse(anchor.dataset.commentCountAt||'')>Date.parse(value.commentCountAt))return;
 anchor.dataset.commentCountAt=value.commentCountAt;
 anchor.textContent=commentCountLabel(value.commentCount);anchor.title=commentCountDescription(value.commentCountAt);
}
export function updateDiscussionLinks(value:DiscussionCount){
 for(const anchor of document.querySelectorAll<HTMLAnchorElement>('a.discussion-link')){
  if(storyIdForLink(anchor)===value.storyId)updateDiscussionLink(anchor,value);
 }
 document.dispatchEvent?.(new CustomEvent(COUNT_EVENT,{detail:value}));
}
export async function requestDiscussionCount(storyId:number,context:DiscussionContext,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const query=discussionQuery(storyId,context);
 query.set('countOnly','1');
 const timeout=AbortSignal.timeout(10_000);
 const response=await fetcher('/api/comments?'+query,{credentials:'same-origin',headers:{Accept:'application/json'},
  signal:signal?AbortSignal.any([signal,timeout]):timeout});
 return response.ok?parseDiscussionCount(await response.json(),storyId):null;
}

// Timeline readers have a short, fixed list of discussion links.
export async function refreshDiscussionCounts(stories:{id:number}[],developingStory?:string,fetcher:typeof fetch=fetch){
 const visible=new Set(Array.from(document.querySelectorAll<HTMLAnchorElement>('a.discussion-link')).map(storyIdForLink));
 const ids=[...new Set(stories.map(s=>s.id))].filter(id=>visible.has(id));let cursor=0;
 await Promise.all(Array.from({length:Math.min(2,ids.length)},async()=>{
  while(cursor<ids.length){
   try{const value=await requestDiscussionCount(ids[cursor++],{developingStory},fetcher);if(value)updateDiscussionLinks(value);}
   catch{/* Keep the edition count and the original discussion link usable. */}
  }
 }));
}
function storyIdForLink(anchor:HTMLAnchorElement){return Number(anchor.closest<HTMLElement>('[data-story-id]')?.dataset.storyId);}

// Register again when a section or search replaces its story cards. A shared
// queue prevents overlapping section changes from starting duplicate requests.
export function watchDiscussionCounts(stories:{id:number}[],context:DiscussionContext){
 if(typeof IntersectionObserver==='undefined')return ()=>{};
 const eligible=new Set(stories.map(({id})=>id));
 const observed=new Set<HTMLAnchorElement>();
 const counts=new Map<number,DiscussionCount>();
 const queued=new Set<number>(),pending=new Set<number>();
 document.addEventListener?.(COUNT_EVENT,event=>{
  const count=(event as CustomEvent<DiscussionCount>).detail;
  if(!count||!eligible.has(count.storyId))return;
  const before=counts.get(count.storyId);
  if(!before||Date.parse(count.commentCountAt)>=Date.parse(before.commentCountAt))counts.set(count.storyId,count);
 });
 async function fetchCount(id:number){
  pending.add(id);
  try{
   const count=await requestDiscussionCount(id,context);
   if(count)updateDiscussionLinks(count);
  }catch{/* Keep the published count when Hacker News is unavailable. */}
  finally{pending.delete(id);drain();}
 }
 function drain(){
  for(const id of queued){
   if(pending.size===2)return;
   queued.delete(id);
   void fetchCount(id);
  }
 }
 const observer=new IntersectionObserver(entries=>{
  if(document.hidden)return;
  for(const entry of entries){
   if(!entry.isIntersecting||!observed.has(entry.target as HTMLAnchorElement))continue;
   const id=storyIdForLink(entry.target as HTMLAnchorElement);
   const cached=counts.get(id);
   if(!pending.has(id)&&(!cached||Date.now()-Date.parse(cached.commentCountAt)>=60_000))queued.add(id);
  }
  drain();
 });
 document.addEventListener?.('visibilitychange',()=>{
  if(document.hidden)return;
  for(const anchor of observed){observer.unobserve(anchor);observer.observe(anchor);}
 });
 return ()=>{
  for(const anchor of observed){
   if(anchor.isConnected)continue;
   observer.unobserve(anchor);observed.delete(anchor);
  }
  for(const anchor of document.querySelectorAll<HTMLAnchorElement>('a.discussion-link')){
   const id=storyIdForLink(anchor);
   if(observed.has(anchor)||!eligible.has(id)||anchor.href!=='https://news.ycombinator.com/item?id='+id)continue;
   const cached=counts.get(id);
   if(cached)updateDiscussionLink(anchor,cached);
   observed.add(anchor);observer.observe(anchor);
  }
 };
}
