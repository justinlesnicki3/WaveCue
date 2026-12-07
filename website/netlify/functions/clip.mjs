// The page for a shared clip link, https://wavecueapp.com/c/<code>.
// People with WaveCue on their iPhone never see it: the link opens the app instead (Apple
// checks /.well-known/apple-app-site-association). Everyone else gets this page: the clip's
// title, set and times, "Watch on YouTube" from the clip's start, and "Open in WaveCue".
// It also gives Messages / WhatsApp a rich preview (thumbnail + title) of the link.
//
// The clip is read with Supabase's public key through get_shared_clip(code), which only
// returns the one clip whose code is asked for (see supabase/sql/shared-clips.sql). The key is
// the same public one that's inside the app; it can't read or change anything else.
const SUPABASE_URL = 'https://wmjethmwwuqdgalnpbyj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtamV0aG13d3VxZGdhbG5wYnlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTg5OTg3MDQsImV4cCI6MjA3NDU3NDcwNH0.B9-oz5erCRtdVWY8VH7Ip3d_4zbW-m4vEYW-zuSSsW8';

export const config = { path: '/c/:code' };

const CODE = /^[A-Za-z0-9]{6,16}$/;

function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// 76 -> "1:16", 4485 -> "1:14:45"
function clock(total) {
  const sec = Math.max(0, Math.floor(Number(total) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

async function loadClip(code) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_shared_clip`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

// "Open in WaveCue" uses the app's own link (wavecue://c/<code>). The browsers inside
// Snapchat, Instagram, TikTok, Facebook etc. silently block those, so the button did
// nothing there. In those browsers the tap shows how to open the page in Safari / Chrome
// instead (from there the link opens the app). Anywhere else, if the app didn't open
// (not installed), the tap says so instead of doing nothing.
const OPEN_SCRIPT = `
(function () {
  var btn = document.getElementById('open');
  var help = document.getElementById('help');
  if (!btn || !help) return;
  var ua = navigator.userAgent || '';
  var inApp = /Snapchat|Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest/i.test(ua);
  var android = /Android/i.test(ua);
  var appName = /Snapchat/i.test(ua) ? 'Snapchat' : /Instagram/i.test(ua) ? 'Instagram' : /TikTok|musical_ly|Bytedance/i.test(ua) ? 'TikTok' : 'This app';
  function show(text, warn) { help.textContent = text; help.className = warn ? 'help warn' : 'help'; help.hidden = false; }
  btn.addEventListener('click', function (e) {
    if (inApp) {
      e.preventDefault();
      show(appName + " can't open WaveCue from here. Tap \u2022\u2022\u2022 at the top and choose Open in " +
        (android ? 'Chrome' : 'Safari') + ' (or Open in Browser), then tap Open in WaveCue again.', true);
      return;
    }
    var left = false;
    function gone() { left = true; }
    document.addEventListener('visibilitychange', function () { if (document.hidden) gone(); }, { once: true });
    window.addEventListener('pagehide', gone, { once: true });
    window.addEventListener('blur', gone, { once: true });
    setTimeout(function () {
      if (!left && !document.hidden) show("WaveCue didn't open. It may not be on this phone yet. You can still watch the clip on YouTube.");
    }, 1800);
  });
})();
`;

function page({ title, description, image, url, body, status = 200 }) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:site_name" content="WaveCue">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.png">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0e0e12; color: #fff;
         font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
         display: flex; align-items: center; justify-content: center; padding: 24px; }
  .card { width: 100%; max-width: 440px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; color: #c9c9d4; font-weight: 700; }
  .brand img { width: 32px; height: 32px; border-radius: 8px; }
  .thumb { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 14px; background: #1b1b22; display: block; }
  h1 { font-size: 26px; margin: 18px 0 4px; line-height: 1.2; }
  .set { color: #c9c9d4; margin: 0 0 12px; }
  .times { display: inline-block; padding: 5px 12px; border-radius: 14px; background: rgba(255,255,255,0.12); font-weight: 600; font-variant-numeric: tabular-nums; }
  .buttons { display: grid; gap: 10px; margin-top: 22px; }
  a.btn { display: block; text-align: center; text-decoration: none; padding: 14px; border-radius: 12px; font-weight: 700; font-size: 16px; }
  .primary { background: linear-gradient(135deg, #33498e, #5a74e0); color: #fff; }
  .secondary { background: #1b1b22; color: #fff; border: 1px solid #2c2c36; }
  .help { color: #e6e6ee; background: #1b1b22; border: 1px solid #2c2c36; border-radius: 12px; padding: 12px 14px; font-size: 14px; line-height: 1.5; margin: 12px 0 0; }
  .help.warn { background: #ffe1e1; border-color: #ff9c9c; color: #7a0f0f; font-weight: 600; }
  .note { color: #8a8a96; font-size: 13px; text-align: center; margin-top: 18px; line-height: 1.5; }
</style>
</head>
<body>
<main class="card">
  <div class="brand"><img src="/icon.png" alt="">WaveCue</div>
  ${body}
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
  });
}

export default async (req, context) => {
  const code = context.params?.code ?? '';
  const url = `https://wavecueapp.com/c/${code}`;
  const missing = (why) =>
    page({
      title: 'WaveCue',
      description: 'Clips from the best DJ sets.',
      url,
      status: 404,
      body: `<h1>Clip not found</h1><p class="set">${esc(why)}</p>`,
    });

  if (!CODE.test(code)) return missing("This link doesn't look right.");

  let clip;
  try {
    clip = await loadClip(code);
  } catch {
    return page({
      title: 'WaveCue',
      description: 'Clips from the best DJ sets.',
      url,
      status: 502,
      body: `<h1>Something went wrong</h1><p class="set">Please try the link again in a moment.</p>`,
    });
  }
  if (!clip) return missing("This shared clip link doesn't work anymore.");

  const times = `${clock(clip.start_sec)} – ${clock(clip.end_sec)}`;
  const length = clip.end_sec - clip.start_sec;
  const thumb = `https://img.youtube.com/vi/${encodeURIComponent(clip.video_id)}/hqdefault.jpg`;
  const youtube = `https://www.youtube.com/watch?v=${encodeURIComponent(clip.video_id)}&t=${Math.floor(clip.start_sec)}s`;
  const title = `${clip.title} · WaveCue clip`;
  const description = `${clip.dj_set_title ? `${clip.dj_set_title} · ` : ''}${times} (${clock(length)})`;

  return page({
    title,
    description,
    image: thumb,
    url,
    body: `
  <img class="thumb" src="${esc(thumb)}" alt="">
  <h1>${esc(clip.title)}</h1>
  ${clip.dj_set_title ? `<p class="set">${esc(clip.dj_set_title)}</p>` : ''}
  <span class="times">${esc(times)}</span>
  <div class="buttons">
    <a class="btn primary" id="open" href="wavecue://c/${esc(code)}">Open in WaveCue</a>
    <a class="btn secondary" href="${esc(youtube)}">Watch on YouTube from ${esc(clock(clip.start_sec))}</a>
  </div>
  <p class="help" id="help" hidden></p>
  <p class="note">WaveCue saves your favorite moments from DJ sets.<br>Coming soon to the App Store.</p>
  <script>${OPEN_SCRIPT}</script>`,
  });
};
