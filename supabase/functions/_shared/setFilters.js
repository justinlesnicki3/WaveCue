// Shared "is this a real DJ set?" rules, used by both the app (services/youtube.js) and the
// server that sends new-set notifications (supabase/functions/notify-new-sets). Keep this
// file free of imports so it runs in React Native and in Deno alike.

// Live right now, or scheduled to go live. Recordings of past livestreams are fine:
// plenty of real sets are streamed live by the venue/festival channel first.
export const isLiveOrUpcoming = video => {
  const status = video.snippet?.liveBroadcastContent;
  return status === 'live' || status === 'upcoming';
};

// Regex that finds a DJ name as a whole name inside a title, any capitalization
export const nameInTitlePattern = (name) => {
  const escaped = (name || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i');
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
  'ufo',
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
  '+', // fan-made mashups ("Artist A + Artist B")
  '＋', // full-width plus, same thing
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
const blockedWholeWords = ['style', 'styles', '4k'];

// Channels whose uploads are never real DJ sets. Matched on the channel name, any
// capitalization, with "&" treated as "and".
const blockedChannels = ['youtube movies and tv shows'];
const normalizeChannel = (name) =>
  (name || '').toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
const isBlockedChannel = (channelTitle) =>
  blockedChannels.includes(normalizeChannel(channelTitle));
const wholeWordPattern = (words) =>
  new RegExp(`(^|[^a-z0-9])(${words.join('|')})(?=$|[^a-z0-9])`, 'i');
const blockedArtistPattern = wholeWordPattern(blockedArtists);
const blockedWordPattern = wholeWordPattern(blockedWholeWords);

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
  'at',
];

export const isLikelySet = (title, channelTitle, djName, { officialChannel = false } = {}) => {
  const lowerTitle = (title || '').toLowerCase();
  const lowerChannel = (channelTitle || '').toLowerCase();
  const lowerDJName = (djName || '').toLowerCase();

  const hasDJName =
    officialChannel || lowerTitle.includes(lowerDJName) || lowerChannel.includes(lowerDJName);
  const hasSetKeyword = setKeywords.some(k => lowerTitle.includes(k));
  const hasBlacklisted =
    blacklist.some(b => lowerTitle.includes(b)) || blockedWordPattern.test(title || '');
  const hasBlockedArtist = blockedArtistPattern.test(title || '');
  const hasEmoji = emojiPattern.test(title || '');
  const hasArtistList = listsTooManyArtists(title, djName);
  const fromBlockedChannel = isBlockedChannel(channelTitle);

  if (fromBlockedChannel) console.log('!! Skipped (blocked channel):', channelTitle, '-', title);
  else if (!hasDJName) console.log('!! Skipped (no DJ name):', title);
  else if (!hasSetKeyword) console.log('!! Skipped (no keyword):', title);
  else if (hasBlacklisted) console.log('!! Skipped (blacklisted):', title);
  else if (hasBlockedArtist) console.log('!! Skipped (blocked artist):', title);
  else if (hasEmoji) console.log('!! Skipped (emoji in title):', title);
  else if (hasArtistList) console.log('!! Skipped (lists 3+ artists):', title);

  return (
    !fromBlockedChannel &&
    hasDJName &&
    hasSetKeyword &&
    !hasBlacklisted &&
    !hasBlockedArtist &&
    !hasEmoji &&
    !hasArtistList
  );
};
