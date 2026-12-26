/**
 * "What the camera sees": a small window with the camera picture in true colour and a clock.
 * It sits above everything, including the dimmed screen, so the person can always check what
 * is being looked at. It only has a picture while the camera is on.
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../ui/theme.css';
import './sees.css';
import { api, useAppState, useLive } from '../ui/api';
import { Mirror } from '../ui/Mirror';
import { Defs } from '../ui/Scene';

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 250);
    return () => clearInterval(id);
  }, []);
  return <span class="clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>;
}

const STRIP_W = 392;
const STRIP_H = 56;
const STRIP_SECONDS = 20;

/**
 * The last twenty seconds of the two things being read, drawn as pencil lines: how far the
 * mouth is open (from the face landmarks) and the chest's breathing wave. Nothing is kept:
 * the lines scroll off the paper.
 */
function Signals(props: { breath: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useLive();
  const breathOn = useRef(props.breath);
  breathOn.current = props.breath;

  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    c.width = STRIP_W * ratio;
    c.height = STRIP_H * ratio;
    g.scale(ratio, ratio);
    const N = STRIP_SECONDS * 15;
    const mouth = new Float32Array(N);
    const breath = new Float32Array(N).fill(NaN);
    let raf = 0;
    let lastPush = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - lastPush < 1000 / 15) return;
      lastPush = now;
      mouth.copyWithin(0, 1);
      breath.copyWithin(0, 1);
      const l = live.current;
      mouth[N - 1] = l.seen ? l.open : 0;
      breath[N - 1] = breathOn.current && l.seen ? l.breath : NaN;

      g.clearRect(0, 0, STRIP_W, STRIP_H);
      const x = (i: number) => (i / (N - 1)) * STRIP_W;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      // Mouth: the upper half, rising as it opens. The faint line is what a yawn must reach.
      g.strokeStyle = 'rgba(42, 34, 51, 0.16)';
      g.lineWidth = 1;
      g.setLineDash([2, 5]);
      g.beginPath();
      g.moveTo(0, 5);
      g.lineTo(STRIP_W, 5);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = '#c7775f';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i < N; i++) {
        const y = 26 - mouth[i]! * 21;
        if (i === 0) g.moveTo(x(i), y);
        else g.lineTo(x(i), y);
      }
      g.stroke();
      // Breathing: the lower half. A dotted flat line when the chest is not being measured.
      g.strokeStyle = '#40507a';
      let pen = false;
      g.beginPath();
      for (let i = 0; i < N; i++) {
        const v = breath[i]!;
        if (Number.isNaN(v)) {
          pen = false;
          continue;
        }
        const y = 43 - v * 9;
        if (!pen) g.moveTo(x(i), y);
        else g.lineTo(x(i), y);
        pen = true;
      }
      g.stroke();
      if (Number.isNaN(breath[N - 1]!)) {
        g.strokeStyle = 'rgba(64, 80, 122, 0.4)';
        g.lineWidth = 1.5;
        g.setLineDash([1, 6]);
        g.beginPath();
        let from = N - 1;
        while (from > 0 && Number.isNaN(breath[from - 1]!)) from--;
        g.moveTo(x(from), 43);
        g.lineTo(STRIP_W, 43);
        g.stroke();
        g.setLineDash([]);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div class="signals">
      <canvas ref={canvas} style={{ width: `${STRIP_W}px`, height: `${STRIP_H}px` }} />
      <span class="tag hand mouth">mouth</span>
      <span class="tag hand breath">{props.breath ? 'breath' : 'breath: chest out of view'}</span>
    </div>
  );
}

function App() {
  const state = useAppState();
  if (!state) return null;
  const on = state.sensor.status === 'watching' || state.sensor.status === 'cant-see';
  return (
    <div class="sees">
      <Defs />
      <div class="frame paper">
        <Mirror width={392} height={294} tone="true" round={false} />
        {!on && <span class="hand off">the camera is off</span>}
        {on && <Signals breath={state.sensor.breath} />}
        <div class="foot">
          <span class="hand">{state.sensor.source === 'clip' ? 'a recorded clip, replayed' : 'what the camera sees'}</span>
          <Clock />
        </div>
        <button class="close hand" aria-label="Close" onClick={() => void api.act({ type: 'sees', on: false })}>
          close
        </button>
      </div>
    </div>
  );
}

render(<App />, document.getElementById('root')!);
