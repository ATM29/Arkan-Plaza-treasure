## Crew ↔ host chat

Production migration `20261226161257 crew_chat` is applied and enabled. The site
release is being published; final verification is recorded on the release pull
request. No reset. Refresh all player and host tabs after release.

- Open **Crew chat** on `/play`. Teammates share their crew's conversation with
  the hosts. On `/host`, unlock with the normal host PIN, open Crew chat and
  select either crew to read/reply. No new accounts or app are required.
- Text only, 1–1000 Unicode characters, named roster labels where available,
  timestamps, per-browser unread dots, history pagination and English/Arabic UI.
  Crew drafts survive closing/reloading; an unconfirmed send retries the same
  message ID so a lost acknowledgement does not duplicate it. No automatic sends.
- Visible-page polling every **3 seconds**. Reconnect/return refreshes the chat;
  no push notification, background-delivery guarantee, typing status, attachment,
  read receipt to other people, or automatic message translation. New messages
  do not scroll away from history being read. Chat works during host pauses,
  breaks, before the start and after finishing, without leaving the game page.
- Existing proof inputs, captured media, story/workshop clocks, scoring, crew
  progress, roster and routes are not modified by opening/sending chat.
- **Privacy boundary:** this is the existing trusted-event model with self-chosen
  crews, not authenticated accounts. A participant who chooses another crew can
  enter that crew's conversation; roster names are not verified identities.
  Use it only for game coordination, never confidential or sensitive information.
  No public all-crews room. Browser roles cannot select/insert/update/delete the
  chat tables directly: RPC reads/writes are scoped to a random browser session.
  Host chat grants verify the entered PIN on the server rather than trusting the
  host UI flag. The existing event PIN model is not upgraded into account security.
- Sessions last 7 days; only hashes of random session tokens are stored in the
  database. Crew tokens/drafts/read cursors stay on that browser; host chat tokens
  stay in memory and are dropped when controls lock. Clear local site data when
  reusing a shared phone. Locking the host also clears its displayed transcript.
- Maximum 15 new messages/session/minute; retrying a saved message does not count
  again. Host chat-session unlocks have a 20-attempt/minute shared throttle.
  Chat history is retained across game resets; there is no new delete/reset action.

### Chat rollout (no reset)

1. Apply **only** `migrations/20261124_crew_chat.sql` after the current active-crew
   migrations. It adds sessions/messages and guarded RPCs, with
   `crew_chat_enabled=true` by default. Never replay the full schema in production.
2. Deploy the static assets and refresh all player/host tabs. Existing deployed
   clients are unaffected by applying the migration first. Without the migration/
   flag, the new client hides chat and all existing game controls keep working.
3. Verify a crew send/host reply using explicit event participants, not fabricated
   production test players. Keep deployment verification read-only unless agreed.
4. Set `crew_chat_enabled=false` to stop chat reads/writes. Reapplying the migration
   preserves a deliberately disabled flag and all messages. No gameplay reset.

Tests: `tests/crew-chat-content.cjs`, `tests/crew-chat-database.cjs`,
`tests/crew-chat-browser.cjs`; all offline/local. See TEST-REPORT.md.

---

## PetsOffice replaces the fountain clue

Venue ID **1** now points to **PetsOffice — Arkan Plaza**, with a new English /
Arabic riddle, hint and complete-name aliases. Same letter **G**, tiers, route
positions and points; no migration or reset. Completed stops stay completed.
Existing archived dare requirements and original legacy proofs are preserved;
only the current fountain-named photo title becomes Christmas Celebrity Freeze.
New proof is taken outside PetsOffice with the crew, never with real animals or
staff. Do not rejudge historical fountain proof as if it were taken at PetsOffice.
The finale remains at the **Christmas tree**, not at the shop or fountain.
Refresh all phones together after deploying this content update. The final
production verification is recorded on the release pull request.

# Christmas at Arkan — Santa’s Missing Goblet 🎄

A phone-first Christmas treasure hunt at **Arkan Plaza**: 12 venue riddles, tiered Christmas performance dares, two festive crews, an Elf Workshop Challenge and a Christmas tree finale. No printed materials are required for players.

## Stay-in-tab penalty

Production database migration `20261226151551 tab_away_penalties` is applied and
enabled. The site release is being published; final verification is recorded on
the release pull request. Refresh all player/host tabs after release. No reset.

During active play, each participant browser gets **3 seconds of grace per
absence**, then the crew loses **5 points per additional full second**. Examples:
3.9 seconds = 0; 4 seconds = −5; 5 seconds = −10; 10 seconds = −35. Two teammates
away for 5 seconds each cost their crew 20 points. Scores may go below zero.

- Uses Page Visibility and page lifecycle events, **not blur**: typing, browser
  chrome focus or the keyboard alone do not trigger it. Screen locks and app
  switches may count as leaving. Tell everyone before play and prioritize safety.
- Required capture/selection launched through the game's photo/video/mission/
  broadcast file controls is exempt, including cancellation. No permanent camera
  exemption or arbitrary exemption button. Leaving again afterward counts normally.
- Host pages, pre-start/story, Act I break, broadcast pause and finished crews do
  not accrue new penalties. An interval spanning a changed break/broadcast phase
  is conservatively waived in full rather than charging uncertain paused time.
- Each browser profile gets an anonymous device ID; the audit links a named player ID
  when available (never embeds user-provided names in score labels). No other app names, visited URLs, camera data or keystrokes are
  collected. This cannot identify people who never open the game, or distinguish
  multiple people sharing one browser profile. Avoid sharing one profile to play
  as separate people.
- Another visible game tab on the same profile prevents duplicate-tab penalties;
  server overlap checks and unique event IDs prevent repeat deductions.
- Hidden-page timers are unreliable on phones. The absence is saved locally and
  **one aggregated deduction** is posted on return/reconnect, not a guaranteed
  live second-by-second feed. Offline retry/reload/reopen keeps the same event ID.
  A browser killed before delivering a departure event, storage clearing, or a
  player who never returns cannot be reliably detected. Blocked storage supports
  current-page reporting but cannot preserve it through browser termination.
- The rule/warnings are bilingual. Host can correct calls, battery/safety issues or
  false positives with existing Quick points; there is no new tracking permission.

Apply only `migrations/20261124_tab_away_penalties.sql` **after** the current
broadcast-video and two-team migrations, then deploy the clients and refresh all
phones together. The setting `tab_away_penalty_enabled=true` enables monitoring;
without it, clients stay inactive. Setting it false disables future reports. The
migration preserves a deliberately disabled setting on replay, and never changes
existing scores, roster, proofs or media. No reset is needed. Do not replay old
schema definitions on a running event.

`tab_away_events` is a browser-read-only audit ledger; only the RPC calculates and
writes deductions. It retains past reports across resets, while the ordinary
score reset still clears penalties from scores. Old queued reports cannot charge
a different hunt timestamp. This remains the existing **trusted-event** model:
browser-reported visibility/duration is not authenticated anti-cheat proof, and
it cannot make app switching or Googling impossible. No covert monitoring.

Tests: `node tests/tab-away-client.cjs`, `node tests/tab-away-database.cjs` and
`node tests/tab-away-browser.cjs`; see TEST-REPORT.md. All isolated/local only.

## Latest clue and venue refresh

Production database upgrade: `20261226141718 broadcast_video_timer` is applied;
site release is being published. No reset is needed. Refresh all phone tabs after
the release.

All twelve active riddles are now indirect wordplay/observation clues. Snowflake
hints provide a second nudge rather than a first letter/length giveaway. Enter a
venue name: arbitrary substrings and generic cuisine answers no longer count.
English accent/punctuation/spacing variants and authored Arabic spellings work.

**Granita replaces Caracas at venue ID 16**; Al Beiruti remains the sole Lebanese
stop. Existing routes, tiers, letters, scores and submissions are unchanged.
Confirm Granita's public frontage on the day (see VENUE-AUDIT). Existing stored
album snapshots remain historical; explain the switch to crews already playing.

Dares must be performed at the venue where the crew found that letter. The dare
screen and host review remind everyone to show the venue sign/frontage in proof,
from a permitted safe public spot. Arrange a host-approved safe equivalent if
access is blocked. Do not retroactively reject already-submitted Caracas proofs.
This is a visible rule/host check, not new GPS tracking or automated geofencing.

## Game-day links

- **Players:** https://arkanplaza.vercel.app/play
- **Hosts:** https://arkanplaza.vercel.app/host — existing PIN: `goblet`
- **Join a crew:** https://arkanplaza.vercel.app/join.html
- **Christmas memory album:** https://arkanplaza.vercel.app/album.html
- **Live scoreboard:** https://arkanplaza.vercel.app/scoreboard.html
- **Host guide, route and answer key (spoilers):** https://arkanplaza.vercel.app/arkan-treasure-hunt.html

`vercel.json` rewrites `/play`, `/host`, and their `.html` variants directly to the game without an address-bar redirect. `game.html?mode=play|host` remains compatible. Plain `game.html` retains legacy behavior. Player mode omits the Host tab; host mode selects the PIN-gated Host panel after choosing a crew.

## The Christmas story

A mischievous elf has hidden Santa’s Golden Goblet during a Christmas visit to Arkan. Recover twelve letters from the plaza, pass the Head Elf’s workshop test, and return to the Christmas tree to save the Christmas celebration.

The Christmas story, illustrated scenery, imaginary props and festive foods are make-believe; they do not claim that the real venues have Christmas menus or decorations. No purchases or shop participation are required.

### Goblet-only finale and prizes

The collected phrase is **GOLDEN GOBLET** (6 + 6 letters). The finale accepts
`golden goblet`, `The Golden Goblet`, or full Arabic aliases such as **الكاس الذهبي**.
No food is promised as a prize; the host will choose the replacement prize later.

### Twelve-stop route and mixed photo/video dares

- Act I: PetsOffice, Ladurée, Cima Arkan, Garnell, Crowne Plaza and Starbucks.
- Workshop after these six stops; Act II: Gigi, Al Beiruti, Specialty Būn on Market
  Street, Granita, Miss Li Lee’s and Koffee Kulture. Finale back at the Christmas tree.
- Canonical venue IDs remain **1, 2, 4, 5, 8, 9, 13, 14, 15, 16, 17, 18** to preserve
  historical proof/score identity. Player clue positions and puzzle slots are 1–12.
  Retired venues 3, 6, 7, 10, 11, 12 are not required; their earned points and
  pending host reviews remain available. They never add extra active letters.
- Each stop has three choices, with both photo and video options: 36 tasks total,
  18 photo tableaux and 18 timed videos. Every Cheeky task is a photo; Ridiculous
  tasks are 20-second videos; six Shameless tasks are elaborate photos and six
  are 30-second videos. The selected task clearly labels the proof needed.
- Photos show every checklist item together in one clear frame. No minimum
  duration applies. Videos retain their stated minimum. Capture controls,
  submission checks and server validation agree; choosing again before first
  submission clears the old captured proof. Choice stays locked across retries.
- Apply `migrations/20261124_twelve_stop_mixed_proofs.sql` after the existing
  difficulty and broadcast migrations, **before** deploying the matching client.
  It adds `dare_format_version` and updates the media guard only. Previously
  locked tasks keep their original video checklist via `data/dare-options-archive.json`;
  pre-difficulty legacy tasks retain photo/video allowance. No score reset, proof
  deletion or retroactive award. Never re-run an older guard migration afterward.
- Refresh every player, host and scoreboard tab together. Unsubmitted choices
  use the new tasks; old pending/denied proofs keep their task, level and attempts.
  Existing finishes and reserved Double tokens are not reset or reassigned.
  This is best rolled out between rounds, not halfway through an event.

Regression checks: `node tests/goblet-content.cjs`, `node tests/goblet-browser.cjs`,
`node tests/mixed-proofs-database.cjs` and `node tests/mixed-proofs-browser.cjs`.
All use local/mock backends; no live test participants or uploads are created.

## Two-crew rollout (not yet deployed)

The second crew is renamed in place (stable ID `crimson_cobras`); the archived
`violet_vultures` row is not reactivated. No players or progress move between IDs.

The active crews are **Snowflake Sleighs** (`sapphire_scarabs`) and
**Sugarplum Stars** (`crimson_cobras`). They keep their existing different
12-stop routes and shared start. Each still holds up to 10 players.

Apply `migrations/20261124_act_two_intermission.sql` and then
`migrations/20261124_two_christmas_teams.sql`, followed by
`migrations/20261124_sugarplum_stars.sql` **before deploying these clients**,
after the existing album and roster/prelude migrations. Fresh installations use
`schema.sql`, which seeds only these two current crews. Historical theme
migrations describe the former five-crew setup; always apply the new migration
last and do not reapply the older album/Act II definitions afterward.

The other three crews are archived via `teams.active=false`; their players,
progress, scores, finishes and saved album media are not deleted. Stale phones
cannot register or write gameplay for archived crews. The Join host roster keeps
archived members visible for deliberate reassignment to a current crew. Archived
media stays in existing albums; the active game picker/scoreboard show only the
two current crews. Automatic album publication and Act II launch readiness count
active crews only. Existing shared start, scores and progress are retained.

This is not a reset. If retiring crews have already finished, existing finish
orders/bonuses remain historical and are not renumbered or reawarded. An explicit
host reset still clears gameplay as described in its confirmation.

Checks: `node tests/two-teams-database.cjs`,
`node tests/two-teams-browser.cjs`, and `node tests/full-hunt-integration.cjs`
use isolated/mock backends only, never live participants.

## Christmas crews

| Crew | Color | Release | Free Snowflake hints |
|---|---|---|---|
| Snowflake Sleighs | Blue | T+0 minutes | 1 |
| Sugarplum Stars | Purple | T+0 minutes | 1 |

Names, mascots, festive guides and chants have changed. **Internal team IDs have deliberately not changed:** existing players, team selections, proof URLs, progress, scores remain valid. The theme update does not reset the game.

## Play and host flow

1. Players join a crew on `join.html`. Hosts review/move players and lock the roster before release.
2. Host opens `/host`, chooses a crew if prompted, unlocks the Host panel and taps **Play story, then start hunt**. Joined players on the Join page enter the story automatically. When the host narration ends, one shared clock starts and both crews unlock together on different clue paths.
3. Players follow their crew’s fixed venue order, solve each riddle, choose one of three dare difficulties, and upload the selected photo or video proof showing every requirement. Existing submitted proofs keep their original task/media rules.
4. Pending proofs wait for host review. Each dare has **one original attempt + two retries**. Approval awards dare points. Rejections require feedback. After the third rejection, that dare closes for **zero dare points** (no extra deduction), riddle points remain earned, its letter releases, and the team continues with other dares. Retakes and failed uploads do not consume chances. Uploaded media and review comments remain available.
5. After all 6 Act I clues are resolved, crews take an untimed break. The host launches the shared 20-second Act II film; then crews complete one of six Elf Workshop cards at the courtyard by Cima Arkan. The host witnesses physical tasks; accessible alternatives count equally.
6. After all 12 stops in their own route order, return to the Christmas tree and enter **golden goblet**. The host brings the trophy/prizes.

Scoring: Act I riddle +5 / chosen dare +5, +10 or +15; Act II riddle +8 / chosen dare +8, +13 or +18; workshop +10 (under-two-minute bonus +3), finish bonuses +10/+6/+3. Extra hints cost −2. ★ bonuses, optional Christmas twists and side quests are manually awarded by the host. Realtime updates have six-second polling as a fallback.

Walk in crowded areas and indoors; keep walkways clear. Do not enter restricted spaces, touch displays, or photograph anyone without consent. Every task can use imaginary props. Hosts should offer seated/no-contact alternatives and check venue access on the day.

## Files and deployment

This deployment is the static Supabase-backed phone game. The old Python API is retained in Git for history but excluded from Vercel by `.vercelignore`; it is not the active submission flow.

- `game.html`: phone game, mode selection, release clock, Christmas content, media capture, review and scoring.
- `join.html`, `scoreboard.html`, `index.html`: joining, shared board and landing page.
- `christmas.css`, `christmas-scene.svg`: shared festive palette and local, lightweight illustrated scene. No external image/font service is needed.
- `data/christmas-teams.json`: presentation metadata, preserving original team IDs.
- `schema.sql`: schema and Christmas crew seeds; `migrations/20261124_christmas_theme.sql` updates existing crew metadata only.
- `scripts/generate-guide.cjs`: generates the static host guide directly from game riddles, dares and workshop answers.
- `tests/christmas.cjs`: read-only local regression checks; no real submissions or resets.

Vercel uses the repository root, framework **Other**, static output (no build required). Deploy the current static files and rewrites together. Supabase project URL and public anon key are already configured in the client pages. Never put a Supabase service-role key in browser code.

For a fresh database use `schema.sql`. For the existing event apply only the Christmas metadata migration; it is idempotent and does not modify gameplay tables, settings or media. No schema/key changes are necessary for the theme.

### Local checks

```sh
node scripts/generate-guide.cjs       # after editing game content
node scripts/generate-guide.cjs --check
node tests/christmas.cjs
```

Open the production `/play` and `/host` URLs on two phones. Check the Christmas crew names, a riddle, a photo and iPhone video preview, pending/denied/approved proof states, workshop, and final phrase. Do not reset an event already in progress merely to test a cosmetic update.

## Privacy and access limitations

This remains a casual game for a trusted group, not a hardened authentication system. Crew selection is shared; the Host tab and PIN gate are client-side UI controls, not server-enforced role isolation. Database/storage permissions have not been changed by the Christmas theme. Anyone with access to the event can potentially read shared progress and proof media. Do not upload sensitive photos; get consent and delete event data when no longer needed. Stronger separation requires authenticated roles and server-enforced policies.

## Troubleshooting

- Old colors/copy: refresh the page after deployment and confirm everyone uses the production links above.
- No live updates: wait six seconds, check connectivity, then refresh.
- Video will not play inline: use **Open it** to launch the browser/system player. iPhone QuickTime, MP4 and WebM uploads retain the container/content-type fix.
- Still waiting: check whether the host started the hunt and whether the host has reviewed the proof.
- Host page shows crew choice first: select a crew, then open Host and enter the PIN.
- Missing or inaccessible venue: contact the host for a safe equivalent; do not enter restricted areas.

## Simultaneous start and two routes

`ROUTES` in `game.html` defines a fixed 12-venue permutation per crew. Both crews start at T+0; at every matching clue position they receive different venue riddles. The first six clues cover all Act I venues, followed by the shared Elf Workshop, then six Act II venues in different orders. The finale is shared at the Christmas tree. Teams moving at different speeds may cross paths; the routes reduce bunching, not guarantee isolation.

Progress remains keyed by team and venue ID, not clue position. Existing approved venues are skipped, pending/denied proofs remain attached to the right venue, and collected letters fill their original puzzle slots so GOLDEN GOBLET still reads correctly. The host panel and generated guide show both venue orders. Apply the mixed-proof guard migration; no reset is needed.

## Venue corrections

See [VENUE-AUDIT.md](VENUE-AUDIT.md) for the full source-backed historical venue review. Venue #9 is now Starbucks, #10 is Gourmet Egypt (replacing the removed arcade), and #15 is Specialty Būn on Market Street, not its cinema counter. Christmas riddles, dares, accepted answers and the generated host guide have been updated together. Canonical venue IDs and earned scores are retained; the current active subset is listed above. Existing records are retained and no live game data was reset. The host should verify public access on the event day.

## Simplified Elf Workshop cards

Cards 1, 3 and 5 are now prop-free: **The Missing Present Riddle** (phone answer), **Reindeer Ready Quiz** (five phone questions, need 4/5) and **Christmas Gift Mime** (15-second standing or seated team mime, host witnessed). Cards 2, 4 and 6 are unchanged. Cards 1 and 3 have their own question banks; their host answers are included in the generated guide. No scarf, ribbon, ball, stick, special clothing or parade space is required. Existing card IDs, progress, scoring and the two-minute speed-bonus rule are preserved.

## Points-based fun and dare chances

- **Highest total points wins**, including if a higher-scoring crew finishes later. Finish bonuses remain +10/+6/+3.
- **Santa’s Double:** one irreversible token per crew, committed on the riddle screen before revealing that dare. Double only the approved base dare points. It survives retries; a final failure loses it. No doubling of riddle, Nice List, mission or ★ bonus points.
- **Secret Christmas missions:** Christmas Album Cover, Santa’s Sales Pitch, Human Christmas Tree. Same three tasks for every crew. Phone photo/video upload, host acceptance/rejection, +3 once each (max +9). One original attempt + two retries per mission. Submit before the finale; pending reviews remain available afterward. Optional missions never block the hunt.
- **Nice List:** at canonical venues #2, #8, #14, each approved dare may earn +1 for each displayed criterion: every willing teammate has a role, a spoken/mimed Christmas gift, and an original crew phrase/gesture. Max +3 per designated dare, +9 total. Accessible participation counts equally. Host uses checkboxes when accepting proof.
- **Review:** original attempt + two retries per dare. A third rejection permanently closes that dare only; zero dare/Double/creativity points, no deduction of other earned points. The team still receives its puzzle letter and may complete all other dares, workshop and finale. Wrong riddle answers do not consume dare attempts.
- Base dare/Double/Nice List/mission points are inserted atomically by database review triggers. **Do not also award these using Quick points.** Other existing ★ extras stay manual.
- Apply `migrations/20261124_dare_chances_and_points.sql` before deploying this client. It adds columns, triggers and a missions table without resetting the roster, scores, proof URLs or progress. Legacy denied records count as one known rejection because earlier overwritten review counts are unavailable. Existing accepted proofs receive no retroactive awards.
- This is still a trusted-group game: the existing client-side host PIN is not server-enforced host authentication. The new database guards enforce transition/point consistency, not authenticated role separation. Refresh every host and player tab after updating; old clients must not be used to award dare points.

Additional isolated database tests (no Supabase connection):

```sh
npm install --prefix .cache @electric-sql/pglite --no-audit --no-fund
node tests/points-database.cjs
```

## Three dare difficulties at every venue

Every new stop offers **Cheeky / Ridiculous / Absolutely Shameless**: Act I +5/+10/+15, Act II +8/+13/+18. Riddles stay +5/+8. Teams choose **one scored dare per venue**; the first submitted proof locks that choice for the original attempt and both retries. No switching or stacking difficulty rewards. All 36 active challenges use prop-free, consent-based photo tableaux or timed video checklists. The host sees the chosen task, exact points, minimum duration and requirements next to Accept/Reject.

Santa’s Double doubles the chosen difficulty’s base dare points only (e.g. 18 → 36); Nice List, missions, riddle and ★ extras are not doubled. Final failure still earns zero dare points and releases the letter so other venues remain playable. Existing submitted/denied/approved/failed proofs keep their original task/value and media allowance; the upgrade never converts their task or awards retroactive bonuses.

All performances are for the crew’s own consenting participants and camera, at conversation volume. No staff/stranger involvement, purchases, climbing, lifting, touching displays or blocked paths. Seated performances, off-camera narration and playing multiple roles count equally. No pressure to perform embarrassing tasks.

Content source: `data/dare-options.json`. After editing, run `node scripts/generate-dares.cjs`, then `node scripts/generate-guide.cjs`. Apply `migrations/20261124_dare_difficulty_choices.sql` after the points/retries migration. Do not reset an existing game to apply it. Refresh all host/player tabs before play.

Difficulty-choice database regression: `node tests/dare-difficulty.cjs` (same local PGlite dependency; never connects to live Supabase).

## Santa’s Emergency Broadcast — video, task, timer

1. Add a video, short task, points and optional minutes in `/host`. **Save draft**.
2. **Broadcast & Pause Hunt** sends it to all crews and pauses normal play.
3. Each crew watches the video. Its shared server countdown starts at the native
   video **ended** event. Another crew can finish later and still gets its full
   duration. Teammates share the same deadline; replay/reload never resets it.
4. Send photo/video proof. There is **no decline button**. Approval scores once;
   each crew has its original attempt and two retries. No Double multiplier.
5. **Time up stops new submissions, not the window.** The window stays after
   submission, approval or expiry. Only the host’s **Resume hunt** releases play.
   Already-pending proof may still be reviewed after expiry/resume.

The host sees crew watch/timer status. If playback fails, show/read the complete
request to that crew, then use **Start crew timer after host briefing**. Agree a
safe/accessibility alternative when necessary; removing decline does not remove
consent or safety. A failed timer-start request offers a retry without dismissing
the window. Timers are per crew, not a global countdown starting at launch.

Apply `migrations/20261124_broadcast_video_timer.sql` after the existing broadcast,
active-crew and Sugarplum migrations, **before deploying these clients**. It adds
`broadcast_views`, read-only to browsers except through the trusted-event RPC,
and its realtime publication. No existing rows, scores or media are deleted.
`timer_after_video=false` preserves old launched requests' original deadlines;
unlaunched drafts and new client drafts use the new behavior. Historical declined responses remain
readable but no new declines are accepted. Do not reapply the old broadcast
function definitions after this migration. Whole-game reset cascades views.

Pause guards, proof review, separate media buffers, workshop pause accounting,
realtime delivery with polling/reconnect fallback and once-only scoring remain.
The host must explicitly resume new requests, even if their own phone disconnects.
This is still a trusted-event client PIN, not authenticated host roles or a
server-side attestation that a person watched the video.

Tests: `broadcast-database.cjs` (legacy), `broadcast-video-timer-database.cjs`,
`broadcast-video-timer-browser.cjs`, `broadcast-browser.cjs` and the full-hunt
integration test. All use isolated/mock backends, not the production event.

## Clear test players when resetting

In `/host`, unlock mission control and scroll to **Reset the whole game**. Leave **Also remove all joined players** unchecked to keep the roster (the default), or check it to delete every joined player as part of the reset. The confirmation explicitly warns when players will be removed. Removing players also unlocks the roster so everyone can join again; both Christmas crews remain. Reset also clears secret mission submissions, broadcasts, scores and progress. This is permanent—do not check the option if you want to keep real players. No reset is performed just by installing this update.

## Arabic and English / العربية والإنجليزي

Use **العربية | English** at the top of the home, join, game, host, scoreboard or host-guide page. The browser remembers the choice on that device, including across pages and refreshes. With no saved preference, Arabic-language browsers start in Arabic; other browsers keep English. Different teammates may use different languages on the same shared crew.

Arabic uses clear Egyptian phrasing and right-to-left layout. All 12 active clues, 36 active dare titles/checklists, safety rules, hints, workshop cards/questions, secret missions, review states and built-in host/broadcast controls have authored translations. English remains the source and is unchanged. Switching updates text and layout **without reloading/rerendering the game**, so typed answers, captured media, file inputs, selected dare, workshop clock and progress stay intact. It never writes to Supabase.

- Venue/workshop answers accept English or the Arabic aliases in `locales/answers.json`, regardless of the selected language. Arabic diacritics, tatweel, alef/yaa/taa-marbuta variants and Arabic/Persian digits are normalized. Short/blank inputs do not automatically match.
- Arabic hints use the first letter and letter count of the primary Arabic venue spelling; English hints retain the original English spelling. Hint charges/free allowances are unchanged.
- Puzzle slots and **GOLDEN GOBLET** remain English and left-to-right. The Arabic finale explains the meaning and accepts **الكاس الذهبي** and its listed full spelling variants. Earned scores, canonical venue IDs and retry counts are retained; the active route and letter-slot count are now 12.
- Player names and custom host instructions, feedback and videos are not machine-translated. Hosts should write/record requests in the language(s) their group understands. Unrecognized infrastructure/network errors may still come from the service in English.
- Language-only edits need no migration. The mixed-proof update requires its migration above but no reset. Deploy all language assets with the HTML and refresh existing tabs once to load the update. Keep `PIN`/`RESET` values literal; language switching does not change them.

### Maintaining translations

`locales/ar.json` is the reviewed English-text → Arabic dictionary (including numbered template placeholders). `locales/answers.json` contains accepted answers separately from presentation. `i18n.js` localizes existing/new DOM text and accessibility labels, preserves original English for reversal, and handles native dialog messages. `translate="no"` protects user-authored content and fixed puzzle strings. Contextual hint labels carry only their canonical venue ID; no localized strings are written back to gameplay tables.

After editing English gameplay content, update its matching Arabic dictionary entries and answer aliases, then regenerate:

```sh
node scripts/generate-locales.cjs
node scripts/generate-guide.cjs
node scripts/generate-locales.cjs --check
node tests/i18n.cjs
node tests/christmas.cjs
node tests/reset-game.cjs
```

`i18n-data.js` and `arkan-treasure-hunt.html` are generated files; don't edit them by hand. The language dictionary is a local static asset, not a remote translation service. Browser regression tests use intercepted URLs and an in-memory backend, never the live event:

```sh
npm install --prefix .cache playwright-core @sparticuz/chromium --no-audit --no-fund
node tests/i18n-browser.cjs
node tests/broadcast-browser.cjs
```

Both browser suites cover 320px, 390px and desktop widths. Chromium may require system libraries; use a compatible browser environment or the library bundle shipped with the Chromium package. Language tests cover Arabic scoring, answer/media retention, workshop timing, broadcasts, custom-text preservation, dialogs, preference persistence, and RTL/LTR puzzle layout.

## Vivid colours and fluid motion

`vivid.css` and `vivid.js` are shared by home, join, player/host game, scoreboard and the generated host guide. The visual layer adds emerald/teal, berry, violet and warm gold accents, brighter local SVG artwork, soft card depth, responsive navigation and finite transitions. It does not modify gameplay state, data, routes, media, translations or scoring.

Motion is progressive enhancement: content is visible with JavaScript disabled, actions aren't delayed, and native links, focus and disclosure controls retain their behaviour. The game screen animates only when its semantic view changes, not on same-screen polling refreshes. Inputs and video elements are never replaced by the motion code. The sticky language bar is measured so the game header sits below it in either language. `prefers-reduced-motion` disables CSS transitions/animations and cancels in-flight enhancement animations, including when the preference changes while the page is open. No remote fonts, animation libraries or image services are required.

After editing guide asset links, regenerate with `node scripts/generate-guide.cjs`. In addition to the existing localization, content and broadcast regression suites, run:

```sh
node tests/vivid-browser.cjs
```

The browser suite intercepts all network traffic and uses mock data. It checks all six page views at 320/390/1440px in both languages, transition behaviour, non-overlapping sticky controls/ranking labels, retained inputs/progress, reduced motion and a no-JavaScript fallback. Set `VISUAL_SCREENSHOTS=1` to write review screenshots under ignored `.cache/visual/`.


### Phone feedback and optional sounds

Phones now get finite slide-in screen changes, a gliding bottom-tab highlight,
press/ripple feedback on touch, and a brief star burst for a newly revealed
letter or completed challenge. Nothing waits for an animation before responding.
The same semantic-view and polling guards keep background refreshes still.
Reduced Motion disables these effects (and cancels them immediately if changed).

`sounds.js` adds a bilingual **Sound off / Sound on** control beside the language
buttons on every view. Sound is **off by default**. Tap it to enable gentle tap,
retry, correct-answer, letter, completion and finish chimes. Tap again to mute.
The preference is stored only on that browser (`localStorage.arkan_sound`). A
saved-on page still needs a fresh user gesture to activate audio; its control
says **Tap for sound** until then. Unsupported browsers keep the game usable
and show Sound unavailable; blocked audio offers a retry.

Sounds are synthesized locally with Web Audio: no downloads, background music,
external service, or database change. Effects stop on mute, hidden-page and
page-exit events and are suppressed while a video/audio element is playing.
They never replace written feedback. Sound and Reduced Motion are independent
preferences. iOS/Android sound permissions, silent mode or device volume may
also affect playback.

The presentation-only `arkan:feedback` event accepts `{type, key}`. Supported
types are `tap`, `retry`, `correct`, `letter`, `complete`, and `finish`; stable keys
prevent duplicate cues on repeated renders. The loader ignores initial-state
approvals/completions, and unchanged polls produce no new events. Game rules,
points and backend writes remain in the existing handlers, not the effects code.

Run the touch/native-audio regression alongside the visual suite:

```sh
node tests/mobile-effects-browser.cjs
node tests/vivid-browser.cjs
```

The mobile suite uses intercepted backend requests and instrumented native
Chromium AudioContexts at 320/390px in both languages. It checks no autoplay,
trusted-touch activation, real answer/approval cues, duplicate suppression,
media safety, mute/persistence, narrow-screen controls, Reduced Motion and
unsupported/blocked-audio fallback. It never connects to the live event.


## Christmas memory album

`album.html` (also `/album`) is the English/Arabic, phone-friendly keepsake gallery.
The home page, scoreboard, player finish screen and unlocked host panel link to it.
Photos open in a full-screen dialog; videos use native, tap-to-play controls. You can
filter by crew/type, browse older hunts, open/save the original media and share a
stable per-album link. Media loads in pages of 60; filters apply to loaded memories.
Use **Unwrap more memories** to include later submissions. Videos are not downloaded
into the grid, and closing/changing a memory stops its playback.

### Collection and publication

- Apply `migrations/20261124_christmas_album.sql` **before** deploying the album UI.
  It is additive, re-runnable, included verbatim in `schema.sql`, and needs no reset.
- Database triggers snapshot every submitted dare, mission and broadcast-response
  URL, plus launched host broadcast videos. All submitted attempts are included,
  even pending/rejected ones. Uploads that never successfully submit and unsent
  local retakes are not included. The migration backfills currently referenced
  media; attempts overwritten before installation cannot be reconstructed.
- Album rows hold stable URL/crew/source snapshots; they do not duplicate binary
  files. Keep the existing `dare-media` Storage objects: deleting a source object
  will break its album memory too. Gameplay Reset never deletes these objects.
- Once every crew in `teams` has a `finishes` row, the current album is published
  automatically. If fewer than two crews are playing, or the event ends early,
  open the host album link, enter the existing host PIN, preview the submitted
  attempts, then **Publish this Christmas album**. Confirm consent before publishing.
  Publication does **not** stop the hunt, change points, or interrupt pending review.
  Already-open album pages update automatically on publication and new media, with
  a five-second polling fallback and focus/online/reconnect recovery. Background
  updates preserve the selected album, filters, loaded pages and an open video.
  **Refresh album** remains available for a manual retry.
- Apply `migrations/20261124_realtime_missions_and_album.sql` after the mission/album
  tables exist. It adds missions and album tables to the realtime publication;
  it does not reset the game, change permissions, publish an album or alter scores.
- Resetting the hunt archives its album without deleting it. The next start creates
  a new album. Restarting only the clock does not split the current album. Published
  albums stay public by link; unpublished ones stay available through host preview.
- All album writes are server-triggered; clients get read-only table access. The
  preview/publication RPCs check the existing PIN on the server. The PIN is kept in
  page memory only, never localStorage or the shared URL. **This is still the existing
  trusted-group app, not a private-media product:** source proof tables/settings and
  the Storage bucket already have public/trusted-event access. The album's locked
  screen is not a new privacy guarantee. Do not submit sensitive media or share
  outside the consenting group. Administrative removal, if needed, must remove the
  album entry and underlying Storage object through the project admin; there is no
  public delete control.

### Album regression tests

With the existing optional `.cache` test dependencies installed:

```sh
node tests/album-database.cjs
node tests/mixed-proofs-database.cjs
LD_LIBRARY_PATH="$PWD/.cache/chrome-libs/lib" node tests/album-browser.cjs
```

These use isolated PostgreSQL/intercepted browser fixtures only. They cover archive
backfill/idempotence, capture across retries, all proof sources, auto/manual release,
RLS/PIN checks, reset retention, stable pagination, actual WebM playback, filters,
English/Arabic RTL, 320/390/1440px screens, safe URLs/labels and network recovery.


## Christmas glow & interactive motion

The shared `vivid.css` / `vivid.js` layer retains richer emerald, cranberry and gold
surfaces, softer depth and finite, touch-first interaction across the site. The
snow button/particle feature has been removed. The home illustration keeps gentle
mouse-only depth, and scrolling is never captured or hijacked. Guide/album reveals,
touch feedback, native media playback and reduced-motion support are preserved.

## Named crews and story-before-start

Players can optionally add their name in the `/play` crew picker before selecting
a team. The Join page also saves names. Names appear under the appropriate crew
in `/host` mission control and in the live Join roster. Players waiting for the
start can use **Add or update your name / switch crew** if they already picked a
team. Name entry stays optional for quick crew access; no email or account needed.

`roster.js` uses `join_christmas_team` to normalize 2–60 character names, enforce
the roster lock and ten named players per crew, and return an ID remembered by
that phone. Updating/moving uses the remembered ID, not a matching name: two people
with the same name stay separate. Existing pre-upgrade entries have no phone ID;
the host can remove duplicates or edit/move entries on Join. Browser storage is
convenience, not authentication. Names are visible to event participants, so use
a first name/nickname if preferred. Anonymous crew selection is not counted as a
named roster entry.

### Opening sequence

1. Host opens `/host`, selects a crew if prompted and unlocks mission control.
2. **Play story, then start hunt** creates one shared pre-game story phase, without
   setting `hunt_started_at`. Every player sees the waiting/story screen; no clue,
   mission or hunt timer is released yet. Join-page players enter this phase too.
3. The host's native audio **ended** event calls `complete_hunt_story`. The database
   records one actual start timestamp for both crews. Reloads/duplicate end
   events cannot restart the clock, and reset invalidates old completion events.
4. Players' local playback does not control or delay other crews. At the shared
   start it stops and clues unlock. Late arrivals join the current phase and do not
   restart the story or delay the group. Replay remains available after start.

The approved storyteller voice is retained: **“All Christmas teams”**, no spoken title,
85% tempo without lowered pitch, about 39 seconds. English audio has an authored
Arabic transcript and bilingual UI. An illustrated animated storybook replaces
the visible audio player: Santa arrives, the elf hides the Goblet, twelve letters
scatter, two crews gather, the workshop glows, and the final trail returns to the
Christmas tree. Seven chapters and English/Arabic captions follow the actual media
clock, including pause, seek, buffering, replay and interruptions—not a separate
wall-clock animation. The audio ending now says “Return to the Christmas tree”; the host-ended shared start is unchanged.

Use **Play/Pause** and **Mute/Unmute story voice** below the book. Muting does not
stop the captions, timeline or eventual shared start. Optional tap/game sounds
remain a separate setting. The full text transcript and host read-aloud fallback
remain available. Reduced-motion mode uses still illustrations with timed caption
changes, and animation pauses when playback stops or the page is hidden. The
book, controls and transcript live outside the rerendered game screen; polling
and language changes do not replace them. `storybook.js` is presentation-only,
uses local inline SVG/CSS with no new libraries or image/video downloads, and
cannot start the hunt or write game data. No new migration is needed for this
visual upgrade beyond the existing roster/prelude migration below.

Phones may block autoplay: tap **Play opening story**. Saved sound-off preferences
suppress player autoplay but not manual playback; optional game/tap effects stay
separate. The host explicitly initiates the opening. Keep the host tab open:
hiding/leaving it pauses narration, and polling never silently resumes it. After
a refresh, unlock host controls and resume/replay. No host phone means no automatic
release; use another unlocked host phone to finish the shared story.

If audio fails or a read-aloud version is needed, open **Audio unavailable? Read
aloud instead**, read the entire transcript aloud to the group and confirm.
Completion is server-blocked for the first 39 seconds of the phase, including
seeking early to the end. A failed completion has a retry button; it never sets a
local-only start. Host broadcasts and other playing media pause narration.

Apply **`migrations/20261124_roster_and_prelude.sql` before deploying this version**.
It is additive and idempotent: no reset, media, routes, scores, or player deletion.
It adds roster/start RPCs and clears the prelude in the existing reset flow. Old
active hunts are not interrupted. Restart shared time remains a host correction
for an already-running hunt; reset first for a fresh story/game.

This is still the existing trusted-group event model: public settings/roster
policies and the client-side host PIN are unchanged, not strong authentication.
The RPCs coordinate clients and reject stale/early actions; they do not turn the
public event into a private or tamper-proof service.

Tests: `tests/roster-prelude-database.cjs` uses an isolated PostgreSQL-compatible
DB, and `tests/opening-story-browser.cjs` uses mocked network traffic and the real
MP3. No production gameplay data is changed by tests.

## Host-controlled Act I break and Act II film

After each crew resolves all six Act I stops (including host review), its phone
shows an untimed Christmas break. Points, letters, retries and media are retained.
Other crews may keep finishing Act I. The workshop does **not** start during the break.

In `/host`, **Act I break → Act II** shows each crew's readiness. Once at least one
crew is ready, tap **Begin Act II cinematic & resume** when you want the break to
end. It is a shared release for all ready crews; it is not a separate per-crew
resume button. Teams arriving later still finish every Act I stop, then proceed
through the workshop into Act II.

A full-screen, four-chapter, 20-second animation follows the golden trail across
Arkan to the Head Elf and Santa's goblet. English/Arabic captions and reduced-motion
support are included; there is no additional voice recording. Keep the unlocked
host tab open: after 20 seconds it completes the shared phase and releases the
workshop automatically. If disconnected, reconnect the host or use **Finish cinematic
& unlock Act II** (server-enforced 20-second minimum). Reloading does not restart the
shared film; offline phones recover state via existing realtime/polling/focus refresh.
Broadcast requests take visual priority over the film.

Apply `migrations/20261124_act_two_intermission.sql` **after** the roster/prelude,
points, mixed-proof and broadcast migrations, before deploying this client. It is
additive/idempotent. It enables the break for new hunts and current hunts that have
not yet entered the workshop/Act II. Already-advanced hunts retain their old flow
until a deliberate new hunt; do not reset a running game just to install it.
Restarting only the shared clock does not re-lock Act II. A full reset clears the
phase and invalidates old completion requests. The same trusted-event host/PIN
model remains; this does not introduce authenticated host roles.

Tests (all isolated; no live writes): `node tests/act-two-database.cjs`,
`node tests/act-two-browser.cjs`, `node tests/full-hunt-integration.cjs`.
