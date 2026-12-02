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

// Two or more hashtags ("#aliens #uap"): almost never how a set is titled
const HASHTAGS = /#[a-z\u00c0-\u024f]/gi;
const MIN_HASHTAGS = 2;

// How old the date in a title can be before it counts as an old set. Event and venue
// channels often post their own recordings months after the show (Circoloco posted
// August's sets in November), so they get longer than everyone else.
const OLD_AFTER_DAYS = 60;
const OLD_AFTER_DAYS_EVENT_CHANNEL = 183;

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
  return new Set(norm(title).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !FILLER.has(w) && !GENERIC.has(w) && !skip.has(w)));
};
// Exact length in seconds (PT1H2M3S -> 3723); 0 if unknown
export const exactSeconds = (iso) => {
  const m = (iso ?? '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((x) => parseInt(x ?? '0', 10));
  return d * 86400 + h * 3600 + min * 60 + s;
};

const SAME_LENGTH = 2; // seconds: near enough to be the very same recording
const CLOSE_LENGTH = 10; // seconds: suspicious, but only if the titles are alike too
const TRIMMED_LENGTH = 10 * 60; // seconds: how much a re-upload might cut or add
const ROUND_LENGTH = 5; // seconds either side of an exact half hour
const RECENT_DAYS = 90; // how old the original can be when only the titles match

// Radio shows and streams are often exactly 1, 1.5, 2... hours long, so for those a matching
// length doesn't mean much
const isRoundLength = (sec) => Math.abs(sec - Math.round(sec / 1800) * 1800) <= ROUND_LENGTH;

// Every full date (with a day) a title could mean. "10.03.26" could be either way round.
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const fullDates = (title) => {
  const d = titleDate(title);
  if (d?.times) return d.times;
  if (d?.time && /\b20[012]\d-\d\d-\d\d\b/.test(title)) return [d.time];
  const month = `(${SHORT_MONTHS.join('|')})[a-z]*\\.?`;
  const t = norm(title);
  let m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${month}\\s+(20[012]\\d)\\b`));
  if (m) return [Date.UTC(+m[3], SHORT_MONTHS.indexOf(m[2]), +m[1])];
  m = t.match(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20[012]\\d)\\b`));
  return m ? [Date.UTC(+m[3], SHORT_MONTHS.indexOf(m[1]), +m[2])] : [];
};

// "Night 1", "WE2", "Part 3"... -> Map of label -> number
const LABELS = { we: 'weekend', wknd: 'weekend', pt: 'part', episode: 'ep', volume: 'vol' };
const numberedLabels = (title) => {
  const out = new Map();
  const pattern = /\b(night|day|weekend|wknd|we|part|pt|episode|ep|volume|vol)\.?\s*#?(\d{1,3})\b/g;
  for (const [, label, n] of norm(title).matchAll(pattern)) out.set(LABELS[label] ?? label, +n);
  return out;
};

// Do the titles say these are different sets (another year, date, night, weekend or part)?
const saysDifferentSet = (a, b) => {
  const ya = titleDate(a)?.year;
  const yb = titleDate(b)?.year;
  if (ya && yb && ya !== yb) return true;
  const da = fullDates(a);
  const db = fullDates(b);
  if (da.length && db.length && !da.some((x) => db.some((y) => Math.abs(x - y) <= DAY))) return true;
  const la = numberedLabels(a);
  return [...numberedLabels(b)].some(([label, n]) => la.has(label) && la.get(label) !== n);
};

// DJs go back to the same clubs and festivals ("Cloonee @ Club Space Miami"), so when only
// the titles match, the original has to be recent, or both titles have to give the same
// year or date. (saysDifferentSet has already ruled out titles that disagree.)
const couldBeSameVisit = (v, k) =>
  new Date(v.publishedAt) - new Date(k.publishedAt) <= RECENT_DAYS * DAY ||
  (!!titleDate(v.title)?.year && titleDate(v.title).year === titleDate(k.title)?.year) ||
  (fullDates(v.title).length > 0 && fullDates(k.title).length > 0);

const saysB2B = (title) => /\bb[23]b\b/i.test(title);

// Is `v` a re-upload of the older video `k`, going by length and title?
//   'exact'    same length to within 2 seconds, so the same recording whatever it's called
//   'trimmed'  nearly the same title, the length is within 10 minutes, and it could be the
//              same visit (see couldBeSameVisit)
//   'possible' could be one: not sure enough to hide it, but not worth an alert
//   null       no
// k.trusted: from the DJ's own channel or a festival / label channel. Other videos can be
// anything (including junk), so they need some of the same words in the title as well.
export const compareUploads = (v, dj, k) => {
  if (k.id === v.id || k.publishedAt >= v.publishedAt || k.min < 40) return null;
  if (!compact(k.title + k.channel).includes(compact(dj))) return null;

  const a = words(v.title, dj);
  const b = words(k.title, dj);
  const shared = [...a].filter((w) => b.has(w)).length;
  const smaller = Math.min(a.size, b.size);
  const overlap = smaller ? shared / smaller : 0;
  const different = saysDifferentSet(v.title, k.title);
  // Sharing a tour or festival name isn't enough ("CTRL ESCAPE TOUR" plays a lot of cities):
  // at most one of the shorter title's words can be missing from the other title
  const similar = !different && shared >= 2 && overlap >= 0.6 && smaller - shared <= 1;

  const gap = v.sec && k.sec ? Math.abs(v.sec - k.sec) : Infinity;
  if (gap <= SAME_LENGTH) {
    if (isRoundLength(v.sec)) return similar ? 'exact' : null;
    if (shared >= 1) return 'exact';
    if (!k.trusted) return null;
    // nothing in common: a vague title ("FISHER Live Set") is probably hiding a re-upload, but
    // a title naming its own event is probably just the same length by chance
    return a.size >= 2 ? 'possible' : 'exact';
  }
  if (!couldBeSameVisit(v, k)) return null;
  if (similar && gap <= TRIMMED_LENGTH) {
    // only one of them is a B2B: maybe two different sets at the same event
    return saysB2B(v.title) === saysB2B(k.title) ? 'trimmed' : 'possible';
  }
  if (!different && gap <= CLOSE_LENGTH && shared >= 1 && overlap >= 0.3) return 'possible';
  return null;
};

const MATCH_RANK = { exact: 3, trimmed: 2, possible: 1 };

// The strongest match among older uploads: { match, of }, or null
export const findCopy = (v, dj, uploads) => {
  let best = null;
  for (const k of uploads) {
    const match = compareUploads(v, dj, k);
    if (match && (!best || MATCH_RANK[match] > MATCH_RANK[best.match])) best = { match, of: k };
  }
  return best;
};

// v: { id, title, channel, publishedAt, min, sec }; dj: name (sec: exact length)
// ctx.kind: 'own' (DJ's channel) | 'source' (festival/label list) | 'other'
// ctx.subs: subscriber count (null = hidden); ctx.history: the channel's uploads
// ctx.known: uploads to spot re-uploads, each with `trusted` (see compareUploads)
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
  const oldAfter = (ownBrand ? OLD_AFTER_DAYS_EVENT_CHANNEL : OLD_AFTER_DAYS) * DAY;
  let old = false;
  if (date) {
    const times = date.times ?? (date.time ? [date.time] : []);
    if (times.length) {
      const gap = Math.min(...times.map((t) => Math.abs(posted - t)));
      if (gap <= oldAfter) add(1, ownBrand && gap > OLD_AFTER_DAYS * DAY ? "event channel's own recording" : 'recent date');
      else old = true;
    } else if (posted - Date.UTC(date.year, 11, 31) > oldAfter) {
      old = true; // only a year in the title: give December sets posted in January some room
    }
  }
  if (old) add(-4, 'old set');
  const hashtags = (v.title.match(HASHTAGS) ?? []).length;
  if (hashtags >= MIN_HASHTAGS) add(-3, `${hashtags} hashtags`);
  if (NOT_A_SET.test(v.title)) add(-5, 'mix/radio show');
  const opener = isOpenerFor(v.title, dj);
  if (opener) add(-6, `someone opening for ${dj}`);

  // A venue or event channel posting its own set can be beaten to it by a fan, so its videos
  // are only compared with trusted channels: the fan's version isn't the original
  const copy = findCopy(v, dj, ownBrand ? ctx.known.filter((k) => k.trusted) : ctx.known);
  if (copy) {
    const of = `"${copy.of.title.slice(0, 45)}" (${copy.of.channel})`;
    const gap = v.sec && copy.of.sec ? Math.abs(v.sec - copy.of.sec) : null;
    if (copy.match === 'exact') add(-8, `repost, same length (${gap}s apart) as ${of}`);
    else if (copy.match === 'trimmed') add(-3, `likely repost (${gap}s apart) of ${of}`);
    else add(0, `possible repost (${gap}s apart) of ${of}`);
  }

  // an alert needs channel evidence, not just a good title
  const tier =
    copy?.match === 'exact'
      ? 'LOW'
      : points >= 5 && ownBrand && !old && !copy && !opener
        ? 'HIGH'
        : points >= 1
          ? 'UNSURE'
          : 'LOW';
  return { tier, points, why };
};
