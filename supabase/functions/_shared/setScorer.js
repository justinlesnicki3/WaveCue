// Scores how confident we are that a video is a real, new set by a DJ. Used by the
// score-sets-trial function (nothing is sent from it). Runs after the filters in
// setFilters.js. No imports or network, so it's easy to test.
//   HIGH   = would be an alert   UNSURE = New Sets only   LOW = hidden
// View counts are deliberately not used: a brand-new set has none yet.
const norm = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const compact = (s) => norm(s).replace(/[^a-z0-9]/g, '');

// ---- title clues ----
const PLACE = /(?:@|\b(?:live\s+)?(?:at|from)\b|\blive\s+in\b|\|\s*boiler room|\bfor cercle\b)/i;
const FULL_SET = /\bfull\s+(?:\w+\s+)?set\b|\b(?:live\s+)?dj[\s-]?set\b|\blive\s+set\b/i;
export const looksLikeSet = (title) => PLACE.test(title) || FULL_SET.test(title);
const OPENER =
  /\b(?:opening|opener|support|supporting|direct support|warm[\s-]?up|closing)\s+(?:act\s+|set\s+)?(?:for\s+)?|\b(?:live\s+)?set\s+for\s+/i;
const NOT_A_SET =
  /\b(?:best of|as melhores|playlist|megamix|beatmatching|essential mix|guest mix|mix\s?tape|mix lab|dance anthems|apple music|radio\s?\d+|in session|nomination mix|tribute|inspired)\b|\bmix\s+20\d\d\b/i;

// is the DJ only mentioned as who someone else opened for?
const isOpenerFor = (title, dj) => {
  const i = norm(title).indexOf(norm(dj));
  if (i < 0) return false;
  const before = title.slice(Math.max(0, i - 40), i);
  return new RegExp(`(?:${OPENER.source})$`, 'i').test(before);
};

const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const DAY = 864e5;
// the date / year written in the title, as { time?, year }
export const titleDate = (title) => {
  let m = title.match(/\b(20[012]\d)-(\d\d)(?:-(\d\d)?)?/);
  if (m) return { time: Date.UTC(+m[1], +m[2] - 1, +(m[3] ?? 15)), year: +m[1] };
  m = title.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4}|\d\d)\b/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [a, b] = [+m[1], +m[2]];
    return { year, times: [[a, b], [b, a]].filter(([mo]) => mo >= 1 && mo <= 12).map(([mo, d]) => Date.UTC(year, mo - 1, d)) };
  }
  m = norm(title).match(new RegExp(`\\b(${MONTHS.join('|')})\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(20[012]\\d)\\b`));
  if (m) return { time: Date.UTC(+m[2], MONTHS.indexOf(m[1]), 15), year: +m[2] };
  m = [...title.matchAll(/\b(20[012]\d)\b/g)].map((x) => +x[1]);
  return m.length ? { year: Math.max(...m) } : null;
};

// ---- channel clues ----
const GENERIC = new Set(
  'the official music tv live dj mix mixes set sets club techno house melodic deep tech dance events event festival radio records channel edm by and of'.split(' ')
);
const brandOf = (channelTitle) =>
  compact(norm(channelTitle).split(/[^a-z0-9]+/).filter((w) => w && !GENERIC.has(w)).join(''));
const leadArtist = (title) => compact(title.split(/\s[-–—|]\s|@|\||\bat\b|\blive\b|\bb2b\b|\bfor\b|:/i)[0]);

// Earlier uploads that look like event sets with the channel's own brand in the title, by
// several different artists = a venue / event / series channel, not a fan.
export const organiserHistory = (channel, history, before) => {
  const brand = brandOf(channel);
  if (brand.length < 4) return { branded: 0, artists: 0 };
  const sets = history.filter(
    (v) => v.publishedAt < before && v.min >= 40 && looksLikeSet(v.title) && !NOT_A_SET.test(v.title) && compact(v.title).includes(brand)
  );
  const artists = new Set(sets.map((v) => leadArtist(v.title)).filter((a) => a && a !== brand));
  return { branded: sets.length, artists: artists.size };
};
const MIN_HISTORY = 5; // this many earlier sets, by this many artists
export const isOrganiser = (h) => h.branded >= MIN_HISTORY && h.artists >= MIN_HISTORY;

// ---- copies of a set we already have ----
const FILLER = new Set(
  'live set full dj at from the in of and for official present presents hd 4k 1080p60 festival stage 2020 2021 2022 2023 2024 2025 2026 b2b'.split(' ')
);
const words = (title, dj) => {
  const skip = new Set(norm(dj).split(/[^a-z0-9]+/));
  return new Set(norm(title).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !FILLER.has(w) && !skip.has(w)));
};
export const findCopy = (v, dj, known) => {
  const a = words(v.title, dj);
  const year = titleDate(v.title)?.year;
  for (const k of known) {
    if (k.id === v.id || k.publishedAt >= v.publishedAt || k.min < 40) continue;
    if (!compact(k.title + k.channel).includes(compact(dj))) continue;
    const ky = titleDate(k.title)?.year;
    if (year && ky && year !== ky) continue; // same event, different year
    const b = words(k.title, dj);
    const shared = [...a].filter((w) => b.has(w)).length;
    if (shared >= 2 && shared / Math.min(a.size, b.size) >= 0.6) return k;
  }
  return null;
};

// v: { id, title, channel, publishedAt, min }; dj: name
// ctx.kind: 'own' (DJ's channel) | 'source' (festival/label list) | 'other'
// ctx.subs: subscriber count (null = hidden); ctx.history: the channel's uploads
// ctx.known: uploads from trusted channels, to spot copies
export const score = (v, dj, ctx) => {
  const why = [];
  let points = 0;
  const add = (n, reason) => { points += n; why.push(`${n > 0 ? '+' : ''}${n} ${reason}`); };
  // a trusted channel is enough by itself, as it is today
  if (ctx.kind === 'own' || ctx.kind === 'source')
    return { tier: 'HIGH', points: 10, why: [ctx.kind === 'own' ? "DJ's own channel" : 'festival/label list'] };

  if (PLACE.test(v.title)) add(2, 'place/event');
  if (FULL_SET.test(v.title)) add(1, 'says set');
  const org = organiserHistory(v.channel, ctx.history, v.publishedAt);
  const organiser = isOrganiser(org);
  const ownBrand = organiser && compact(v.title).includes(brandOf(v.channel));
  if (organiser) add(3, `event channel (${org.branded} earlier sets, ${org.artists} artists)`);
  if ((ctx.subs ?? 0) >= 5000) add(1, '5k+ subs');

  const posted = new Date(v.publishedAt).getTime();
  const date = titleDate(v.title);
  let old = false;
  if (date) {
    const times = date.times ?? (date.time ? [date.time] : []);
    if (times.length) {
      const gap = Math.min(...times.map((t) => Math.abs(posted - t)));
      if (gap <= 60 * DAY) add(1, 'recent date');
      else old = true;
    } else if (posted - Date.UTC(date.year, 11, 31) > 60 * DAY) {
      old = true; // only a year in the title: give December sets posted in January some room
    }
  }
  if (old) add(-4, 'old set');
  if (NOT_A_SET.test(v.title)) add(-5, 'mix/radio show');
  const opener = isOpenerFor(v.title, dj);
  if (opener) add(-6, `someone opening for ${dj}`);
  const copy = findCopy(v, dj, ctx.known);
  if (copy) add(-3, `copy of "${copy.title.slice(0, 45)}" (${copy.channel})`);

  // an alert needs channel evidence, not just a good title
  const tier = points >= 5 && ownBrand && !old && !copy && !opener ? 'HIGH' : points >= 1 ? 'UNSURE' : 'LOW';
  return { tier, points, why };
};
