/**
 * Development tool. Plays one clip through the SmartSpectra SDK and reports what came back:
 * how many face-landmark frames, breathing samples and flag updates, and how often each
 * framing hint was given. The metrics to ask for can be changed to see what the SDK needs
 * in view for each.
 *
 *   SMARTSPECTRA_API_KEY=... node tools/probe-sdk.cjs <clip> [metrics, e.g. 11,12,13,0] [max ms]
 */
const { SmartSpectraSDK } = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const [file, metricsArg, maxArg] = process.argv.slice(2);
const key = process.env.SMARTSPECTRA_API_KEY || '';
const metrics = (metricsArg || '11,12,13,0').split(',').map(Number);
const ms = (us) => (typeof us === 'number' ? us : us && us.toNumber ? us.toNumber() : Number(us)) / 1000;

const sdk = new SmartSpectraSDK({ apiKey: key, requestedMetrics: metrics, enableTelemetry: false });
const hints = {};
let packets = 0;
let faces = 0;
let unstable = 0;
let breath = 0;
let flags = 0;
let firstT = null;
let lastT = null;
let started = false;
let done = false;

async function finish(why) {
  if (done) return;
  done = true;
  const span = firstT === null ? 0 : (lastT - firstT) / 1000;
  console.log(
    JSON.stringify({ metrics, why, packets, faces, unstable, breath, flags, faceSpanS: +span.toFixed(1), hints }),
  );
  try {
    await sdk.stopAsync();
    await sdk.destroy();
  } catch {}
  process.exit(0);
}

sdk.on('validationStatus', (code, _ts, hint) => {
  const k = `${code} ${hint}`;
  hints[k] = (hints[k] ?? 0) + 1;
});
sdk.on('error', (code, message, retryable) => finish(`error ${code}: ${message} (retryable ${retryable})`));
sdk.on('processingStatus', (s) => {
  if (s === 3) started = true;
  if (s === 1 && started) void finish('end of file');
});
sdk.on('metrics', (buf) => {
  packets++;
  const m = decodeMetrics(buf);
  for (const lm of m.face?.landmarks ?? []) {
    if ((lm.value ?? []).length < 478) continue;
    faces++;
    if (!lm.stable) unstable++;
    const t = ms(lm.timestamp);
    if (firstT === null) firstT = t;
    lastT = t;
  }
  breath += (m.breathing?.upperTrace ?? []).length;
  flags += (m.face?.blinking ?? []).length + (m.face?.talking ?? []).length;
});
try {
  sdk.useFile(file, { interframeDelayMs: 0, maxDurationMs: maxArg ? Number(maxArg) : 0 });
  sdk.start();
} catch (e) {
  void finish(`could not start: ${e.code} ${e.message}`);
}
setTimeout(() => void finish('timeout'), 180_000);
