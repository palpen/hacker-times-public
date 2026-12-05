import type {Story} from './contracts';
// Explicit provenance only: never guess availability from legacy prose or fetch status.
export function summaryText(s:Story,compact?:boolean){return s.summarySource==='unavailable'?'Summary unavailable':compact?s.shortSummary:s.summary;}

// Only the two large cards in Today's lead column use a fuller summary.
export function articleSummaryText(story:Story, options:{featured:boolean;compact:boolean;showPhoto:boolean}){
 const imageLed=options.featured&&options.showPhoto&&Boolean(story.image);
 return summaryText(story,options.compact||imageLed) ?? (imageLed&&!options.compact?summaryText(story):undefined);
}

export function isLeadColumnStory(stories:readonly Pick<Story,'id'|'placement'>[],id:number){
 return stories.find(s=>s.placement==='lead')?.id===id||stories.find(s=>s.placement==='top')?.id===id;
}
