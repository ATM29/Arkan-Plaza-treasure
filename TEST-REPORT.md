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
