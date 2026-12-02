import {editionAssets} from './edition-assets';

export const homepageCountsScript=()=>`<script data-homepage-comment-counts src="${editionAssets.homepageCounts}" defer></script>`;

// Serve the current discussion UI alongside the original publication context.
export function withCurrentDiscussionReader(html:string){
 const data=/(<script id="edition-data" type="application\/json">)([^<]*)(<\/script>)/;
 if(!data.test(html))return html;
 const updated=html.replace(data,(_,start:string,json:string,end:string)=>start+json
  .replace(/"commentsAsset":"\/reader-assets\/comments-[a-f0-9]{16}\.js"/,'"commentsAsset":"'+editionAssets.comments+'"')
  .replace(/"commentsCssAsset":"\/reader-assets\/comments-[a-f0-9]{16}\.css"/,'"commentsCssAsset":"'+editionAssets.commentsCss+'"')+end);
 const existing=/<script data-homepage-comment-counts src="\/reader-assets\/homepage-counts-[a-f0-9]{16}\.js" defer><\/script>/;
 if(existing.test(updated))return updated.replace(existing,homepageCountsScript());
 const reader=/<script src="\/reader-assets\/reader-[a-f0-9]{16}\.js" defer><\/script>/;
 return updated.replace(reader,match=>match+homepageCountsScript());
}
