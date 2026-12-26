# Three Yawns

After your third yawn of the night, your screen dims and shows the bedtime list you wrote.

![The third yawn: the moon comes down and your own list unrolls from it](docs/bedtime.png)

A desktop app for macOS, Windows and Linux, built on the [Presage SmartSpectra SDK](https://smartspectra.presagetech.com/) for the DEV *Presage SmartSpectra SDK Challenge: Round Two*.

**[Watch it work](https://youtu.be/7V1w0ce7SuY)** (2 minutes; the real app reading stock clips through the SDK, narrated by a generated voice). **[three-yawns.vercel.app](https://three-yawns.vercel.app)** shows the evening as you scroll.

## What it does

It is 23:40. One more episode, one more pull request. You have yawned twice and ignored it both times.

1. In the evening hours you choose, a paper moon hangs from the top of your screen. A small amber star beside it means the camera is on.
2. Each real yawn slides the dark disc a third of the way off the moon. Talking, laughing and eating do not.
3. At the second yawn the screen slowly warms.
4. At the third yawn inside twenty minutes, dusk falls over the screen and the list **you** wrote hangs from the moon. Tick it off and close the lid.
5. The next morning one card tells you how it went: *3 yawns in 11 minutes. Lid closed 4 minutes after the third.*

![The moon after no, one, two and three yawns](docs/moons.png)

"Not yet" lifts the dim; your next yawn brings it back. If the yawns stop, the moon wanes: only the last twenty minutes count.

The list is your own words. The app never suggests what to put on it, and it gives no health advice.

## Install

Download the installer for your system from the [latest release](https://github.com/officialasishkumar/three-yawns/releases/latest).

| System | File | Note |
|---|---|---|
| macOS (Apple silicon) | [`Three-Yawns-mac-arm64.dmg`](https://github.com/officialasishkumar/three-yawns/releases/latest/download/Three-Yawns-mac-arm64.dmg) | Not notarised: the first time, right-click the app and choose **Open** |
| Windows 10/11 (x64) | [`Three-Yawns-win-x64.exe`](https://github.com/officialasishkumar/three-yawns/releases/latest/download/Three-Yawns-win-x64.exe) | Not signed: choose **More info**, then **Run anyway** |
| Linux (x64, glibc 2.35 or newer) | [`Three-Yawns-linux-x86_64.AppImage`](https://github.com/officialasishkumar/three-yawns/releases/latest/download/Three-Yawns-linux-x86_64.AppImage) | `chmod +x`, then run |

You need a free SmartSpectra API key: register at [physiology.presagetech.com](https://physiology.presagetech.com/auth/register) and paste the key when the app asks. Each installer is built and started once by CI, which checks that the SDK's native library loads inside it ([workflow](.github/workflows/build.yml)).

First run takes about two minutes: say yes to the camera, paste the key, write your list, pick your evening on the arc, and do the yawn test.

| | |
|---|---|
| ![It asks first](docs/setup.png) | ![Pick your evening](docs/evening.png) |
| ![The yawn test](docs/test.png) | ![The morning card](docs/morning.png) |

## How a yawn is read

The SDK has no "yawn" output, so the app reads one from what the SDK does report. It asks the SDK for four things and nothing else:

| SDK output | Used for |
|---|---|
| Face landmarks (478 points) | Mouth opening and width, eye openness, head turn |
| Blink flag | Blinks are left out of the eye measurement |
| Chest breathing waveform | When your chest is in the picture: the moon's glow, the breathing line, and one deep breath as a second sign |
| Talking flag | Recorded in the yawn test, and decides nothing: on the test clips it was on during yawns as often as during speech |
| Framing hints | Shown under the moon when the SDK cannot use the picture ("tilt the screen down") |

With the chest waveform requested, the SDK reports no face unless the chest is in view too. Yawns matter more here, so the app asks for both and carries on with the face alone when the chest is out of the picture, which it usually is at a laptop.

A mouth opening is counted as a yawn when all of this holds ([`src/core/yawn-detector.ts`](src/core/yawn-detector.ts)):

- **Tall and narrow.** The gap between the lips reaches a third of the distance between the eye corners, and it is tall compared with the mouth's width. A laugh or a bite is wide and shallow.
- **Held.** It stays wide for about a second or more, in one slow movement. Speech opens that far for a quarter of a second at most.
- **A second sign agrees.** The eyes narrow, or (when the chest is in view) it takes one breath clearly deeper than the breaths before it. When neither can be measured, or both say no, the mouth has to stay open longer. On the test clips the eyes were the sign that decided; the breath has not yet changed a decision.

Everything that is looked at and not counted is recorded with the reason (too quick, too shallow, wide like a laugh, moving like speech, no second sign), and the morning card says how many there were.

The moon's own mouth opens with yours and its eyes narrow with yours; when your chest is in view its glow follows your breathing. *Show what the camera sees* adds two live pencil lines, mouth and breath. That is the live signal, shown without a number.

Pulse, breathing rate and HRV are never requested.

## It checks itself

- **The yawn test** (set-up, and any time from Settings). First you count to ten out loud: nothing may be counted. Then you yawn, while the moon yawns too, because yawns are catching. The app fits its thresholds to your yawns and keeps the result: how many yawns it caught, how many it counted while you were only talking, and for how much of the reading the SDK's own talking flag was on. If you cannot yawn to order, you can skip; the standard thresholds are used.
- **Every night**, the morning card reports how long the camera could actually see you and how many other mouth movements it saw and did not count. Time when it could not see you is never reported as "no yawns".
- **On recorded clips, through the SDK.** 56 clips of real people yawning, talking, laughing, eating, singing and drinking were played through SmartSpectra and scored. First batch (33 clips, used to set the rules): all 8 yawns with the mouth clearly open were counted, none of the 10 that are covered, barely open or cut off, and one false count (a shout). Second batch (23 clips the rules had not seen): 10 of 11 yawns counted and 2 false counts (a hard laugh, a gasp), which led to two tighter rules. Method, numbers and limits are in [VALIDATION.md](VALIDATION.md).

## Consent and data handling

| | |
|---|---|
| **Camera consent** | Asked on the first screen ("May I watch for yawns?"), before anything else. macOS also asks through its own camera prompt. |
| **When the camera is on** | Only inside the evening window you set, or when you press *Start now*, or during the yawn test. It goes off when your list is done, when you choose *Stop for tonight*, when the window ends and when the lid closes. |
| **Visible sign** | While the camera is on in the evening, the moon hangs on screen with an amber star beside it; when the camera goes off, the moon goes too. The picture itself is never shown unless you ask: *show what the camera sees* opens it at any time. |
| **Who is measured** | Only the person at the computer, who set it up and can see the moon. The SDK reads one face at a time. |
| **What is stored** | Your list, your settings, the times of your yawns, counts of what was not counted, and your yawn-test result. One JSON file in the app's data folder on your computer. The API key is stored separately, encrypted with the system keychain where there is one. |
| **What is never stored** | Pictures, video, face landmarks, breathing data. They are read, used for the decision and dropped. |
| **Sharing** | None. The app has no server, no account and no analytics. |
| **Retention and deletion** | The last 120 nights are kept. *Settings → hold to forget everything* deletes the file and the key. |
| **SDK telemetry** | Switched off (`enableTelemetry: false`). |
| **What the SDK sends** | The SDK contacts Presage to check the API key, fetch its model and meter usage. Measured on the app's process with the camera on: 3.3 MB received at start, then under 8 kB sent a minute, far too little to be pictures ([details](VALIDATION.md)). Presage's documentation says that no raw video and no measured values are sent. The app never asks for pulse or breathing rate. |
| **Other services** | None. No language model, no cloud. |
| **Not a medical device** | It does not diagnose, treat or advise. It notices a yawn and shows you your own list. |

## Limits

- A yawn behind a hand is usually not counted: the mouth cannot be seen. In the clips, none of the covered yawns were counted.
- A scream held for two seconds with the mouth wide open counts as a yawn. In the first seconds of an evening, before the app has seen your face at rest, a long gasp could too.
- The SDK needs light on your face, your face inside the middle of the picture, and one face at a time. When it cannot see you, a paper cloud covers the moon and a tag says why.
- Breathing is only read when your chest is in the picture, which a laptop camera at arm's length usually does not give.
- The SDK key is checked online, so the app needs a connection when the camera starts.
- The whole evening has been run on macOS. The Windows and Linux installers are built by CI and start there with the SDK loaded, but their see-through windows have not been checked by eye on those systems.
- A one-hour window every night can use up to 30 camera hours a month; it uses less when you go to bed. Check your Presage plan's allowance.

## Build from source

```bash
git clone https://github.com/officialasishkumar/three-yawns && cd three-yawns
npm install          # also fetches the SDK's native runtime for every system (a few hundred MB)
echo 'SMARTSPECTRA_API_KEY=your-key' > .env    # optional: or paste the key in the app
npm start            # build and run
npm test             # 29 unit tests: detector, evening rules, evening window
npm run dist:mac     # or dist:win, dist:linux
```

Node 20 or newer. The code is in three parts: `src/core` (plain TypeScript, no Electron: the detector, the breath vote, the evening's rules), `src/main` (the SDK session, storage, windows) and `src/renderer` (the moon, the full-screen scene, the panel).

## Credits

- [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) (proprietary, © Presage Technologies). The installers bundle its native runtime with its licence and notices.
- Fonts: Young Serif, Kalam and Nunito, all under the SIL Open Font License.
- Why yawns: yawning becomes more frequent in the hours before sleep in both morning and evening types ([Zilli, Giganti and Salzarulo, 2007](https://pubmed.ncbi.nlm.nih.gov/17412374/)), and people often put off going to bed without any outside reason ([Kroese and others, 2014](https://pubmed.ncbi.nlm.nih.gov/24994989/)).

Code: MIT, see [LICENSE](LICENSE).
