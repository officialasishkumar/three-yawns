# How the yawn rules were checked

Written 26 December 2026. Every number here comes from a command in this repository.

## What was tested

33 recorded clips of more than 25 different people, collected for this purpose: 15 with yawns (19 labelled yawns) and 18 without (talking, laughing, eating, singing, drinking, a hand on the chin, eyes closed, a shout). The people differ in skin tone, age, glasses and beards, and several clips are dim or filmed lying down. Sources are Pexels and Mixkit stock footage and three Creative Commons Attribution videos from YouTube. The yawns were labelled by hand from frames half a second apart, before the rules were tuned. One clip in which the mouth cannot be seen at all was left out of scoring, leaving 18 labelled yawns.

The clips are not in this repository (their licences do not all allow redistribution).

## How

Each clip was played at normal speed through SmartSpectra's own file input, with the settings the app uses, and everything the SDK reported was saved: face landmarks, blink and talking flags, framing hints and the chest trace ([`tools/sdk-landmarks.cjs`](tools/sdk-landmarks.cjs)). The detector then ran over those files exactly as it runs in the app ([`tools/eval-clips.ts`](tools/eval-clips.ts)).

```bash
METRICS=11,12,13   REALTIME=1 node tools/sdk-landmarks.cjs <clips> <out-face>     # face only
METRICS=11,12,13,0 REALTIME=1 node tools/sdk-landmarks.cjs <clips> <out-breath>   # face and chest
node tools/run.mjs eval-clips <out-face> <clips>/manifest.json --verbose
node tools/run.mjs segments   <out-face> <clips>/manifest.json     # every mouth opening, with its shape
```

Before an API key was available the same clips were scored on MediaPipe face-mesh landmarks ([`tools/landmarks_from_clips.py`](tools/landmarks_from_clips.py)). Those numbers are kept at the end for comparison.

## Results on the SDK's own output

| | |
|---|---|
| Yawns counted, of the 18 labelled | **8** |
| … of the 8 where the SDK's landmarks show the mouth wide open for 0.9 s or more | **8** |
| … of the other 10 | 0 |
| False counts in 10.6 minutes of other footage | **1** |

- The other 10: five are behind a hand (in one of them the SDK found no face at all), three barely open the mouth (lip gap of 0.30 or less), and two are cut off by the start or the end of their clip.
- The one false count is a shout held for about two seconds with the mouth wide open.
- Nothing was counted in talking (4 clips, plus a minute and a half of talking around the yawns in another), laughing (3), eating (2), singing (2) or drinking (4).
- With every third frame only (10 a second) 6 yawns were counted and the false count stayed at 1. The SDK delivered 28 to 30 landmark frames a second on a live camera.

## In the app itself

- **A clip through the real app.** The Electron app replayed the webcam clip (three yawns by a person talking to a camera) through the SDK: the yawn behind a hand was refused as too quick, the two uncovered yawns were counted, and nothing was counted in the talking between them. The set-up yawn test on the same clip counted nothing during its talking step and saved its fit.
- **A live camera.** One short session on a MacBook Pro: 28 to 30 landmark frames a second, about 6% of one processor core in the main process and 10 to 12% across all of the app's processes (Electron's own figures). Two wide mouth openings of about 1.4 seconds were counted and two shorter ones were refused. This is one session by one person, not a study.

## What the SDK showed, and what the app does about it

| Seen with the SDK | In the app |
|---|---|
| With the chest trace requested, no face landmarks arrive unless the chest is in the picture too. Scored that way, the same clips gave 6 of 18: both webcam yawns were lost. | Each session asks for face and chest, and restarts with the face alone when the chest keeps the landmarks away for four seconds. At a normal laptop distance the chest was not in the picture. |
| No landmarks while the SDK reports the face too high or too low in the picture, or two faces. They continue through "hold still" and "face the camera". The SDK stays in its starting state until the framing is right. | The reason hangs under the moon ("tilt the screen down"). Time without a face is recorded as "could not see you", never as "no yawns". |
| In the middle of a yawn the landmarks can read as a shut mouth for about half a second, or stop for up to a second, as the head tips. | The mouth has to read shut for 0.8 s before an opening is over, a gap of up to 1.5 s does not lose it, and time without frames does not count as time open. |
| The talking flag was on for 45 to 100% of the time inside 10 of the 17 yawns the SDK tracked, and for anything from 0 to 92% of the four talking clips. | The flag decides nothing. Speech is told apart by the mouth's own back-and-forth. |
| Eye openness is distorted when the head is turned. | The eyes are only read with the head facing the camera; otherwise that sign is "unknown". |

**The breath vote is unproven.** Only one yawn in the clips had twenty seconds of chest trace before it. The trace made its largest swing of the whole clip across that yawn, but at the moment of counting, 0.9 seconds in, the swing was 0.86 of the usual, so the vote was "no". In these clips the chest changed no decision; the eyes were the second sign every time one was measured. A chest-belt study found the breath in a yawn about four times the size of a normal one (Corey and others, 2012), which is why the vote is kept: it can only shorten the wait when the eyes do not narrow.

**What leaves the computer.** Measured with `nettop` on the app's process over one minute with the live camera: 3.3 MB received in the first seconds (the SDK fetches its model when it starts), then about 0.6 kB sent and 1.3 kB received every six seconds or so, 3.8 kB sent in the last half minute. One video frame is tens of kilobytes, so this is not pictures. What those small messages contain was not inspected.

## What the clips showed, and the thresholds they set

Measured with the eye-corner distance as the unit ([`src/core/landmarks.ts`](src/core/landmarks.ts)), on the MediaPipe landmarks:

| | Lip gap at its widest | Gap over mouth width | Time held above 0.25 |
|---|---|---|---|
| Visible yawns | 0.34 to 0.65 | 0.54 to 1.05 | 1.3 s or more |
| Talking | up to 0.27 | up to 0.46 | 0.23 s at most |
| Laughing | up to 0.38 | 0.39 to 0.43 | many seconds |
| A bite of food | 0.31 | 0.41 | 1.0 s |
| Singing | up to 0.30 | up to 0.43 | 0.33 s at most |
| A shout | 0.54 | 0.88 | 2.4 s |

So a mouth opening is a candidate above 0.24, has to reach 0.33, has to be tall (gap over width of 0.48 or more, averaged while open) and has to stay open 0.9 seconds: longer when no second sign agrees. A laugh is as open as a small yawn and lasts longer, and is told apart only by its shape. On the SDK's landmarks the closest call was a bite of a biscuit: 0.36 wide, tall enough, eyes narrowed, open for 0.83 seconds.

## A second batch the rules had not seen

After the rules were set, 23 more clips were collected and labelled by hand: 10 with yawns (11 yawns) and 13 look-alikes chosen to be hard (big bites of a burger and an apple, surprised gasps, a long loud laugh, singing, brushing teeth, blowing out candles, talking, a mimed yawn). The people again differ in skin tone, age, glasses and beards; two clips are of children. Same sources as before, plus one stock clip licensed for private testing only.

| | First run, rules untouched | After two rules were tightened |
|---|---|---|
| Yawns counted, of the 11 | **10** | 10 |
| False counts in 5.4 minutes of look-alikes | **2** | 0 |

- The yawn that was missed starts in profile: the lip gap the SDK reported stayed under the bar until the last moment.
- The two false counts were a hard laugh held wide open for five seconds and a surprised gasp held for about 1.4 seconds, both before the resting eye openness was known.
- What changed because of them: a yawn does not stretch the mouth sideways and a hard laugh does, so the mouth's width while open now has a limit (the yawn test widens it for a person with a wide mouth); and before the resting eyes are known, the mouth has to stay open 1.8 times as long instead of 1.5.
- The right-hand column is no longer a blind result: those rules were changed after looking at these clips. On the first batch the numbers stayed as above (8 counted, 1 false count).

Across both batches, with today's rules: 18 of the 29 labelled yawns counted, and 1 false count (the shout) in 16 minutes of other footage. The 11 not counted are covered by a hand, barely open, cut off by the clip, or (one) in profile.

## What this does not show

- Spontaneous yawns in general. Most stock clips are acted; only one clip (three yawns by a person talking to a webcam in dim light) is clearly spontaneous.
- How often people cover a yawn when alone at a laptop. In public most do (Schino and Aureli, 1989), and a covered yawn is not counted.
- Whether the chest trace helps. See above.
- Windows and Linux with a live camera. The installers are built and started by CI with the SDK loaded; the evening itself has only been run on macOS.

## The test you can run on yourself

Settings → *test my yawn again*. Count to ten out loud, then yawn. The app shows what it counted and what it refused, fits its thresholds to your yawns and keeps the result.

## Earlier: the same clips on MediaPipe landmarks

With the first thresholds, before the SDK run: 6 of 18 yawns counted (6 of the 8 with the mouth visible), 1 false count in 10.6 minutes, the same at 10 frames a second. With today's detector the MediaPipe files still give 6 of 18 and 1 false count.
