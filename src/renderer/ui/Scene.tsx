/** Cut-paper scenery: shared SVG filters, a hanging thread, stars, hills. */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';

/** Filters used across the app. Render once per page. */
export function Defs() {
  return (
    <svg class="defs" aria-hidden="true">
      <defs>
        {/* Scissor-cut edges: a small, fixed wobble so nothing shimmers. */}
        <filter id="cut" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="cut-big" x="-2%" y="-10%" width="104%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="2" seed="9" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="lift" x="-20%" y="-30%" width="140%" height="160%">
          <feDropShadow dx="0" dy="-5" stdDeviation="7" flood-color="#060816" flood-opacity="0.5" />
        </filter>
      </defs>
    </svg>
  );
}

function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Something hanging from the top on a thread. It sways a little all the time and swings
 * when `swing` changes (a yawn landed).
 */
export function Hanging(props: {
  /** Thread length in pixels. */
  length: number;
  /** Change this number to give it a push. */
  swing?: number;
  /** Idle sway in degrees. */
  sway?: number;
  /** Seconds for one idle sway. */
  period?: number;
  class?: string;
  children: ComponentChildren;
}) {
  const { length, swing = 0, sway = 1.1, period = 7, children } = props;
  const el = useRef<HTMLDivElement>(null);
  const push = useRef({ at: -1e9, seen: swing });

  useEffect(() => {
    if (swing !== push.current.seen) push.current = { at: performance.now(), seen: swing };
  }, [swing]);

  useEffect(() => {
    let raf = 0;
    const phase = Math.random() * 10;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (now: number) => {
      const t = now / 1000;
      const since = (now - push.current.at) / 1000;
      const kick = since < 8 ? 6.5 * Math.exp(-since / 1.5) * Math.sin((since * 2 * Math.PI) / 2.1) : 0;
      const angle = still ? 0 : sway * Math.sin(((t + phase) * 2 * Math.PI) / period) + kick;
      if (el.current) el.current.style.transform = `rotate(${angle.toFixed(3)}deg)`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [sway, period]);

  return (
    <div ref={el} class={`hanging ${props.class ?? ''}`} style={{ transformOrigin: '50% 0' }}>
      <div class="thread" style={{ height: `${length}px` }} />
      {children}
    </div>
  );
}

const STAR = 'M0 -5 C0.7 -1.4 1.4 -0.7 5 0 C1.4 0.7 0.7 1.4 0 5 C-0.7 1.4 -1.4 0.7 -5 0 C-1.4 -0.7 -0.7 -1.4 0 -5Z';

/** A scatter of four-point paper stars that twinkle on their own periods. */
export function Stars(props: { count?: number; seed?: number; class?: string; bottom?: number }) {
  const { count = 34, seed = 11, bottom = 0.7 } = props;
  const stars = useMemo(() => {
    const rnd = seeded(seed);
    return Array.from({ length: count }, () => ({
      x: rnd() * 100,
      y: rnd() * 100 * bottom,
      s: 0.45 + rnd() * rnd() * 1.5,
      d: 2.6 + rnd() * 5,
      delay: rnd() * 6,
      warm: rnd() > 0.82,
    }));
  }, [count, seed, bottom]);
  return (
    <div class={`stars ${props.class ?? ''}`} aria-hidden="true">
      {stars.map((s, i) => (
        <svg
          key={i}
          class="star"
          viewBox="-5 -5 10 10"
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: `${10 * s.s}px`,
            height: `${10 * s.s}px`,
            animationDuration: `${s.d}s`,
            animationDelay: `-${s.delay}s`,
          }}
        >
          <path d={STAR} fill={s.warm ? '#f2b95c' : '#f3e3b8'} />
        </svg>
      ))}
    </div>
  );
}

export function StarShape(props: { size: number; fill?: string; stroke?: string; class?: string }) {
  return (
    <svg class={props.class} width={props.size} height={props.size} viewBox="-6 -6 12 12" aria-hidden="true">
      <path d={STAR} fill={props.fill ?? 'none'} stroke={props.stroke ?? 'none'} stroke-width={0.9} stroke-linejoin="round" />
    </svg>
  );
}

/**
 * Hills in four sheets of paper, with pines, a small house and an owl.
 * `up` raises them from below the edge, one sheet after another.
 * `asleep` puts the house light out and closes the owl's eyes.
 */
export function Hills(props: { up?: boolean; asleep?: boolean; class?: string; glow?: boolean }) {
  const { up = true, asleep = false, glow = true } = props;
  return (
    <div class={`hills ${up ? 'is-up' : ''} ${asleep ? 'is-asleep' : ''} ${props.class ?? ''}`} aria-hidden="true">
      {glow && <div class="horizon" />}
      <svg class="sheet sheet-1" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        <g filter="url(#lift)">
          <path
            filter="url(#cut-big)"
            fill="#40507a"
            d="M-20 262 C110 212 250 196 372 236 S596 306 760 244 S1004 152 1164 204 S1440 286 1620 222 V440 H-20Z"
          />
        </g>
      </svg>
      <svg class="sheet sheet-2" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        <g filter="url(#lift)">
          <path
            filter="url(#cut-big)"
            fill="#2c3a5e"
            d="M-20 306 C150 262 300 304 462 292 S720 222 900 272 S1180 342 1340 292 S1520 252 1620 274 V440 H-20Z"
          />
          {/* the house */}
          <g transform="translate(1012 252) rotate(-4)">
            <path fill="#1b2440" d="M-34 0 L0 -30 L34 0 L27 0 L27 34 L-27 34 L-27 0Z" />
            <path fill="#1b2440" d="M14 -30 h10 v18 h-10z" />
            <rect class="window" x={-8} y={8} width={15} height={15} rx={1.5} />
            <path stroke="#1b2440" stroke-width={2} d="M-0.5 8 v15 M-8 15.5 h15" />
          </g>
          {/* pines */}
          <g fill="#1b2440">
            <path d="M300 300 l16 -44 l16 44z M304 276 l12 -34 l12 34z M308 254 l8 -24 l8 24z" />
            <path d="M352 304 l12 -32 l12 32z M355 286 l9 -26 l9 26z" />
            <path d="M1148 304 l14 -40 l14 40z M1152 282 l10 -30 l10 30z M1155 262 l7 -20 l7 20z" />
          </g>
        </g>
      </svg>
      <svg class="sheet sheet-3" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        <g filter="url(#lift)">
          <path
            filter="url(#cut-big)"
            fill="#1b2440"
            d="M-20 352 C200 312 380 362 560 346 S860 302 1040 342 S1360 392 1620 332 V440 H-20Z"
          />
          {/* a bare branch with the owl on it */}
          <g transform="translate(468 300)">
            <path fill="none" stroke="#0e1326" stroke-width={5} stroke-linecap="round" d="M0 52 C4 30 2 14 10 -8 M8 0 C22 -6 34 -8 50 -6 M5 22 C-8 14 -16 10 -28 10" />
            <g transform="translate(34 -22)">
              <path fill="#0e1326" d="M-11 16 C-15 2 -12 -12 -7 -15 L-9 -21 L-3 -16 C-1 -17 1 -17 3 -16 L9 -21 L7 -15 C12 -12 15 2 11 16Z" />
              <g class="owl-open" fill="#f2b95c">
                <circle cx={-4.4} cy={-7} r={2.5} />
                <circle cx={4.4} cy={-7} r={2.5} />
              </g>
              <g class="owl-shut" fill="none" stroke="#f2b95c" stroke-width={1.4} stroke-linecap="round">
                <path d="M-6.8 -7 Q-4.4 -5 -2 -7" />
                <path d="M2 -7 Q4.4 -5 6.8 -7" />
              </g>
            </g>
          </g>
        </g>
      </svg>
      <svg class="sheet sheet-4" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        <g filter="url(#lift)">
          <path
            filter="url(#cut-big)"
            fill="#0e1326"
            d="M-20 398 C240 372 500 402 760 390 S1240 374 1620 394 V440 H-20Z"
          />
        </g>
      </svg>
    </div>
  );
}
