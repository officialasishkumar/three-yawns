# How the yawn rules were checked

Written 26 December 2026. Every number here comes from a command in this repository.

## What was tested

33 recorded clips of real people, collected for this purpose: 15 with yawns (19 labelled yawns) and 18 without (talking, laughing, eating, singing, drinking, a hand on the chin, eyes closed, a shout). Sources are Pexels and Mixkit stock footage and three Creative Commons Attribution videos from YouTube. The yawns were labelled by hand from frames half a second apart, before the rules were tuned. One clip in which the mouth cannot be seen at all was left out of scoring, leaving 18 labelled yawns.

The clips are not in this repository (their licences do not all allow redistribution).

## How

The SDK needs a camera or a video and an API key. So that the rules could be checked on any machine, the clips were first turned into face landmarks with MediaPipe's face mesh, which uses the same 478-point numbering the SDK reports ([`tools/landmarks_from_clips.py`](tools/landmarks_from_clips.py)). The detector then ran over those landmark files exactly as it runs over the SDK's ([`tools/eval-clips.ts`](tools/eval-clips.ts)).

**This means the numbers below are for the rules, not yet for the SDK's own landmarks.** The clips carry no breathing signal, so the breath vote was "unknown" throughout and only the mouth and the eyes decided.

```bash
uv run --python 3.12 --with mediapipe==0.10.21 --with opencv-python-headless \
    python tools/landmarks_from_clips.py <clips> <landmarks>
node tools/run.mjs eval-clips <landmarks> <clips>/manifest.json
node tools/run.mjs eval-clips <landmarks> <clips>/manifest.json --fps=10
node tools/run.mjs segments  <landmarks> <clips>/manifest.json     # every mouth opening, with its shape
```

## Results

| | At 30 frames a second | At 10 frames a second |
|---|---|---|
| Yawns counted, of the 18 labelled | 6 | 6 |
| … of the 8 where the mouth is visible | 6 | 6 |
| … of the 10 behind a hand, or with the mouth barely open | 0 | 0 |
| False counts in 10.6 minutes of other footage | 1 | 1 |

- The two visible yawns that were missed: one by a small, distant face held open for 1.2 seconds with the eyes not measurably narrowed (refused as "no second sign"), and one cut off by the end of its clip.
- The one false count is a shout held for about two seconds with the mouth wide open.
- Nothing was counted in talking (4 clips, plus a minute and a half of talking around the yawns in another), laughing (3), eating (2), singing (2) or drinking (4).

## What the clips showed, and the thresholds they set

Measured with the eye-corner distance as the unit ([`src/core/landmarks.ts`](src/core/landmarks.ts)):

| | Lip gap at its widest | Gap over mouth width | Time held above 0.25 |
|---|---|---|---|
| Visible yawns | 0.34 to 0.65 | 0.54 to 1.05 | 1.3 s or more |
| Talking | up to 0.27 | up to 0.46 | 0.23 s at most |
| Laughing | up to 0.38 | 0.39 to 0.43 | many seconds |
| A bite of food | 0.31 | 0.41 | 1.0 s |
| Singing | up to 0.30 | up to 0.43 | 0.33 s at most |
| A shout | 0.54 | 0.88 | 2.4 s |

So a mouth opening is a candidate above 0.24, has to reach 0.33, has to be tall (gap over width of 0.48 or more, averaged while open) and has to stay open 0.9 seconds: longer when no second sign agrees. A laugh is as open as a small yawn and lasts longer, and is told apart only by its shape.

## What this does not show

- How the SDK's own landmarks behave on the same clips. To be run through the SDK's file input as soon as a key is available, and added here.
- Anything about the breath vote. A chest belt study found the breath in a yawn about four times the size of a normal one (Corey and others, 2012), which is why it is used as a second sign, but it has not been measured through the SDK here.
- Spontaneous yawns in general. Most stock clips are acted; only one clip (three yawns by a person talking to a webcam in dim light) is clearly spontaneous. Two of those three were counted; the third was behind a hand.
- How often people cover a yawn when alone at a laptop. In public most do (Schino and Aureli, 1989).

## The test you can run on yourself

Settings → *test my yawn again*. Read the line aloud, then yawn. The app shows what it counted and what it refused, and keeps the result.
