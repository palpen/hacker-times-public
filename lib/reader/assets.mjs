// Keep the reader independent of Sites-specific text loaders. The browser
// receives the same scripts and CSS in preview and the production Worker.
import { inlineAssets } from '../inline-assets.ts';
import { editionAssets } from '../edition-assets.ts';
import { reader, theme } from './client.mjs';
import { paper } from './paper.mjs';
import { listening } from './listening.mjs';

const font = inlineAssets[editionAssets.font];
const license = inlineAssets['/fonts/OFL-ManufacturingConsent.txt'];
const decoded = new Map();

const assets = new Map([
  ['/reader.js', { type: 'text/javascript;charset=utf-8', text: reader }],
  ['/theme.js', { type: 'text/javascript;charset=utf-8', text: theme }],
  ['/paper.css', { type: 'text/css;charset=utf-8', text: paper }],
  ['/masthead.woff2', font],
  ['/font-license', license],
  ['/art/listening.webp', listening],
]);

export function readerAsset(request) {
  const asset = assets.get(new URL(request.url).pathname);
  if (!asset) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const headers = {
    'Content-Type': asset.type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': asset.etag ? 'public, max-age=86400' : 'public, max-age=60',
  };
  if (asset.etag) {
    headers.ETag = '"' + asset.etag + '"';
    if (request.headers.get('If-None-Match') === headers.ETag) {
      return new Response(null, { status: 304, headers });
    }
  }
  if (request.method === 'HEAD') return new Response(null, { headers });
  if (asset.base64 && !decoded.has(asset)) {
    const binary = atob(asset.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    decoded.set(asset, bytes);
  }
  return new Response(asset.text ?? decoded.get(asset), { headers });
}
