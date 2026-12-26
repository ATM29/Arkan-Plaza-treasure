# Crew ↔ host chat — local validation

**Rollout:** production migration `20261226161257 crew_chat` applied and enabled.
Site deployment verification is pending and will be recorded on the release pull
request. No reset, production chat/test messages or gameplay writes.

Fresh pre/post-migration checks agree: 20 album media rows, 2 active crews, empty
hunt start, and 0 players/progress/scores/finishes/missions/broadcasts/responses.
New chat tables are empty with RLS enabled; anonymous table access and internal
helper execution are denied; the three client RPCs are executable.

## Scope

Separate crew/host conversations; hosts switch between the two crews. Text-only
messages, roster labels, timestamps, per-browser unread indicators, English/Arabic,
older history, drafts, bounded polling and same-ID retry across crew-page reloads.
Chat is outside the game renderer and remains usable during a broadcast pause.

Self-selected crews are **not** account-level confidentiality. UI/guide explain
coordination-only use; START-HERE documents the trust boundary, session lifetime,
local storage, retained messages, host grant and rollout/kill switch.

## Passing validation

- New content/integration suite: **81** checks for bilingual UI strings, feature/
  role gates, safe text rendering, migration inclusion and JavaScript syntax.
- New isolated SQL suite: **66** checks covering role-scoped messages/summaries,
  direct-table/helper/sequence permission denial, server PIN checks, immutable
  role/team binding, sender attribution, lengths, idempotent retries, rate limits,
  ascending 100-message pages, inactive crews, session expiry, replay/disabled flag,
  and unchanged roster, score, progress and start timestamp.
- Real Chromium + actual isolated SQL chat RPCs: **320/390 px × English/Arabic**,
  host + two crews + a teammate. All four configurations pass: send/reply and
  room isolation, unread dots, mixed-script and markup-as-text rendering, retained
  draft on live language change, lost-ack retry across reload without duplication,
  offline retry, return refresh, captured proof/input retention, chat over broadcast
  pause, host lock and disabled flag. No gameplay writes, errors or page overflow.
- Additional 320 px English history scenario: 205 seeded local messages, newest
  100 + older page, preserved message DOM/scrollback and unread new-message button
  while reading history. No jump until requested; mark read only at bottom.
- Full PostgreSQL + Chromium hunt **with the chat migration enabled** passed:
  3 fake players, 2 crews, 24 stops, 6 missions, 2 finishes, 35 memories,
  20 photo/15 video uploads and unchanged exact scores **277 / 234**. Real 39-second
  opening and 20-second Act II film, all routes/retries/broadcast/album paths pass.
  No findings, page errors or unexpected alerts. Local/simulated push only, not
  production WebSocket/mobile OS validation. Detailed log is excluded in `.cache`.
- Existing suites: Christmas **674**, i18n **729**, PetsOffice **42**, tab-away
  client **40** / SQL **40**, scoring SQL **46**, mixed-proof SQL **122**,
  broadcast-timer SQL **31**, Act II SQL **31**, roster/prelude SQL **42**.
- Historical SQL test assertions now check exact migration inclusion rather than
  requiring that migration to be the very last text in the continually appended
  schema; no functional assertion was removed.

The new additive migration must precede a site rollout. Chat hidden if not enabled;
failed chat authentication never blocks the normal host login or gameplay.

---

## Previous release validation (historical)

# PetsOffice replaces the fountain clue — local validation

**Release rollout:** publishing the PetsOffice content update; final live
verification will be recorded on the release pull request. No production database calls, migration,
reset, roster changes or gameplay writes were used for this replacement.

- Canonical venue **1** now points to **PetsOffice — Arkan Plaza**, with a new
  indirect Christmas clue and hint in English/Arabic. Complete brand-name aliases
  accepted in both scripts; fountain/courtyard and generic guesses rejected.
- Same **G** puzzle slot, Act I tier, two route orders, 12 venues and scoring.
  Finale still returns to the Christmas tree. Completed ID 1 remains completed.
- New photo title is Christmas Celebrity Freeze; all actual performance
  requirements, proof types, durations, difficulties and scores stay unchanged.
  Historical archived dares and original pre-difficulty fountain task preserved.
- Player dare and generated guide explain crew-only exterior proof, no animal
  touching/feeding/handling/filming, entry, purchases or staff participation.
- Two fetched venue sources and access caveats recorded in VENUE-AUDIT.md.

## Passing checks

- `tests/petsoffice.cjs`: **42** venue, bilingual answer acceptance/rejection,
  stable route/letter/tier, saved completion, legacy task and animal-safety checks.
- Existing suites: Christmas content/render **674**, Arabic/i18n **729**,
  goblet **29**, reset **39**, tab-away client **40**.
- Real Chromium, intercepted/local backend only:
  - Goblet/answer/reveal/finale **320/390 px × English/Arabic**, all pass.
  - i18n pages **320/390/1440 px**, all pass, including actual Arabic PetsOffice
    solve, +5 points once, retained inputs/media, RTL and no horizontal overflow.
  - Mixed photo/video proofs **320/390 px × English/Arabic**, all pass, including
    real PNG/WebM uploads, retry/review, language/reload and old-score retention.
- All generated dare/locale/guide checks and `git diff --check` pass.

The sequential browser command hit its overall 180-second tool limit after
three mixed-proof configurations had passed. The unobserved last configuration
(390 px Arabic) was rerun alone and passed with exit 0; no assertions were skipped.
These browser tests do not contact production. No physical venue inspection.

---

## Previous release validation (historical)

# Stay-in-tab penalties — current local validation

**Rollout:** production migration `20261226151551 tab_away_penalties` is applied
and enabled. Site deployment verification is pending; the final rollout audit
will be added to the release pull request. No reset or test gameplay writes.

Pre/post-migration live checks agree: 1 player, 5 progress rows, 20 score events
(total 46), 20 album media rows, 0 finishes/broadcasts/responses, 2 active crews,
hunt start `2026-12-26T14:31:25.716Z`. The new audit ledger is empty; the RPC exists,
anonymous clients can execute it but cannot directly write the ledger.

- Confirmed timing: 3-second grace, then −5 per full second (5 seconds = −10).
  Each teammate device counts separately. Scores can go below zero.
- Player warning, host explanation and generated guide, English and Arabic.
- Native Page Visibility/lifecycle handlers; no blur penalty. Synchronous local
  departure/queue persistence, reconnect retry, same-ID idempotency and overlap
  protection. Scores aggregate once on return, not via unreliable hidden timers.
- Game camera/photo/video/mission/broadcast pickers exempt, including native
  chooser launched via a trusted button then a synthetic hidden-input click.
- Server computes points and validates hunt/crew/start/finish/phase. No pre-start,
  host, break, broadcast or finished-crew monitoring. Uncertain intervals crossing
  a phase change are waived. Existing trusted-group security model unchanged.
- Additive migration `20261124_tab_away_penalties.sql`, read-only browser audit
  ledger plus guarded RPC. No new trigger or change to existing scoring functions,
  difficulties, routes, audio, dares, proof history, roster or media assets.

## New passing checks

- `tests/tab-away-client.cjs`: **40** deterministic lifecycle checks: exact whole-
  second boundaries, repeated hidden/focus events, blur-only, all four proof
  pickers, cancellation/stale exemptions, pause/reset/phase safety, offline retry,
  persisted reload, duplicate tabs and blocked-storage fallback.
- `tests/tab-away-database.cjs`: **40** isolated SQL checks: timing, teammate sum,
  atomic exactly-once deductions, duplicate/overlap handling, read-only audit
  permissions, named attribution, disabled setting/migration replay, start/finish/
  broadcast/break/reset/context safety, server future-time clamp and rollback.
- `tests/tab-away-browser.cjs`: **320 / 390 px, English and Arabic**, real game,
  real trusted file-chooser/button chain and local PostgreSQL. Two teammates'
  deductions sync to shared negative score; host is exempt, quick switches are
  free, camera proof capture is exempt, offline retry keeps event identity.
  No page errors or horizontal overflow. Visibility events are simulated; this
  is not a claim about mobile OS event delivery.

## Regression passes

- Content **673**, Arabic/i18n **731**, goblet **29**, reset **39**.
- Existing SQL suites: points **46**, mixed proofs **122**, legacy broadcasts
  **46**, video-timer broadcast **31**, Act II **31**, two active crews **27**.
- Real Chromium mixed photo/video uploads/retries/review: **320 / 390 px, English
  and Arabic**. Bilingual page suite: **320 / 390 / 1440 px**. Broadcast video-timer
  suite: **320 / 390 px, English and Arabic**. All pass; no page errors/overflow.
- Full PostgreSQL + Chromium hunt with this migration enabled: **24 stops**,
  **6 missions**, **2 finishes**, **35 album memories**, unchanged exact scores
  **277 / 234**, no page errors, alerts or findings. Uses actual opening audio,
  Act II film, photo/video submissions, host reviews and album publishing.
- JavaScript syntax, `git diff --check`, all generated content checks pass.

An overloaded parallel browser run timed out waiting for an animated upload
button to stabilize. The complete proof/language/broadcast suites passed on the
standalone rerun with normal animations; no production test activity was used.

Browser/OS limitations, privacy scope, safe host corrections and rollout order
are in START-HERE.md.

---

## Previous release validation (historical)

# Trickier clues, Granita and post-video broadcast timers — current validation

**Release rollout:** production migration `20261226141718 broadcast_video_timer`
applied successfully. Site deployment verification is pending. No game reset.

Pre/post-migration live checks agree: 1 player, 15 album media rows, 0 progress /
score / finish / broadcast / response rows, two active crews, existing hunt start
`2026-12-26T12:50:24.033Z`. New timer RPC, read state and realtime publication
verified read-only; no test broadcasts, proofs, scores or roster entries created.

## Changes

- Twelve active Christmas riddles and their optional Snowflake hints rewritten
  as indirect clues, in English and Arabic. Hints no longer expose initial/length.
- Venue ID 16 is Granita instead of Caracas; Al Beiruti stays. Routes, letter L,
  tiers, all other letters and existing score/proof IDs are unchanged. Generic
  cuisine/partial-name guesses no longer solve venues. Authored aliases remain.
- Venue-location disclaimer on dare screens, host review and generated guide:
  perform at the venue where the letter was found, with safe recognizable frontage.
  This is a host review rule, not geofencing. Existing submissions aren't rejudged.
- Broadcast wording shortened; no decline button or new declined responses.
  Per-crew countdown begins on native video end, not request launch. Crew deadlines
  are persisted, shared between teammates, idempotent on reload/replay and enforced
  on submission/retry by PostgreSQL. Proof expiry does not resume the hunt.
- Window stays through submission, approval, failure and expiry until host resume.
  Offline timer-start retry; host briefing fallback for video accessibility/failure.
  Host sees ticking crew status. Normal media, typed answers and workshop state
  remain separate and survive pause/resume.
- Additive `20261124_broadcast_video_timer.sql`: existing launched broadcasts keep
  legacy deadlines, unlaunched/new drafts adopt post-video timers, historical
  declines remain readable. No scores, roster, media or history are removed.
  Schema's fresh-install order ends with the new definitions.

## Local automated results

- `tests/christmas.cjs`: **673** checks.
- `tests/i18n.cjs`: **728** checks; dictionaries and generated assets match.
- `tests/goblet-content.cjs`: **29** checks.
- New `tests/broadcast-video-timer-database.cjs`: **31** isolated SQL checks,
  including server rejection before watching/after expiry, independent later crew,
  no decline, no deadline extension, legacy and draft migration, no-limit requests,
  read-only browser table permissions, once-only scoring and reset cascade.
- Existing database suites: reset **39**, roster/prelude **42**, points **46**,
  mixed-proof **122**, album **30**, dare difficulty **30**, Act II **31**,
  two-team **27**, legacy broadcast **46**. No live writes.
- Full local PostgreSQL + real Chromium hunt passed with **24 stops**, **6 secret
  missions**, **2 finishes**, **35 album memories**, exact scores **277 / 234**,
  no unexpected alerts or page errors. Includes actual video end before proof,
  persistent overlay until host resume, two-team start, Act II and album publishing.

### Final Chromium regression passes

- Existing broadcast suite: **320 / 390 / 1440 px**, real host upload/draft/launch,
  actual video end, host-briefing fallback and idempotent repeat, proof review,
  +17 once, frozen workshop across reload, retained ordinary proof and typed answer,
  host resume, history, no page errors/overflow.
- New video-timer suite: **320 / 390 px, English and Arabic**. Native ended event,
  no launch timer or decline, same video DOM across polls, teammate/reload/replay
  continuity, offline retry, independently later crew, expiry keeps window/hold,
  approval keeps window, push-delivered host resume, no page errors/overflow.
- Bilingual page suite: **320 / 390 / 1440 px**, including new authored hints and
  legacy hint compatibility; retained inputs/media, Arabic solve/scoring, RTL/LTR,
  custom text, host broadcasts, preference persistence and translated dialogs.
- Goblet and mixed-proof suites: **320 / 390 px, English and Arabic**; new first
  clue, correct G reveal, all slots/finale, uploads/retries, no reset/score loss.
- Two-team browser suite: **32** checks. Act II browser suite: **4** viewport /
  language combinations. Opening story: **6** viewport / language combinations,
  including the actual existing audio and host-only shared-start behavior.
- `git diff --check`, inline JavaScript parsing and all three generated-content
  checks passed. No changed audio, workshop content, difficulty data or scoring.

One heavily parallel Chromium run timed out waiting for animated host scrolling;
the complete broadcast suites passed when rerun alone with normal animations.
Tests are not a claim about production load or real mobile-network latency.

## Release / real-world limitations

- Apply **only the new additive migration** to the already-upgraded production
  database before deploying these clients; never replay all schema.sql on a live
  event. Refresh host/player tabs together. Do not reset live participants.
- Local realtime tests simulate push delivery against actual local publication
  tables. They do not assert production WebSocket latency or live phone behavior.
- Trusted-group PIN model is unchanged; the RPC is not authenticated watch proof.
  Teammates share one timer, started by the first crew phone finishing the video.
- Granita's Arkan-specific published/indexed corroboration and limitations are in
  VENUE-AUDIT.md. Host still needs an event-day frontage/access check.

---

## Prior release validation (historical)

# Sugarplum Stars + Christmas tree narration — latest validation

**Implemented locally; not migrated/deployed to production.**

- Active names are now **Snowflake Sleighs** and **Sugarplum Stars**. The second
  crew retains `crimson_cobras`, its route, players and progress. Purple/star
  presentation replaces red/reindeer; the archived `violet_vultures` crew is not
  reactivated. Additive `20261124_sugarplum_stars.sql` changes presentation only.
- The real MP3 now says **“Return to the Christmas tree, name Santa’s missing
  goblet, and save the Christmas celebration!”** using the approved storyteller
  voice. The original recording through its first six chapters remains intact;
  the new final sentence uses the same pitch-preserving 0.85 tempo. Duration is
  approximately 39.5 seconds. Audio URL versioning avoids the old cached ending.
- English/Arabic captions, transcript, storybook finale art, Act II caption,
  return instructions and host guide now agree on the Christmas tree. Stop 1's
  fountain venue/riddle and every existing 12-stop route remain unchanged.
- Passed: **27** isolated SQL migration/history/rename checks; **32** two-crew
  mobile browser checks; **590** content checks, **730** i18n checks and **29**
  goblet checks; generated guide/locales and JavaScript syntax/whitespace checks.
- The updated real MP3 passed all four 320/390px English/Arabic opening-story
  browser cases, including native playback, caption sync, shared-start gate,
  failed audio, autoplay denial, retries and late entry. Tree finale screenshot
  inspected. All four Act II mobile/language cases passed. One animated screenshot
  timed out under parallel browser load; the focused rerun passed with screenshot
  animation disabled (game behavior unchanged).
- Complete isolated hunt passed again: **2 crews / 3 fake players / 24 stops /
  6 missions / 2 finishes / 35 memories**, exact scores **277 / 234** for
  Snowflake Sleighs / Sugarplum Stars, no findings/page errors/unexpected alerts.
  Actual updated narration and 20-second Act II wait completed naturally; existing
  push/storage simulation limitations still apply (not a live network test).

Apply Act II, two-team and Sugarplum rename migrations in that order after the
existing prerequisites, before deploying clients. No live schema, settings,
participants, scores or uploads were changed.

---

# Two active Christmas crews — previous validation

**Implemented locally; not applied to Supabase or deployed to production.**

Active crews: **Snowflake Sleighs** (`sapphire_scarabs`) and **Crimson Reindeer**
(`crimson_cobras`). Both retain distinct 12-stop routes and a simultaneous start.
The other three rows are archived, never deleted by this migration. Their players,
progress, scores, finishes, proof URLs and archived album memories are retained.

- `two-teams-database.cjs`: **21 checks** passed against isolated PostgreSQL:
  idempotent migration, exactly two active/five retained crews, row preservation,
  unchanged start, stale-phone write/join rejection, host roster reassignment,
  archived readiness excluded from Act II launch, album opens after two finishes.
- `two-teams-browser.cjs`: **32 checks** passed in 390px English/Arabic Chromium:
  two-crew game/Join pickers, stale saved team recovery, archived scores/progress/
  finishes excluded, old roster members visible for reassignment, main/compact
  scoreboards and selector continuity. Every network request intercepted.
- `act-two-database.cjs`: **31 checks** passed; `act-two-browser.cjs`: all four
  320/390px English/Arabic cases passed with the two-crew fixture.
- Opening story browser regression: all six 320/390/1440px English/Arabic cases
  passed with two illustrated crews, real approved MP3, roster, shared start,
  reload, retry and late-entry behavior.
- Content/database regressions passed: Christmas **580**, i18n **728**, goblet
  **29**, reset **39**, roster/prelude **42**, points/missions **46**, mixed proofs
  **122**, broadcasts **46**, album **30**, difficulty **30**. The workshop's
  team-count answer is now two, including Arabic numerals/aliases.
- Complete two-crew hunt passed using actual page handlers and local PostgreSQL
  triggers: **3 fake players, 24 stops, 6 missions, 2 finishes, 35 keepsakes**
  (20 photos / 15 videos), exact final scores **277 / 234**, zero findings,
  page errors or unexpected alerts. The 39-second opening and 20-second Act II
  cinematic completed naturally. Already-open album unlocked automatically
  after both crews finished, with all three archived database rows still present.
  Push transport and storage were simulated, polling disabled: not a production
  WebSocket timing or storage test.
- Generated guide/locales match their sources; JavaScript syntax and diff
  whitespace checks passed.

Apply `20261124_act_two_intermission.sql` then `20261124_two_christmas_teams.sql`
after existing prerequisites, before deploying these clients. See START-HERE.
No production schema, settings, participants, scores or uploads were changed.

---

# Act I intermission + Act II cinematic — earlier five-crew validation

Implemented on the current feature branch; **not deployed to production yet**.

- Each crew waits after its six Act I stops are resolved; unfinished crews continue Act I.
- An untimed break retains points, letters, uploads and retry state.
- The host sees crew readiness and starts one shared Act II release for ready crews.
- A full-screen, four-chapter, 20-second animated Christmas film leads into the existing workshop, then the final six clues. It uses captions (English/Arabic), not a new voice recording.
- Server guards block workshop/Act II progress until the shared cinematic is completed. Host reconnect/manual retry works after the 20-second minimum. Reset invalidates stale completions; clock-only restarts preserve the phase.
- Additive migration safely adopts current Act I-only hunts; hunts already at the workshop/Act II remain uninterrupted.

Validation: **31 actual local SQL checks**, **four 320/390px English/Arabic browser cases** (including reduced motion, reload, late crews and realtime release), and **1,902 existing content/database checks** passed.

The full five-crew hunt passed again with the final overlay implementation: 60 stops, 15 missions, 80 keepsakes, exact scores, zero page errors/unexpected alerts. The real opening audio and the real 20-second Act II wait both completed naturally; polling remained disabled for cross-client push checks. Transport/storage are simulated; this is not a production network-latency test. No live game data, settings or schema have been changed for this feature.

A standalone visual preview is available through the workspace preview server. It uses the actual film module/CSS but no production database.

---

# Full-hunt and realtime fixes — verification report

Session date: 2026-11-24  
Baseline: `fd97d3bc91547dbbc0a0f4c850f0af4c24fcce80`; fixes and tests are in this release's GitHub PR.

**Result: all three previously reported issues are fixed and pass regression tests.**

## Fixes

1. **Secret missions:** additive, idempotent migration `20261124_realtime_missions_and_album.sql` includes `christmas_missions` in `supabase_realtime`. The existing host/player subscriptions can now receive those changes instead of relying on polling alone.
2. **Album:** publishes/updates automatically in already-open pages via album metadata/media change subscriptions. A five-second fallback plus focus, online, visibility and subscription/reconnect recovery cover missed events. Refreshes are debounced, retain selected albums/filters/loaded pages and do not replace a playing video. Stale responses cannot overwrite a newer album selection; transient errors retain previously loaded memories.
3. **Free hints:** crew metadata initialization now inserts only when the row is missing (`ignoreDuplicates`). Joining/reselecting an existing crew does not replenish hints or overwrite its metadata.

No gameplay content, scoring rules, permissions or existing game rows were changed by the migration. Existing host/player/album tabs should be refreshed once to load the client fixes.

## Full five-crew hunt

`tests/full-hunt-integration.cjs` uses actual Chromium game handlers and an isolated PostgreSQL-compatible PGlite database running the real migrations, guards and scoring triggers. Every browser network request is intercepted; Supabase SDK transport and storage are simulated. The test constructs the actual local publication, applies the new migration twice, verifies twelve published tables, and restricts simulated notifications to those tables.

Regular polling is disabled throughout the push checks. No manual host reload or fallback polling is used to deliver secret missions; no refresh button is used to unlock the album.

Final run passed:

- Five independently named players join all five crews; a sixth late teammate checks shared state.
- Real opening MP3 plays naturally for approximately 39 seconds. No fake elapsed time, seek or synthetic ended event. All five clients receive one shared start timestamp and unlock automatically.
- Late teammate plus repeated/concurrent metadata initializers preserve the spent hint balance and existing metadata.
- Host video draft/upload/launch pauses all five crews. One response photo is approved for +17; four crews decline without penalty. Resume releases every client.
- **60 completed stops, 63 dare reviews**, mixed photo/video inputs, all difficulties, wrong answer, free/paid hints, Double, Nice List bonuses, one successful retry and one three-rejection closure.
- Workshop riddle, quiz and performance-card software flows. Physical performance is a simulated host acknowledgement, not verification of an actual activity.
- **All 15 secret missions reach the host via simulated push while polling is disabled**, then score +3 exactly once each.
- All five crews finish using English/Arabic finale answers; +10/+6/+3 finish bonuses remain unchanged.
- **80 keepsakes**, including retries, host announcement and broadcast response. The fifth finish auto-publishes in the database; the already-open album unlocks via simulated push, without manual refresh. Pagination displays every keepsake.
- Exact points and all 60 banked letters agree across database, players and main scoreboard.
- **Zero page errors, zero unexpected alerts, zero remaining findings in this run.**

| Crew | Fixture points | Finish order |
|---|---:|---:|
| Snowflake Sleighs | 277 | 1 |
| Emerald Elves | 241 | 3 |
| Golden Gingerbread | 238 | 4 |
| Sugarplum Stars | 238 | 5 |
| Crimson Reindeer | 234 | 2 |

These are isolated fake-player results, not production scores.

## Focused album realtime tests

`tests/album-realtime-browser.cjs` passed in English and Arabic:

- Locked albums do not request private keepsakes.
- Publication pushes unlock an already-open page.
- New media pushes update an album after more than one page has loaded.
- Crew/type filters, loaded pages and the exact open video element survive updates.
- Event bursts are coalesced; unchanged polling does not rebuild the grid.
- Temporary outages retain loaded memories; online/focus/reconnect recover changes.
- A delayed background response cannot replace a user's newer archived-album selection.
- Reconnecting when a new hunt exists preserves the selected archived album.

The existing six-case album suite passed again at 320 / 390 / 1440px in English and Arabic. It also checks host preview/manual publication, native video playback, sharing, pagination, archived albums, bilingual layout and narrow screens.

## Other regressions

All ten content/database suites were rerun successfully: **1,902 checks** covering Christmas content, bilingual text, reset behavior, finale content, difficulty, approval scoring, broadcasts, mixed proofs, album lifecycle and roster/prelude constraints. The additive migration replay and client/test JavaScript checks passed.

The previous baseline's browser suites had passed for broadcasts, mixed proofs, bilingual pages, finale and touch/audio behavior. The new full-hunt test re-exercises the actual start, gameplay, workshop, broadcast, finale and album handlers with the fixes applied.

## Production database verification

The additive realtime migration was applied through the Supabase connector and verified read-only afterward. The publication now contains:

`broadcast_responses`, `christmas_album_media`, `christmas_albums`, `christmas_missions`, `finishes`, `game_meta`, `host_broadcasts`, `players`, `score_events`, `settings`, `stops_progress`, `teams`.

Before/after checks both returned:

- 5 teams; 0 players; 0 progress rows; 0 score events; 0 total points; 0 finishes.
- Unchanged `hunt_started_at`: `2026-12-25T23:08:43.571Z`.

No fake players, submissions, memories or test start/reset operations were sent to production.

## Scope and limitations

The tests demonstrate application behavior and actual local SQL behavior with simulated push transport. They **do not measure production WebSocket delivery, internet latency, physical venue attendance, real phone camera permissions or mobile data reliability**. Production publication membership was verified directly, but that is not a multi-device network test.

Main gameplay retains its approximately six-second polling fallback; join/scoreboard and the album use approximately five-second fallbacks. Offline or backgrounded phones cannot be guaranteed instant updates. Reconnecting phones refresh their state.

## Re-running

```sh
npm install --prefix .cache --no-audit --no-fund playwright-core @sparticuz/chromium @electric-sql/pglite
node tests/full-hunt-integration.cjs
node tests/album-realtime-browser.cjs
node tests/album-browser.cjs
```

If Chromium needs bundled shared libraries in the environment, extract `@sparticuz/chromium/bin/al2023.tar.br` and set `LD_LIBRARY_PATH` to the extracted `lib` directory. Runtime logs and JSON results stay under ignored `.cache/`.
