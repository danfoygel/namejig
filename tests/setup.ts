import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Serve fonts from fixtures so tests run offline.
const fixture = readFileSync(fileURLToPath(new URL('./fixtures/lilita-one-400.ttf', import.meta.url)));
globalThis.fetch = (async (url: string) => {
  if (String(url).includes('lilita-one') && String(url).includes('latin-400')) {
    return new Response(fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength));
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;
