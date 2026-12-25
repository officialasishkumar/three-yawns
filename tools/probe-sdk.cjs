const sdkMod = require('@smartspectra/node-sdk');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');
const key = process.env.SMARTSPECTRA_API_KEY || process.argv[3] || '';
const sdk = new sdkMod.SmartSpectraSDK({ apiKey: key, requestedMetrics: [11, 12, 13, 0], enableTelemetry: false });
let n = 0, faces = 0, breath = 0, first = null;
sdk.on('processingStatus', (s) => console.log('status', s));
sdk.on('validationStatus', (c, ts, hint) => { if (n < 5 || c !== 0) console.log('validation', c, hint); });
sdk.on('error', (c, m, r) => console.log('ERROR', c, m, 'retryable', r));
sdk.on('metrics', (buf) => {
  n++;
  const m = decodeMetrics(buf);
  const lm = m.face?.landmarks ?? [];
  faces += lm.length;
  breath += (m.breathing?.upperTrace ?? []).length;
  if (!first && lm.length) { first = lm[0]; console.log('first landmarks', lm[0].value.length, 'stable', lm[0].stable, 'ts', String(lm[0].timestamp), 'pt0', JSON.stringify(lm[0].value[0])); }
});
try {
  sdk.useFile(process.argv[2], { interframeDelayMs: 0, maxDurationMs: 12000 });
  sdk.start();
  console.log('started');
} catch (e) { console.log('START THREW', e.code, e.message, 'retryable', e.retryable); }
setTimeout(async () => { console.log('packets', n, 'landmark frames', faces, 'breath samples', breath); try { await sdk.stopAsync(); await sdk.destroy(); } catch (e) { console.log('stop err', e.message); } process.exit(0); }, 15000);
