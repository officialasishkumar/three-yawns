/** Pieces the panel's screens share: the list on its tag, the evening arc, the round mirror. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, clockHm } from '../ui/api';
import { sounds } from '../ui/sound';
import type { EveningWindow } from '../../core/window';

export const MAX_LINES = 7;

/**
 * The bedtime list, written on a paper tag. Enter starts the next line, Backspace on an
 * empty line removes it. The app never suggests what to write: the words are the person's own.
 */
export function ListEditor(props: { list: string[]; onChange: (list: string[]) => void; autoFocus?: boolean; rows?: number }) {
  const { list, onChange, autoFocus = false, rows = 3 } = props;
  const [lines, setLines] = useState<string[]>(() => pad(list, rows));
  const box = useRef<HTMLDivElement>(null);

  function pad(l: string[], min: number): string[] {
    const out = [...l];
    while (out.length < min) out.push('');
    return out;
  }

  useEffect(() => {
    if (autoFocus) box.current?.querySelector('input')?.focus();
  }, [autoFocus]);

  const commit = (next: string[]) => {
    setLines(next);
    onChange(next.map((x) => x.trim()).filter(Boolean));
  };
  const focus = (i: number) => {
    requestAnimationFrame(() => box.current?.querySelectorAll('input')[i]?.focus());
  };

  return (
    <div class="paper list-editor" ref={box}>
      <span class="hole" />
      {lines.map((line, i) => (
        <label class="row" key={i}>
          <span class="bullet" />
          <input
            class="hand"
            value={line}
            maxLength={40}
            spellcheck={false}
            aria-label={`Line ${i + 1} of your bedtime list`}
            onInput={(e) => commit(lines.map((x, j) => (j === i ? (e.target as HTMLInputElement).value : x)))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (i === lines.length - 1 && lines.length < MAX_LINES && line.trim()) {
                  setLines([...lines, '']);
                }
                focus(Math.min(i + 1, MAX_LINES - 1));
              } else if (e.key === 'Backspace' && line === '' && lines.length > 1) {
                e.preventDefault();
                commit(lines.filter((_, j) => j !== i));
                focus(Math.max(0, i - 1));
              }
            }}
          />
        </label>
      ))}
    </div>
  );
}

// The arc runs from six in the evening to three in the morning.
const ARC_FROM = 18 * 60;
const ARC_SPAN = 9 * 60;
const STEP = 15;

function toArc(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  let minutes = (h ?? 0) * 60 + (m ?? 0);
  if (minutes < ARC_FROM - 6 * 60) minutes += 24 * 60;
  return Math.max(0, Math.min(1, (minutes - ARC_FROM) / ARC_SPAN));
}
function fromArc(k: number): string {
  const minutes = (ARC_FROM + Math.round((k * ARC_SPAN) / STEP) * STEP) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The evening as one arc across the sky: drag the two stars to say when to watch. */
export function EveningArc(props: { value: EveningWindow; onChange: (w: EveningWindow) => void }) {
  const { value, onChange } = props;
  const svg = useRef<SVGSVGElement>(null);
  const grab = useRef<'start' | 'end' | null>(null);
  const W = 560;
  const H = 226;
  const cx = W / 2;
  const cy = 340;
  const r = 310;
  const a0 = (-150 * Math.PI) / 180;
  const a1 = (-30 * Math.PI) / 180;
  const at = (k: number) => {
    const a = a0 + (a1 - a0) * k;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  };
  const s = toArc(value.start);
  const e = Math.max(s + STEP / ARC_SPAN, toArc(value.end));
  const ps = at(s);
  const pe = at(e);
  const arc = (k0: number, k1: number) => {
    const p0 = at(k0);
    const p1 = at(k1);
    return `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A${r} ${r} 0 0 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  };

  const place = (ev: PointerEvent) => {
    if (!grab.current || !svg.current) return;
    const box = svg.current.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * W;
    const y = ((ev.clientY - box.top) / box.height) * H;
    const a = Math.atan2(y - cy, x - cx);
    let k = (a - a0) / (a1 - a0);
    k = Math.max(0, Math.min(1, k));
    const gap = (2 * STEP) / ARC_SPAN;
    if (grab.current === 'start') onChange({ start: fromArc(Math.min(k, e - gap)), end: value.end });
    else onChange({ start: value.start, end: fromArc(Math.max(k, s + gap)) });
  };
  const nudge = (which: 'start' | 'end', by: number) => {
    const gap = (2 * STEP) / ARC_SPAN;
    const k = (which === 'start' ? s : e) + (by * STEP) / ARC_SPAN;
    if (which === 'start') onChange({ start: fromArc(Math.max(0, Math.min(k, e - gap))), end: value.end });
    else onChange({ start: value.start, end: fromArc(Math.min(1, Math.max(k, s + gap))) });
  };

  const handle = (which: 'start' | 'end', p: { x: number; y: number }, label: string) => (
    <g
      class="arc-handle"
      transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
      tabIndex={0}
      role="slider"
      aria-label={which === 'start' ? 'Start watching at' : 'Stop watching at'}
      aria-valuetext={label}
      onPointerDown={(ev) => {
        grab.current = which;
        (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
        sounds.tap();
      }}
      onPointerMove={place}
      onPointerUp={() => (grab.current = null)}
      onKeyDown={(ev) => {
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') nudge(which, -1);
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') nudge(which, 1);
      }}
    >
      <circle r={22} fill="transparent" />
      <path
        d="M0 -14 C2 -4 4 -2 14 0 C4 2 2 4 0 14 C-2 4 -4 2 -14 0 C-4 -2 -2 -4 0 -14Z"
        fill="#f2b95c"
        stroke="#d9963a"
        stroke-width={1}
      />
      <text class="hand" x={which === 'start' ? -8 : 8} y={-20} text-anchor={which === 'start' ? 'end' : 'start'}>
        {label}
      </text>
    </g>
  );

  return (
    <svg ref={svg} class="arc" viewBox={`0 0 ${W} ${H}`} width={W} height={H}>
      <path d={arc(0, 1)} class="arc-night" />
      <path d={arc(s, e)} class="arc-watch" />
      {/* the sun going down on the left, a small moon on the right */}
      <g transform={`translate(${at(0).x - 6} ${at(0).y + 24})`} class="arc-end">
        <path d="M-13 0 A13 13 0 0 1 13 0Z" fill="#c7775f" />
        <path d="M-20 0 H20" stroke="#c7775f" stroke-width={2} stroke-linecap="round" />
      </g>
      <g transform={`translate(${at(1).x + 6} ${at(1).y + 16})`} class="arc-end">
        <circle r={10} fill="#f3e3b8" />
        <circle r={10} cx={-6} cy={-3} fill="#141a33" />
      </g>
      {handle('start', ps, clockHm(value.start))}
      {handle('end', pe, clockHm(value.end))}
    </svg>
  );
}

/**
 * What the camera sees, in a round paper frame, in two tones.
 * Shown only while the person is setting up or testing, so they see what is being looked at.
 */
export function Mirror(props: { size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    void api.act({ type: 'preview', on: true });
    const off = api.onPreview((f) => {
      const c = canvas.current;
      if (!c) return;
      const g = c.getContext('2d');
      if (!g) return;
      const side = Math.min(f.width, f.height);
      if (c.width !== side) {
        c.width = side;
        c.height = side;
      }
      const x0 = Math.floor((f.width - side) / 2);
      const y0 = Math.floor((f.height - side) / 2);
      const img = g.createImageData(side, side);
      const d = img.data;
      // Night blue in the shadows, moon cream in the light; mirrored like a mirror.
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          const s = ((y + y0) * f.width + (x0 + side - 1 - x)) * 4;
          const l = (f.data[s]! * 0.3 + f.data[s + 1]! * 0.59 + f.data[s + 2]! * 0.11) / 255;
          const k = l * l * (3 - 2 * l);
          const o = (y * side + x) * 4;
          d[o] = 27 + (243 - 27) * k;
          d[o + 1] = 36 + (227 - 36) * k;
          d[o + 2] = 64 + (184 - 64) * k;
          d[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      setLive(true);
    });
    return () => {
      off();
      void api.act({ type: 'preview', on: false });
    };
  }, []);

  return (
    <div class={`mirror ${live ? 'is-live' : ''}`} style={{ width: `${props.size}px`, height: `${props.size}px` }}>
      <canvas ref={canvas} />
    </div>
  );
}

/** A hand-drawn on/off switch. */
export function Switch(props: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      class={`switch ${props.on ? 'is-on' : ''}`}
      role="switch"
      aria-checked={props.on}
      onClick={() => {
        sounds.tap();
        props.onChange(!props.on);
      }}
    >
      <span class="switch-track">
        <span class="switch-knob" />
      </span>
      <span class="hand">{props.label}</span>
    </button>
  );
}
