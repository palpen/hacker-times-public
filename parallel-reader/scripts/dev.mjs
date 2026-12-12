import {createServer} from 'node:http';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import './build.mjs';
const {default:worker}=await import('../dist/server/index.js');
const db=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
export const local={DB:{prepare(sql){const stmt=db.prepare(sql);let args=[];return {bind(...params){args=params;return this},first:()=>stmt.get(...args)||null,all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}},batch(stmts){return stmts.map(x=>x.run())}}};
const args=process.argv, port=Number(args[args.indexOf('--port')+1])||Number(process.env.PORT)||4173;
createServer(async(req,res)=>{
 try{
 const body=[];for await(const chunk of req)body.push(chunk);
 const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,body:body.length?Buffer.concat(body):undefined});
 const response=await worker.fetch(request,local,{waitUntil:p=>p.catch(console.error)});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error(e.message);res.writeHead(500);res.end('Preview error');}
}).listen(port,'0.0.0.0',()=>console.log('Hacker Times listening on port '+port));
