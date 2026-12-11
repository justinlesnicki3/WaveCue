# WaveCue — notes for Claude

Shared notes for every Claude session on this project (desktop, laptop, any conversation).
**Read this first. Keep it current:** when you finish something that changes the state below,
update "Current state" (and the date), and commit it with the work.

## How Justin likes to work
- **Sync first.** Start every session with `git pull --ff-only` on `main`. Several
  conversations on different computers work on this repo, and GitHub is the only thing they share.
- **One branch per feature.** Commit on the branch. **Merge into `main` and push only when
  Justin approves.** Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Never run `eas update`, `eas build` or `eas submit` yourself.** Give Justin the command. For
  `eas update`, make sure the folder is on `main`, clean and pushed first: it publishes
  whatever is checked out.
- **Supabase SQL:** write it to `supabase/sql/<name>.sql` (safe to run twice) and have Justin
  run it in the Supabase SQL Editor. The CLI's `db query` is blocked for us (permission error).
- **Test before reporting.** Use the Android emulator (Expo Go) or Justin's iPhone
  ("WaveCue Dev"). Don't claim something works on iPhone if you only saw it on Android.
- **Plain language.** Justin isn't a developer. Explain what changed and what he'll see,
  not code. He prefers fast turnaround with few check-in rounds.
- **Copy:** changing a clip's start / end is called **"Adjust Time"**, never "Edit".
- **Past sets / New Sets: official uploads only.** No fan reposts or opening sets. Before
  counting a wider search as better, check *who posted* the new results, and ask before widening.

## Stack
Expo SDK 54, React Native 0.81, Supabase (auth, Postgres, Edge Functions), YouTube Data API,
react-native-youtube-iframe, Reanimated 4 + gesture-handler. The app's code is plain JS.
Project folder: `dj-set-tracker/dj-set-tracker` (the parent folder also has a package.json; run
Expo from **this** inner folder).

## Running and testing
- `npx expo start -c` (Metro on :8081; the desktop's address is 192.168.3.67).
- **Android emulator:** AVD `Medium_Phone_API_36.0`, in Expo Go at `exp://192.168.3.67:8081`.
  Test by tapping on text from `adb exec-out uiautomator dump`, not by fixed coordinates.
  Restart Expo Go before checks.
- **iPhone: "WaveCue Dev"** (development build, `eas build --profile development --platform ios`).
  - It's a separate app next to the real WaveCue: `app.config.js` gives it bundle id
    `com.justinlesn.wavecue.dev` when `APP_VARIANT=development`.
  - Connect with *Enter URL manually* → `http://192.168.3.67:8081`; the QR code doesn't work.
  - Only adding a native package needs a new WaveCue Dev build.
- Expo Go on iOS only runs the newest SDK, so iPhone testing needs WaveCue Dev.

## Releases
- **TestFlight build 5** (Dec 6) is current: runtimeVersion **1.2.0**. `eas update --channel
  production` only reaches build 5 and later. Build 4 (runtime 1.1.0) gets no more updates.
- Any new native module, or a change to native settings in app.json, needs a new build **and** a
  `runtimeVersion` bump.
- Each new build has to be added to the friend's TestFlight group in App Store Connect.
- **Apple deadline:** from **April 2027**, uploads need the iOS 27 SDK / Xcode 27, so the Expo
  SDK 54 upgrade must happen before then. Do it one SDK version at a time; watch the YouTube
  player, Reanimated and notifications.

## Rules that are easy to break
- **YouTube embed rules:** nothing may cover the player while it's visible; it must be ≥200×200.
  Menus and panels stay off the video and off the mini player (`miniRectRef`, `pb.slot`).
  Full-screen sheets pause the clip first.
- **Images:** a bundled `require()` photo must have an explicit size (`width/height: '100%'`, or
  `imageStyle` on ImageBackground). `absoluteFill` alone lets it keep its natural size, which
  shows a zoomed-in corner.
- **Bash heredocs strip backslashes.** Write regex code with the Write/Edit tools, then check
  for control characters.
- Wheels (`components/TimeWheel.js`) catch vertical drags; screens turn off their ScrollView
  while a finger is on a wheel box (`onTouchActive`).
- **Never commit secrets.** `.env`, and `supabase/sql/*.local.sql` (cron secret) are gitignored.

## Map
- `AppContext.js`: user data (playlists, clips, follows, New Sets cache in AsyncStorage)
- `context/ClipPlaybackContext.js` + `components/ClipPlayerOverlay.js`: the one app-wide YouTube
  player (full size or mini), queue, loop / shuffle, live Adjust Time drafts (`editDraft`)
- `screens/ClipPlayerScreen.js`: clip player, ⋯ menu, Adjust Time panel
  (`components/EditTimesPanel.js`)
- `screens/AdjustTimeScreen.js`: Adjust Time from a playlist's ⋯ menu (wheels only, nothing
  plays)
- `screens/PlaylistDetailScreen.js` + `components/ClipMenu.js`: playlist clips and their ⋯ menu
- `components/QueueSwipeRow.js` (Dec 11): swipe a clip row right for Play Next / Add to Queue
  (playlists, All Clips, Shared Clips); in playlists, swipe left is still Delete. Whole sets
  can't be queued yet (the queue only plays clips).
- **Library tab** (`screens/LibraryScreen.js`, Dec 11; replaced the My Clips + Library tabs): a
  menu with Playlists (`MyLeaksScreen`), Saved Sets (`DJLibraryScreen`), All Clips
  (`AllClipsScreen`), Shared Clips (`SharedClipsScreen`), all in a stack inside the tab
  (`LibraryStackScreen` in App.js), plus Recently Played cards (`services/recentlyPlayed.js`,
  on the phone only, per user). Shared Clips reads your own `shared_clips` rows (`supabase/sql/shared-clips-mine.sql`, run).
  Copy: "Save to Library" (was "Save to My Clips").
- `services/youtube.js`: the app's own YouTube searches (now only a fallback for New Sets, plus
  past sets on DJ pages); `supabase/functions/_shared/setFilters.js`: shared set filters (used by
  the app and the server)
- **New Sets cache:**
  - `supabase/functions/refresh-new-sets` (`finder.js` + `index.js`) fills the `new_sets` table:
    - cron every 2 h at :20: own + festival channels (last 3 days)
    - a search per DJ every 6 h
    - the full 45 days the first time a DJ is seen
    - same rules as the app, with official uploads only for search results
  - The app reads the table (`AppContext.refreshTrackedDJs`). Following a DJ calls the function
    with the user's token to look that DJ up right away.
  - If the table can't be reached, it falls back to phone searches.
  - SQL: `supabase/sql/new-sets-cache.sql` and `schedule-refresh-new-sets.sql` (both run).
- `services/shareService.js` + `components/SharedClipLinks.js`: clip sharing
- `services/notificationService.js`: new-set alerts
- `services/haptics.js`: wheel ticks; safe in builds without expo-haptics
- `supabase/functions/notify-new-sets`: real alerts, cron every 30 min. `score-sets-trial` is
  a no-alerts trial, cron at 10 past every 6 h. Both are guarded by an `x-cron-secret` header.
  Deploy with `supabase functions deploy <fn> --project-ref wmjethmwwuqdgalnpbyj --use-api`.
- `website/`: wavecueapp.com on Netlify (see below). `/privacy`, `/terms`, `/support` are
  plain pages in `website/public/<name>/index.html`; the app links to them from
  `config/links.js` (Settings → About, and the Sign up screen).
- **Account deletion** (Apple 5.1.1(v)): Settings → Delete account (two confirmations) calls
  `supabase/functions/delete-account` with the user's token. It deletes their `shared_clips`,
  then the auth user; every other user table cascades from `auth.users`. A new table with a
  `user_id` must also cascade, or be cleared in that function.

## Clip sharing and wavecueapp.com
- Share makes `https://wavecueapp.com/c/<code>`. The row is in `shared_clips`; anyone can read
  a clip only through `get_shared_clip(code)` (`supabase/sql/shared-clips.sql`). The test code
  is `TnbRs2cM`.
- Netlify project **wavecue**, connected to GitHub `main`:
  - base directory `website`, no build command, publish `public`, visibility Public
  - pushing to `main` redeploys it
  - Netlify's AI agent panel can hold unmerged changes: don't publish them
- DNS stays at Squarespace (email is Google Workspace): A `@` → 75.2.60.5 and CNAME `www` →
  wavecue.netlify.app. **Keep the MX / SPF / DKIM records.**
- `apple-app-site-association` lists `QKDA7787TN.com.justinlesn.wavecue` for `/c/*`; Apple's
  CDN has it. Android `assetlinks.json` isn't done yet (needs the signing key's SHA-256).

## Current state (2026-12-11)
- `main` is up to date with everything above, including the laptop's Dec 7 work:
  - Rename in the clip ⋯ menus (`components/RenameClipModal.js`)
  - drag-to-close on the playlist panel
  - iMessage share fix and in-app-browser hints on the share page
- **Alert trial: stopped (Dec 9)** with `cron.unschedule('score-sets-trial')`. In 11 days it
  found nothing worth an extra alert, and it was the biggest user of YouTube searches. Its
  tables are kept.
- **YouTube daily search cap:** it ran out on Dec 6 (heavy testing + the trial). Phones
  searching New Sets doesn't scale, which is why the New Sets cache exists.
- **New Sets cache (Dec 9):**
  - The server side is live and scheduled.
  - The app side is on branch `new-sets-cache-app`, which reads the table. Its effect reaches
    build 5+ by `eas update`.
  - Build 4 still searches from the phone.
- **App Store readiness (Dec 10), on main:** in-app account deletion (tested on WaveCue Dev:
  the account and all its rows were removed), privacy / terms / support pages, links in
  Settings and Sign up. The `delete-account` function is deployed. Support email:
  `support@wavecueapp.com` (exists). Reaches build 5 by `eas update`.
  - Still to do for review: a demo account in the App Review notes, the App Privacy form,
    iPad (supportsTablet is on).
- **Library tab (Dec 11):** merged into main (Justin approved). Tabs are
  now Search, My DJs, New Sets, Library. `supabase/sql/shared-clips-mine.sql` was run (Dec 11).
  Justin saw it on WaveCue Dev with the original DJ photos. No native changes: reaches build 5 by `eas update`.
- **New Sets plus / Dismiss (Dec 11):** merged into main (Justin approved).
  Cards have a plus to save (animation, then a down arrow that flips up when open); tapping a card opens View in
  YouTube / Create a clip / Dismiss; swiping a card left works like Apple Music (`components/SwipeToDismiss.js`: a gentle swipe shows a purple-blue Dismiss button, a long or fast swipe dismisses). Dismiss hides the set for that user (`dismissed_sets`,
  `supabase/sql/dismissed-sets.sql`, run Dec 11) and doesn't unsave it. No native changes.
- **Swipe to queue (Dec 11):** swipe a clip right for Play Next / Add to Queue (playlists,
  All Clips, Shared Clips). Merged into main together with New Sets (Justin approved).
- **Testing:** Justin wants ONE Expo server, on 8081, from the regular folder on `main`. No
  second ports, no side worktrees or test branches.
- **Backlog:**
  - "X at <venue> <DJ>" title false matches
  - SIDEPIECE junk
  - past sets on DJ pages from the server too (the next step for search quota)
  - swipe between clips
  - Android link verification
