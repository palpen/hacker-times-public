import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const schema=['data','editorial','mail','reader'].map(file=>readFileSync('schema/'+file+'.sql','utf8')).join('\n');
new DatabaseSync(':memory:').exec(schema);
const tag='0000_independent_reader';
mkdirSync('drizzle/meta',{recursive:true});
writeFileSync('drizzle/'+tag+'.sql',schema.trim().replace(/;\s*(?=(?:CREATE|--))/g,';\n--> statement-breakpoint\n')+'\n');
writeFileSync('drizzle/meta/_journal.json',JSON.stringify({version:'7',dialect:'sqlite',entries:[{idx:0,version:'6',when:1797039780000,tag,breakpoints:true}]},null,2)+'\n');
