import {build} from 'esbuild';
import {mkdir,copyFile,cp} from 'node:fs/promises';
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
await cp('drizzle','dist/.openai/drizzle',{recursive:true});
await build({entryPoints:['worker/index.js'],outfile:'dist/server/index.js',bundle:true,platform:'browser',format:'esm',target:'es2022',loader:{'.webp':'base64','.woff2':'base64','.txt':'text','.css':'text','.client':'text'},legalComments:'inline'});
