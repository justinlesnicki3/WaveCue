// Shared "is this a real DJ set?" rules, used by both the app (services/youtube.js) and the
// server that sends new-set notifications (supabase/functions/notify-new-sets). Keep this
// file free of imports so it runs in React Native and in Deno alike.

// Live right now, or scheduled to go live. Recordings of past livestreams are fine:
// plenty of real sets are streamed live by the venue/festival channel first.
export const isLiveOrUpcoming = video => {
  const status = video.snippet?.liveBroadcastContent;
  return status === 'live' || status === 'upcoming';
};

// ---------- Matching a DJ's name ----------
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LETTER = 'a-z0-9\\u00c0-\\u024f'; // letters (accented ones too) and digits

// Every DJ: the whole name, any capitalization, not just part of a longer word
// ("Discip" doesn't match "discipline").
export const nameInTitlePattern = (name) =>
  new RegExp(`(?:^|[^${LETTER}])${escapeRegex((name || '').trim())}(?=$|[^${LETTER}])`, 'i');

// DJs whose name is also an everyday word or a common last name (`commonName: true` in
// djData): the name must also stand alone, not be part of someone else's name or a longer
// phrase ("Jordan Fisher", "Mushroom Clouds", "Full Disclosure"). What's right before AND
// right after it must be the start/end of the title, a divider, a year, or one of the words
// below. A hyphen only counts as a divider with a space next to it ("non-disclosure").
const DIVIDER = '[|\\uff5c@:,&+/()\\[\\]"\\u201c\\u201d\\u2022\\u00b7\\u2013\\u2014!]';
const YEAR = '(?:19|20)\\d\\d';
const FESTIVAL_DAY = '(?:we|weekend|day)\\s*\\d'; // "Fisher WE2 | Tomorrowland 2026"
const JOINERS = ['b2b', 'b3b', 'f2f', 'x', 'vs\\.?', 'and', 'with', 'w/', 'feat\\.?', 'ft\\.?', 'presents?'];
const WORDS_BEFORE = ['dj', 'by', 'live'];
const WORDS_AFTER = ['live', 'at', 'in', 'from', 'full', 'dj', 'set', 'closing', 'opening'];
// events and venues often written right next to the name ("FISHER Coachella 2026")
const EVENTS = [
  'coachella', 'tomorrowland', 'edc', 'ultra', 'lollapalooza', 'creamfields', 'movement',
  'breakaway', 'ade', 'cercle', 'boiler room', 'h\\u00f6r', 'mixmag', 'dj mag', 'beatport',
  'defected', 'dirtybird', 'ministry of sound', 'club space', 'ushua[i\\u00ef]a', 'elrow',
  'burning man', 'fabric', 'printworks', 'drumsheds', 'warehouse project', 'glastonbury',
  'parklife', 'outside lands', 'portola', 'crssd', 'hard summer', 'electric zoo',
  'bonnaroo', 'awakenings', 'time warp', 'untold', 'red rocks', 'brooklyn mirage',
  'h[i\\u00ef] ibiza', 'pacha', 'amnesia', 'dc-?10', 'raw cuts', 'selected sessions', 'selected',
];

const standaloneNamePattern = (name) => {
  const before = [...JOINERS, ...WORDS_BEFORE, ...EVENTS, YEAR].join('|');
  // "for" only counts before an event ("Disclosure for Cercle")
  const forEvent = `for\\s+(?:${EVENTS.join('|')})`;
  const after = [...JOINERS, ...WORDS_AFTER, ...EVENTS, forEvent, FESTIVAL_DAY, YEAR].join('|');
  return new RegExp(
    `(?:^\\s*|${DIVIDER}\\s*|-\\s+|\\s-|(?:^|[^${LETTER}])(?:${before})\\s+)` +
      escapeRegex((name || '').trim()) +
      `(?=\\s*$|\\s*${DIVIDER}|\\s+-|-\\s|\\s+(?:${after})(?=$|[^${LETTER}]))`,
    'i'
  );
};

// Is the video about this DJ, going by its title and channel name?
const mentionsDJ = (title, channelTitle, djName, commonName) => {
  if (!(djName || '').trim()) return false;
  // a common name in the channel's name proves nothing ("Jefferson Fisher"), so only the
  // title counts
  if (commonName) return standaloneNamePattern(djName).test(title || '');
  const pattern = nameInTitlePattern(djName);
  return pattern.test(title || '') || pattern.test(channelTitle || '');
};

// ISO 8601 length (e.g. PT1H2M30S) -> whole minutes
export const parseISO8601Duration = duration => {
  if (!duration) return 0;
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  const hours = parseInt(match?.[1] || '0', 10);
  const minutes = parseInt(match?.[2] || '0', 10);
  const seconds = parseInt(match?.[3] || '0', 10);
  return Math.round(hours * 60 + minutes + seconds / 60);
};

// Plus signs (normal and full-width) usually mean a fan-made mashup ("Artist A + Artist B"),
// but festival / label channels and DJs' own channels use them for artists playing
// together, so they're only blocked on other channels (see allowPlus below).
const plusSigns = ['+', '＋'];

const blacklist = [
  'interview',
  'reaction',
  'review',
  'recap',
  'trailer',
  'announcement',
  'podcast',
  'qa',
  'q&a',
  'tutorial',
  'shorts',
  'behind the scenes',
  'preview',
  'fan made',
  'what',
  'overwatch',
  'treatment',
  'opioid',
  'cubano',
  'mashup',
  'tech house',
  'techhouse',
  'workout',
  // schools and churches named after St. John Fisher post masses, games and graduations
  'st. john fisher',
  'st john fisher',
  'st.john fisher',
  'saint john fisher',
  'narration',
  'mlb the show',
  'grand theft auto 6 gameplay walkthrough',
  'grand theft auto vi gameplay walkthrough',
  'fisher online',
  'pastor leo fisher',
  'live band',
  'brewing point fisher parkway',
  // common phrases that pull in non-set videos for the duo Clouds
  'above the clouds',
  'in the clouds',
  'head in clouds',
  // Genre labels in a title: almost always fan-made playlists/mixes aimed at that crowd
  // ("Melodic House Mix 2026 | Gorgon City, ..."). Real sets are titled by artist + event.
  'uk garage',
  'melodic house',
  'melodic techno',
  'deep house',
  'afro house',
  'progressive house',
  'bass house',
  'hard house',
  'house mix',
  'techno mix',
];

// Titles listing 3 or more artists are compilations/fan mixes, not a real set
// ("Gorgon City, Kevin de Vries, Deadmau5, Mau P | Melodic Techno & House Mix").
// We can't know every artist's name, so we look at how the title is written: find the part
// of the title that has the DJ's name (titles are split on | - @ : ( ) [ ]), then count the
// names listed in it, separated by commas, "&", "and" or " x ". "B2B" isn't counted, and
// commas in other parts (venues like "Stage, Festival, Country") don't count either.
const MAX_LISTED_ARTISTS = 2;
const TITLE_PART_SPLIT = /\s[|\-–—:]\s|[|@()[\]]/;
const ARTIST_LIST_SPLIT = /\s*(?:,|&|\band\b|\sx\s)\s*/i;

const listsTooManyArtists = (title, djName) => {
  const dj = (djName || '').trim().toLowerCase();
  if (!dj) return false;
  return (title || '')
    .split(TITLE_PART_SPLIT)
    .map((part) => part.toLowerCase())
    .filter((part) => part.includes(dj))
    .some((part) => {
      // swap the DJ's own name for a placeholder first, so names with "&" or "x" in them
      // (e.g. "Above & Beyond") still count as one artist
      const names = part
        .split(dj).join('\u0000')
        .split(ARTIST_LIST_SPLIT)
        .map((name) => name.trim())
        .filter(Boolean);
      return names.length > MAX_LISTED_ARTISTS;
    });
};

// Blocked as whole words only, any capitalization, so they don't hit longer words that
// happen to contain them (e.g. "style" must not block the artist Max Styler).
const blockedArtists = ['guu'];
// '4k': fan recordings re-uploaded "in 4K" (whole word, so "24K" / "14k gold" aren't hit)
// 'ufo': only as a word, since it's inside names like "Dufour"
const blockedWholeWords = ['style', 'styles', '4k', 'ufo'];

// Channels whose uploads are never real DJ sets. Matched on the channel name, any
// capitalization, with "&" treated as "and".
const blockedChannels = [
  'youtube movies and tv shows',
  // posts his own sets with the headliner's name in the title ("Joris Voorn at Hï Ibiza
  // Fisher 2023" was his set before FISHER, and showed up on FISHER's page)
  'joris voorn',
  // re-uploads BBC Radio 1 Essential Mixes (97 of its 400 newest uploads), so a 2013 Disclosure
  // mix showed up on Disclosure's page
  'driving music',
];
const normalizeChannel = (name) =>
  (name || '').toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
const isBlockedChannel = (channelTitle) =>
  blockedChannels.includes(normalizeChannel(channelTitle));
const wholeWordPattern = (words) =>
  new RegExp(`(^|[^a-z0-9])(${words.join('|')})(?=$|[^a-z0-9])`, 'i');
const blockedArtistPattern = wholeWordPattern(blockedArtists);
const blockedWordPattern = wholeWordPattern(blockedWholeWords);
// '4k' is fine on listed / official channels ("Live at Lost Paradise 2024 [Full Set 4K]")
const blockedWordPatternTrusted = wholeWordPattern(blockedWholeWords.filter((w) => w !== '4k'));

// Emoji anywhere in the title (mostly fan / AI "style" compilations): pictographs,
// faces, flags, symbols & dingbats, and the emoji presentation selector (e.g. ☀️)
const emojiPattern = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;

const setKeywords = [
    '@',
  'live',
  'set',
  'dj',
  'boiler room',
  'cercle',
  'essential mix',
  'festival',
  'mix',
  'b2b',
  'tomorrowland',
  'edc',
  'coachella',
  'ultra',
  'kindred', // their titles are just "ARTIST | Kindred Radio (24.11.26)"
  'concert',
  'performance',
  'closing set',
  'opening set',
  'club',
  'mirage',
  'greenvalley',
  'culture shock',
  'live at',
  'main stage',
  'afterparty',
  'burning man',
  'fabric',
  'mixmag',
  'live mix',
  'club space',
  'ushuaïa',
  'paralelo',
  'sunwaves',
];

// Set words that only count as whole words. "at" used to count inside any word, so junk like
// "extr-at-errestrial" passed, while real HÖR sets only passed when the artist's name happened
// to contain it ("K-at-aya | HÖR"). Festival / label names are here so their usual titles
// ("Artist | HÖR - November 28 / 2026") pass on their own.
const setWholeWords = [
  'at',
  'hör',
  'hor berlin',
  'elrow',
  'circoloco',
  'dc-10',
  'dc10',
  'defected',
  'dirtybird',
  'ministry of sound',
  'creamfields',
  'lollapalooza',
  'breakaway',
  'movement',
  'beatport',
  'dj mag',
  'amsterdam dance event',
  'ade',
  'raw cuts',
  'selected sessions',
  'glitch festival',
  'glitch melbourne',
];
const setWholeWordPattern = new RegExp(
  `(^|[^a-z0-9\u00c0-\u024f])(${setWholeWords
    .map((w) => w.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&'))
    .join('|')})(?=$|[^a-z0-9\u00c0-\u024f])`,
  'i'
);

// officialChannel: posted on the DJ's own channel, so the name checks are skipped
// allowPlus: posted on a festival / label channel or any DJ's official channel (checked by
//   channel id), so a "+" or "4K" in the title is fine
// commonName: the DJ's name must stand alone in the title (see standaloneNamePattern)
// "VEE | Opening for GUDFELLA", "Point.Reyes ... | Opening for Kettama", "Live set for Matroda":
// a set by someone else, where the DJ is only who they opened for
const OPENER_BEFORE_NAME =
  /(?:\b(?:opening|opener|support|supporting|direct support|warm[\s-]?up)\s+(?:act\s+|set\s+)?(?:for\s+)?|\b(?:live\s+)?set\s+for\s+)$/i;
export const isOpenerFor = (title, djName) => {
  const name = (djName || '').trim().toLowerCase();
  if (!name) return false;
  const lower = (title || '').toLowerCase();
  for (let i = lower.indexOf(name); i >= 0; i = lower.indexOf(name, i + 1)) {
    if (OPENER_BEFORE_NAME.test(lower.slice(Math.max(0, i - 40), i))) return true;
  }
  return false;
};

export const isLikelySet = (
  title,
  channelTitle,
  djName,
  { officialChannel = false, commonName = false, allowPlus = false } = {}
) => {
  const lowerTitle = (title || '').toLowerCase();

  const hasDJName = officialChannel || mentionsDJ(title, channelTitle, djName, commonName);
  const hasSetKeyword =
    setKeywords.some((k) => lowerTitle.includes(k)) || setWholeWordPattern.test(title || '');
  const hasPlus = !allowPlus && plusSigns.some((p) => lowerTitle.includes(p));
  const hasBlacklisted =
    blacklist.some(b => lowerTitle.includes(b)) ||
    (allowPlus ? blockedWordPatternTrusted : blockedWordPattern).test(title || '');
  const hasBlockedArtist = blockedArtistPattern.test(title || '');
  const hasEmoji = emojiPattern.test(title || '');
  const hasArtistList = listsTooManyArtists(title, djName);
  const fromBlockedChannel = isBlockedChannel(channelTitle);
  const opener = isOpenerFor(title, djName);

  if (fromBlockedChannel) console.log('!! Skipped (blocked channel):', channelTitle, '-', title);
  else if (!hasDJName) console.log('!! Skipped (no DJ name):', title);
  else if (!hasSetKeyword) console.log('!! Skipped (no keyword):', title);
  else if (hasBlacklisted) console.log('!! Skipped (blacklisted):', title);
  else if (hasPlus) console.log('!! Skipped (plus sign):', title);
  else if (hasBlockedArtist) console.log('!! Skipped (blocked artist):', title);
  else if (hasEmoji) console.log('!! Skipped (emoji in title):', title);
  else if (hasArtistList) console.log('!! Skipped (lists 3+ artists):', title);
  else if (opener) console.log('!! Skipped (opening set for the DJ):', title);

  return (
    !fromBlockedChannel &&
    hasDJName &&
    hasSetKeyword &&
    !hasBlacklisted &&
    !hasPlus &&
    !hasBlockedArtist &&
    !hasEmoji &&
    !hasArtistList &&
    !opener
  );
};
