// Copies the DJ channel list (djData.js) and the festival / label channels
// (config/setSources.js) into supabase/functions/_shared/djChannels.json, which the
// notification server reads. Run it after adding DJs or channels, then redeploy:
//
//   node scripts/sync-notify-config.mjs
//   supabase functions deploy notify-new-sets
//
// djData.js imports images, so it can't be loaded outside the app; its entries are read
// as text instead (each DJ is a { ... } block with name / youtubeQuery / youtubeChannelId).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// ---- DJs ----
const djSource = read('djData.js');
const dbStart = djSource.indexOf('export const DJ_DATABASE');
if (dbStart < 0) throw new Error('DJ_DATABASE not found in djData.js');
const field = (block, key) => {
  const m = block.match(new RegExp(`\\b${key}:\\s*(['"])(.*?)\\1`));
  return m ? m[2] : null;
};
const djs = [];
for (const block of djSource.slice(dbStart).split(/\n\s*\{/).slice(1)) {
  const name = field(block, 'name');
  if (!name) continue;
  const channelId = field(block, 'youtubeChannelId');
  const query = field(block, 'youtubeQuery');
  djs.push({
    name,
    ...(channelId ? { channelId } : {}),
    ...(query && query !== name ? { searchText: query } : {}),
    ...(/\bcommonName:\s*true\b/.test(block) ? { commonName: true } : {}),
  });
}

// ---- festival / label channels (plain data, no imports) ----
const sourcesCode = read('config/setSources.js');
const { SET_SOURCE_CHANNELS } = await import(
  'data:text/javascript;base64,' + Buffer.from(sourcesCode).toString('base64')
);

const out = { djs, sourceChannels: SET_SOURCE_CHANNELS };
const target = path.join(root, 'supabase/functions/_shared/djChannels.json');
writeFileSync(target, JSON.stringify(out, null, 2) + '\n');
console.log(
  `Wrote ${djs.length} DJs (${djs.filter((d) => d.channelId).length} with a channel) and ` +
    `${SET_SOURCE_CHANNELS.length} festival/label channels to ${path.relative(root, target)}`
);
