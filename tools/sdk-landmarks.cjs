/**
 * Development tool. Plays recorded clips through the SmartSpectra SDK itself (its file input)
 * and writes what the SDK reports, in the same form as tools/landmarks_from_clips.py, plus the
 * chest breathing waveform and the blink and talking flags. With these files
 * `node tools/run.mjs eval-clips` scores the detector on the SDK's own output.
 *
 *   SMARTSPECTRA_API_KEY=... node tools/sdk-landmarks.cjs <clips-dir> <out-dir> [name-filter]
 *
 * METRICS=11,12,13 asks for the face only (no chest breathing); REALTIME=1 plays at normal speed.
 * Times are the clip's own playback position, so they line up with the hand labels.
 */
const fs = require('node:fs');
const path = require('node:path');
const { SmartSpectraSDK } = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const USED = [13, 14, 61, 291, 33, 133, 159, 145, 158, 153, 263, 362, 386, 374, 385, 380, 1, 168, 152];
const [clipsDir, outDir, filter] = process.argv.slice(2);
const key = process.env.SMARTSPECTRA_API_KEY;
const METRICS = (process.env.METRICS || '11,12,13,0').split(',').map(Number);
const REALTIME = process.env.REALTIME === '1';
if (!key || !clipsDir || !outDir) {
  console.error('usage: SMARTSPECTRA_API_KEY=... node tools/sdk-landmarks.cjs <clips-dir> <out-dir> [name-filter]');
  process.exit(2);
}
const ms = (us) => (typeof us === 'number' ? us : us && us.toNumber ? us.toNumber() : Number(us)) / 1000;

function run(file) {
  return new Promise((resolve) => {
    const rows = [];
    const breath = [];
    const flags = [];
    const hints = {};
    const hintRows = [];
    let lastHint = null;
    let started = false;
    const sdk = new SmartSpectraSDK({ apiKey: key, requestedMetrics: METRICS, enableTelemetry: false });
    const at = (ts) => Math.round(ms(ts));
    const finish = async (why) => {
      try {
        await sdk.stopAsync();
        await sdk.destroy();
      } catch {}
      resolve({ rows, breath, flags, hints, hintRows, why });
    };
    sdk.on('validationStatus', (code, ts) => {
      hints[code] = (hints[code] ?? 0) + 1;
      if (code !== lastHint) hintRows.push({ t: at(ts), code });
      lastHint = code;
    });
    sdk.on('error', (code, message) => finish(`error ${code}: ${message}`));
    sdk.on('processingStatus', (s) => {
      if (s === 3) started = true;
      if (s === 1 && started) void finish('end of file');
    });
    sdk.on('metrics', (buf) => {
      const m = decodeMetrics(buf);
      for (const lm of m.face?.landmarks ?? []) {
        const pts = lm.value ?? [];
        if (pts.length < 478) {
          rows.push({ t: at(lm.timestamp), p: null });
          continue;
        }
        const p = {};
        for (const i of USED) p[i] = [Math.round(pts[i].x * 10) / 10, Math.round(pts[i].y * 10) / 10];
        rows.push({ t: at(lm.timestamp), p, stable: !!lm.stable });
      }
      for (const s of m.breathing?.upperTrace ?? []) breath.push({ t: at(s.timestamp), v: s.value, stable: !!s.stable });
      for (const b of m.face?.blinking ?? []) flags.push({ t: at(b.timestamp), blinking: !!b.detected });
      for (const k of m.face?.talking ?? []) flags.push({ t: at(k.timestamp), talking: !!k.detected });
    });
    try {
      sdk.useFile(file, { interframeDelayMs: REALTIME ? 33 : 0 });
      sdk.start();
    } catch (e) {
      void finish(`could not start: ${e.code} ${e.message}`);
    }
  });
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of fs.readdirSync(clipsDir).filter((n) => n.endsWith('.mp4') && (!filter || n.includes(filter))).sort()) {
    const base = path.join(outDir, name.replace('.mp4', ''));
    if (fs.existsSync(`${base}.jsonl`)) continue;
    const r = await run(path.join(clipsDir, name));
    if (r.rows.length === 0) {
      console.log(`${name}: nothing (${r.why})`);
      if (r.why.startsWith('error') || r.why.startsWith('could not')) break;
      continue;
    }
    fs.writeFileSync(`${base}.jsonl`, r.rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
    fs.writeFileSync(`${base}.breath.jsonl`, r.breath.map((x) => JSON.stringify(x)).join('\n') + '\n');
    fs.writeFileSync(`${base}.flags.jsonl`, r.flags.map((x) => JSON.stringify(x)).join('\n') + '\n');
    fs.writeFileSync(`${base}.hints.jsonl`, r.hintRows.map((x) => JSON.stringify(x)).join('\n') + '\n');
    const span = r.rows.length ? ((r.rows[r.rows.length - 1].t - r.rows[0].t) / 1000).toFixed(1) : '0';
    console.log(`${name}: ${r.rows.length} face frames over ${span} s, ${r.breath.length} breath samples, ${r.flags.length} flag updates, hints ${JSON.stringify(r.hints)} (${r.why})`);
  }
  process.exit(0);
})();
