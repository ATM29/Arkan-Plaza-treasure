# Opening story narration

`christmas-opening-en.mp3` is the generated storyteller recording used by the
player game. English, approximately 39.5 seconds, mono MP3 at 128 kbit/s. The
approved wording is below. The initial heading is not spoken.

The original recording was slowed with a pitch-preserving 0.85-tempo filter before being
saved. Playback uses normal native audio speed (`1`); no client-side processing,
API keys, external voice service or runtime library is required. Keep the recording
with the static site; it is served from the same origin as the game.

The final sentence was regenerated with the previously approved storyteller
voice, slowed with the same pitch-preserving filter, and joined at the silent
phrase boundary (32.125 seconds). The first six chapters keep their original
recording and cue times. The new ending says “Return to the Christmas tree”.
The audio URL has a new version query so refreshed clients do not reuse the old
fountain ending from cache.

## Spoken script

Santa stopped at Arkan Plaza for a Christmas visit. While he was checking his
list, a mischievous elf hid his Golden Goblet and scattered twelve letters around
the plaza!

All Christmas teams must follow the festive clues, complete the performance
dares, and recover the letters.

After the first six stops, the Head Elf will test you at the Elf Workshop
Challenge. Six final stops lead to the last word. Return to the Christmas tree, name
Santa’s missing goblet, and save the Christmas celebration!

The visible presentation is a seven-chapter animated SVG storybook. The native
audio element is hidden; its `currentTime` drives the scenes, captions and progress.
Chapter cues (seconds): 0, 4.709, 10.168, 13.624, 22.264, 28.428, 32.252. Boundaries
are aligned to phrase pauses in this exact recording. Keep the timing map in
`storybook.js` aligned if the recording is ever replaced.

English/Arabic captions and a full transcript remain available, with custom
Play/Pause, Mute/Unmute, post-start Continue and replay controls. Reduced-motion
mode shows still scenes. Narration remains separate from optional tap/game sound
effects. Only the existing host audio-ended flow can release the shared hunt;
finishing a CSS animation or muting the story cannot release it early.
