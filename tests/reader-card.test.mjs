import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {socialCard} from '../lib/reader/card.mjs';

async function image(values) {
  const result = await socialCard(values);
  assert(result instanceof Uint8Array);
  const bytes = Buffer.from(result);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),1200);
  assert.equal(bytes.readUInt32BE(20),630);
  assert.equal(bytes[25],3);
  const idat = bytes.indexOf('IDAT');
  assert(idat > 0);
  const inflated = inflateSync(bytes.subarray(idat+4,idat+4+bytes.readUInt32BE(idat-4)));
  assert.equal(inflated.length,1201*630);
  for (let y=0;y<630;y++) {
    const row=inflated.subarray(y*1201,y*1201+1201);
    assert(row.subarray(0,45).every(v=>v===0),'left margin and PNG scanline filter intact');
    assert(row.subarray(-45).every(v=>v===0),'right margin intact');
  }
  assert(inflated.subarray(220*1201,520*1201).some(v=>v>0));
  return bytes;
}
test('Social image includes story text and always maintains PNG bounds',async()=>{
  const opts={headline:'Inside a portable archive',kind:'Show HN',publisher:'Project website',date:'2026-01-14'};
  const first=await image(opts);
  const second=await image({...opts,headline:'A different publication'});
  assert(!first.equals(second));
  await image({headline:'⛳–é•'.repeat(250),deck:'Would this work? '.repeat(30),publisher:'W'.repeat(100),kind:'Q'.repeat(300),date:'W'.repeat(200)});
  await image({});
});
