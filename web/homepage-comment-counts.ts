import {watchDiscussionCounts} from './comment-counts';

const edition=document.getElementById('edition-data');
const results=document.getElementById('filtered-stories');
if(edition&&results&&!new URLSearchParams(location.search).has('date')){
 const {stories,version}=JSON.parse(edition.textContent||'{}') as {stories:{id:number}[];version:string};
 const scan=watchDiscussionCounts(stories,{version});
 new MutationObserver(scan).observe(results,{childList:true});
 scan();
}
