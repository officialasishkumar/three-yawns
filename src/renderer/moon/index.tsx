/**
 * The moon that hangs from the top of the screen all evening.
 * While it is there the camera is on; when the camera goes off, it goes too.
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../ui/theme.css';
import '../ui/scene.css';
import './moon.css';
import { api, useAppState, useCue, useLive } from '../ui/api';
import { Moon } from '../ui/Moon';
import { Defs, Hanging, StarShape } from '../ui/Scene';
import { setSound, sounds } from '../ui/sound';
import type { Hint } from '../../shared/types';

const WHY: Record<Exclude<Hint, null>, string> = {
  'no-face': "I can't see you",
  'two-faces': 'two faces here',
  'off-centre': "you're out of frame",
  'too-high': 'tilt the screen up',
  'too-low': 'tilt the screen down',
  'too-close': 'a bit close',
  'too-far': 'a bit far',
  'too-dark': 'too dark to see',
  'too-bright': 'too bright to see',
  moving: 'hold still a moment',
  turned: "you're turned away",
  tuning: 'getting ready',
  slow: 'the camera is slow',
};

function App() {
  const state = useAppState();
  const live = useLive();
  const [swing, setSwing] = useState(0);
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState(0);
  const drag = useRef<{ startX: number; winX: number; moved: boolean } | null>(null);

  useCue((c) => {
    if (c.type === 'yawn') {
      setSwing((n) => n + 1);
      if (c.stage < c.needed) sounds.yawn(c.stage);
    } else if (c.type === 'refused') {
      // A small shake of the head: seen, not counted.
      setRefused((n) => n + 1);
    }
  });

  useEffect(() => {
    if (state) setSound(state.settings.sound);
  }, [state?.settings.sound]);

  // When it has not been able to see for a few seconds, the reason drops down by itself:
  // a cloud alone does not say "tilt the screen".
  const blind = state?.sensor.status === 'cant-see' && !!state.sensor.hint && state.sensor.hint !== 'tuning';
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!blind) {
      setAsking(false);
      return;
    }
    const id = setTimeout(() => setAsking(true), 3000);
    return () => clearTimeout(id);
  }, [blind]);

  if (!state) return null;
  const t = state.tonight;
  const hidden = state.sensor.status === 'cant-see';
  const starting = state.sensor.status === 'starting';
  const trouble = state.sensor.status === 'error';

  const hover = (on: boolean) => {
    if (drag.current) return;
    setOver(on);
    void api.act({ type: 'moon-hover', on });
  };

  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { startX: e.screenX, winX: window.screenX, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.screenX - d.startX;
    if (Math.abs(dx) > 3) d.moved = true;
    if (d.moved) void api.act({ type: 'moon-drag', x: d.winX + dx });
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    if (d && !d.moved) void api.act({ type: 'open-panel' });
  };

  const label = trouble
    ? 'something is wrong'
    : starting
      ? 'waking up'
      : hidden && state.sensor.hint
        ? WHY[state.sensor.hint]
        : `${t.stage} of ${t.needed}`;

  return (
    <div class={`moon-window ${over ? 'is-over' : ''} ${asking && !over ? 'is-asking' : ''} ${t.stage >= 2 ? 'is-warm' : ''}`}>
      <Defs />
      <Hanging length={58} swing={swing}>
        <div
          class={`patch ${hidden || starting ? 'is-hidden' : ''}`}
          onMouseEnter={() => hover(true)}
          onMouseLeave={() => hover(false)}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
        >
          <svg class="patch-paper" viewBox="-66 -66 132 132" aria-hidden="true">
            <circle r={60} fill="var(--patch)" filter="url(#cut)" />
            <circle r={60} fill="none" stroke="rgba(243,227,184,.12)" stroke-width={1} />
          </svg>
          <div key={refused} class={`face ${refused ? 'shake' : ''}`}>
            <Moon lit={t.stage} needed={t.needed} size={84} live={live} />
          </div>
          <svg class="cloud" viewBox="0 0 120 60" aria-hidden="true">
            <path
              filter="url(#cut)"
              fill="#40507a"
              d="M18 46 C4 46 2 30 15 28 C14 14 34 8 42 20 C50 6 74 8 76 24 C92 18 108 30 100 42 C98 46 94 46 90 46Z"
            />
          </svg>
          {/* The honest part: a small amber star whenever the camera is on. */}
          <StarShape class="camera-star" size={15} fill="#f2b95c" />
          {state.sensor.source === 'clip' && <span class="replay hand">replay</span>}
        </div>
        <div class="tag-drop" onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}>
          <div class="thread" style={{ height: '14px' }} />
          <div class="paper tag">
            <span class="hand count">{label}</span>
            <button class="hand" onClick={() => void api.act({ type: 'pause-tonight', paused: true })}>
              stop for tonight
            </button>
          </div>
        </div>
      </Hanging>
    </div>
  );
}

render(<App />, document.getElementById('root')!);
