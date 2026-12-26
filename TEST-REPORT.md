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
