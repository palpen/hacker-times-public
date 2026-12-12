/*! Raster glyphs in this file use the following font licenses.
Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine.
Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.
Copyright 2019 The Manufacturing Consent Project Authors (https://github.com/googlefonts/manufacturing-consent-font)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://openfontlicense.org

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

*/
import { fonts, bytes } from './card-glyphs.mjs';

// Small 1200×630, palette-indexed PNG renderer. The module does no I/O.
const width = 1200, height = 630, measure = 1056;
const tracking = [-1.4, -1, -0.7, 0, 1.6, 0];
const palette = new Uint8Array(3 * 256);
for (const [index, rgb] of [[0,[25,23,22]], [1,[142,44,39]], [2,[70,67,65]], [3,[173,168,162]]]) {
  for (let i=0; i<64; i++) {
    for (let component=0; component<3; component++) {
      const paper = [255,254,251][component];
      palette[3*(index*64+i)+component] = Math.round(paper + (rgb[component]-paper)*i/63);
    }
  }
}

async function transform(data,stream) {
  const writer = stream.writable.getWriter();
  const output = new Response(stream.readable).arrayBuffer();
  await writer.write(data);
  await writer.close();
  return new Uint8Array(await output);
}

let atlas;
async function masks() {
  if (atlas) return atlas;
  // Keep only settled bytes in module scope. In-flight Worker requests have independent IO lifetimes.
  const binary = atob(bytes), data = new Uint8Array(binary.length);
  for (let i=0; i<data.length; i++) data[i] = binary.charCodeAt(i);
  atlas = await transform(data,new DecompressionStream('deflate'));
  return atlas;
}

function clean(value, max=600) {
  return String(value ?? '').slice(0,max).normalize('NFKD').replace(/\p{M}/gu,'')
    .replace(/\s+/gu,' ').trim().replace(/[^ -~]/gu, c=>fonts[0][c] ? c : '?');
}
function advance(c,style) {
  return (fonts[style][c] || fonts[style]['?'])[0] / 8 + tracking[style];
}
function span(text,style) {
  let length=0;
  for (const c of text) length+=advance(c,style);
  return length - tracking[style];
}
function clip(text,style,maxWidth) {
  if (span(text,style) <= maxWidth) return text;
  const limit=maxWidth-advance('…',style);
  let value='', length=0;
  for (const c of text) {
    length+=advance(c,style);
    if (length>limit) break;
    value+=c;
  }
  return value.trimEnd()+'…';
}
// Balance the last line with the rest, without splitting names or breaking words.
function wrap(text, style, count) {
  if (!text) return [];
  const words=text.split(' '), rows=[];
  let row='';
  for (const word of words) {
    if (span(word,style)>measure) return [...rows,clip(row?row+' '+word:word,style,measure)];
    if (!row) row=word;
    else if (span(row+' '+word,style)<=measure) row+=' '+word;
    else if (rows.length+1===count) return [...rows,row.replace(/[.,:;]$/,'')+'…'].map(line=>clip(line,style,measure));
    else {rows.push(row);row=word;}
  }
  if (row) rows.push(row);
  for (let i=rows.length-1; i>0; i--) {
    while (rows[i-1].includes(' ')) {
      const up=rows[i-1].split(' '), proposed=up.pop()+' '+rows[i];
      if (span(proposed,style)>measure || span(proposed,style)>=span(rows[i-1],style)) break;
      rows[i-1]=up.join(' ');
      rows[i]=proposed;
    }
  }
  return rows;
}

const crcTable = Uint32Array.from({length:256},(_,i)=>{
  for(let k=0;k<8;k++) i=i&1 ? (0xedb88320 ^ (i >>> 1)) : i >>> 1;
  return i;
});
async function png(scanlines) {
  const raw=await transform(scanlines,new CompressionStream('deflate'));
  const out = new Uint8Array(8+4*12+13+palette.length+raw.length);
  const view = new DataView(out.buffer);
  out.set([137,80,78,71,13,10,26,10]);
  let cursor=8;
  function chunk(name,bytes) {
    view.setUint32(cursor,bytes.length);
    const start=cursor+=4;
    for (const c of name) out[cursor++]=c.charCodeAt(0);
    out.set(bytes,cursor);
    cursor+=bytes.length;
    let crc=-1;
    for (let i=start;i<cursor;i++) crc=crcTable[(crc^out[i])&255] ^ (crc>>>8);
    view.setUint32(cursor,~crc);
    cursor+=4;
  }
  chunk('IHDR',new Uint8Array([0,0,4,176,0,0,2,118,8,3,0,0,0]));
  chunk('PLTE',palette);
  chunk('IDAT',raw);
  chunk('IEND',new Uint8Array(0));
  return out;
}

function dateLabel(value) {
  if (!value) return '';
  const source=String(value);
  if (/^\d{4}-\d\d-\d\d/.test(source) || typeof value==='number' || value instanceof Date) {
    const date=new Date(typeof value==='number' && value<1e11 ? value*1000 : value);
    if (Number.isFinite(date.valueOf())) return date.toLocaleDateString('en-US',{
      month:'long',day:'numeric',year:'numeric',
      timeZone:source.length===10 && typeof value==='string'?'UTC':'America/Toronto'
    });
  }
  return source;
}

export async function socialCard({headline,deck,publisher,kind,date}={}) {
  const alpha=await masks();
  const pixels=new Uint8Array((width+1)*height);
  function bar(x,y,w,h,color=0) {
    for (let row=0;row<h;row++) {
      const pos=1+(y+row)*(width+1)+x;
      pixels.fill(63+color*64,pos,pos+w);
    }
  }
  function draw(text,style,y,color=0,align='center') {
    const chars=style===5 ? [text] : text;
    let x=align==='left' ? 65 : align==='right' ? width-65-span(text,style) :
      (width-(style===5 ? advance(text,style) : span(text,style)))/2;
    for (const c of chars) {
      const [,left,top,w,h,offset]=fonts[style][c] || fonts[style]['?'];
      let source=offset, target=1+(y+top)*(width+1)+Math.round(x)+left;
      for (let j=0; j<h; j++) {
        for (let k=0; k<w; k++) {
          const opacity=alpha[source++];
          if (opacity) pixels[target+k]=opacity+color*64;
        }
        target+=width+1;
      }
      x+=advance(c,style);
    }
  }
  draw('Hacker Times',5,99);
  bar(65,134,1070,3);
  bar(65,141,1070,1);
  bar(65,546,1070,1);
  const title=clean(headline)||'Hacker Times';
  const intro=clean(deck), section=clip(clean(kind||'Hacker News',80).toUpperCase(),4,920);
  const source=clip(clean(publisher,120).toUpperCase(),4,565);
  const stamp=clip(clean(dateLabel(date),80).toUpperCase(),4,455);
  draw(source,4,590,2,'left');
  draw(stamp,4,590,2,'right');
  const labelLength=span(section,4);
  const start=Math.round((width-labelLength)/2);
  draw(section,4,189,1);
  bar(start-47,181,30,2,1);
  bar(width-start+17,181,30,2,1);
  let style=0;
  let lines=wrap(title,style,3);
  while (style<2 && (lines.at(-1).endsWith('…') || lines.length===3 && style===0 && intro)) {
    style++;
    lines=wrap(title,style,style===2 ? 4 : 3);
  }
  const step=[83,72,60][style];
  const desc=title===intro ? [] : wrap(intro,3,2);
  const targetHeight=lines.length*step+(desc.length?desc.length*39+16:0);
  const startY=365-targetHeight/2;
  lines.forEach((line,i)=>draw(line,style,Math.round(startY+(i+.77)*step)));
  desc.forEach((line,i)=>draw(line,3,Math.round(startY+lines.length*step+44+39*i),2));
  return png(pixels);
}
