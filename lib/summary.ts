import type {Story} from './contracts';
// Explicit provenance only: never guess availability from legacy prose or fetch status.
export function summaryText(s:Story,compact?:boolean){return s.summarySource==='unavailable'?'Summary unavailable':compact?s.shortSummary:s.summary;}

// The optional second line is an authored sentence, never a clipped excerpt.
const sentenceSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('en',{granularity:'sentence'}):undefined;

export function articleSummaryParts(story:Story, options:{featured:boolean;compact:boolean;showPhoto:boolean}){
 const short=summaryText(story,true);
 const full=summaryText(story);
 const main=options.compact?short:options.featured?short??full:full;
 const withPhoto=options.showPhoto&&Boolean(story.image);
 if(!options.featured||options.compact||withPhoto||!short||!full||
    (story.summarySource!=='article'&&story.summarySource!=='hn_post')||!full.startsWith(short+' '))return {main};
 const detail=full.slice(short.length).trim();
 if(!detail||detail.length>150||!/[.!?]$/.test(detail)||
    !sentenceSegmenter||[...sentenceSegmenter.segment(detail)].length!==1)return {main};
 return {main,detail};
}

export function isLeadColumnStory(stories:readonly Pick<Story,'id'|'placement'>[],id:number){
 return stories.find(s=>s.placement==='lead')?.id===id||stories.find(s=>s.placement==='top')?.id===id;
}
