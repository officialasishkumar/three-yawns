/**
 * The paper moon.
 *
 * A cream disc with a dark disc over it. The dark one slides off by one share per yawn.
 * Its face is drawn twice (dark ink on the lit part, pale on the shaded part) and follows
 * the person in front of the camera: the mouth opens with theirs, the eyes narrow with
 * theirs, and the glow swells with their breathing.
 *
 * Everything that moves is driven from one animation loop that writes straight to the SVG,
 * so the thirty updates a second from the camera never re-render the page.
 */
import { useEffect, useId, useRef } from 'preact/hooks';

export interface MoonLive {
  /** Mouth opening, 0 to 1. */
  open: number;
  /** Eye openness, 1 = resting. */
  eyes: number;
  /** Chest waveform, about -1 to 1. */
  breath: number;
}

export interface MoonProps {
  /** Shares lit so far. */
  lit: number;
  /** Shares that make it full. */
  needed: number;
  /** Diameter of the disc in CSS pixels. */
  size: number;
  /** Latest values from the camera. A ref, so new values do not re-render. */
  live?: { current: MoonLive };
  /** Eyes shut, mouth still. */
  asleep?: boolean;
  /** Yawn by itself every few seconds (yawns are catching). */
  yawnsAlone?: boolean;
  /** Hide the face (a small moon in a list). */
  plain?: boolean;
  /** Fainter rings and no glow. */
  quiet?: boolean;
}

const R = 40;
const SLIDE = { x: -0.94, y: -0.34 };

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

export function Moon(props: MoonProps) {
  const { lit, needed, size, live, asleep = false, yawnsAlone = false, plain = false, quiet = false } = props;
  const id = useId().replace(/:/g, '');
  const root = useRef<SVGSVGElement>(null);
  const target = useRef({ lit, needed, asleep, yawnsAlone });
  target.current = { lit, needed, asleep, yawnsAlone };

  useEffect(() => {
    const svg = root.current;
    if (!svg) return;
    const q = <T extends Element>(sel: string) => Array.from(svg.querySelectorAll<T>(sel));
    const shades = q<SVGCircleElement>('[data-shade]');
    const halo = svg.querySelector<SVGCircleElement>('[data-halo]');
    const bloom = svg.querySelector<SVGCircleElement>('[data-bloom]');
    const eyeDots = q<SVGEllipseElement>('[data-eye]');
    const eyeArcs = q<SVGPathElement>('[data-lid]');
    const smiles = q<SVGPathElement>('[data-smile]');
    const mouths = q<SVGEllipseElement>('[data-mouth]');

    // A spring for the slide, so it overshoots a little and settles.
    let pos = target.current.lit / target.current.needed;
    let vel = 0;
    let open = 0;
    let eyes = 1;
    let breath = 0;
    let bloomLeft = 0;
    let lastLit = target.current.lit;
    let nextBlink = performance.now() + 2500 + Math.random() * 3000;
    let blinkUntil = 0;
    let last = performance.now();
    let raf = 0;
    const born = last;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = target.current;

      const goal = Math.max(0, Math.min(1, t.lit / t.needed));
      if (t.lit > lastLit) bloomLeft = 0.9;
      lastLit = t.lit;
      // Lighting up is springy; waning is slow and smooth.
      const stiff = goal >= pos ? 38 : 6;
      const damp = goal >= pos ? 7.5 : 5;
      vel += ((goal - pos) * stiff - vel * damp) * dt;
      pos += vel * dt;

      const liveNow = live?.current;
      let wantOpen = liveNow?.open ?? 0;
      let wantEyes = liveNow?.eyes ?? 1;
      const wantBreath = liveNow?.breath ?? Math.sin((now - born) / 2300) * 0.5;
      if (t.yawnsAlone && wantOpen < 0.15) {
        // One slow yawn every eight seconds: open, hold, close.
        const p = ((now - born) / 1000) % 8;
        const y = p < 1.4 ? p / 1.4 : p < 3.2 ? 1 : p < 4.2 ? 1 - (p - 3.2) : 0;
        wantOpen = y * y * (3 - 2 * y);
        wantEyes = 1 - 0.75 * wantOpen;
      }
      if (t.asleep) {
        wantOpen = 0;
        wantEyes = 0;
      }
      open = lerp(open, wantOpen, 1 - Math.exp(-dt * 14));
      eyes = lerp(eyes, wantEyes, 1 - Math.exp(-dt * 10));
      breath = lerp(breath, wantBreath, 1 - Math.exp(-dt * 6));

      if (!t.asleep && now > nextBlink) {
        blinkUntil = now + 130;
        nextBlink = now + 3200 + Math.random() * 4200;
      }
      // A wide mouth squeezes the eyes, the way a yawn does.
      let lid = Math.max(0, Math.min(1, (eyes - 0.45) / 0.5)) * (1 - 0.9 * Math.max(0, open - 0.25) / 0.75);
      if (now < blinkUntil) lid = 0;

      const d = pos * (2 * R + 6);
      for (const s of shades) {
        s.setAttribute('cx', (SLIDE.x * d).toFixed(2));
        s.setAttribute('cy', (SLIDE.y * d).toFixed(2));
      }
      if (halo) {
        const glow = Math.max(0, Math.min(1, pos));
        halo.setAttribute('r', (R + 16 + 7 * breath + 10 * glow).toFixed(2));
        halo.style.opacity = (0.16 + 0.5 * glow + 0.1 * breath).toFixed(3);
      }
      if (bloom) {
        bloomLeft = Math.max(0, bloomLeft - dt);
        bloom.style.opacity = (bloomLeft * 0.55).toFixed(3);
        bloom.setAttribute('r', (R + 2 + (0.9 - bloomLeft) * 22).toFixed(2));
      }
      const shut = lid < 0.22;
      for (const e of eyeDots) {
        e.style.display = shut ? 'none' : '';
        e.setAttribute('ry', (3.1 * lid).toFixed(2));
      }
      for (const a of eyeArcs) a.style.display = shut ? '' : 'none';
      const wide = open > 0.1;
      for (const s of smiles) s.style.display = wide ? 'none' : '';
      for (const m of mouths) {
        m.style.display = wide ? '' : 'none';
        m.setAttribute('rx', (3.6 + 3.2 * open).toFixed(2));
        m.setAttribute('ry', (1 + 9.5 * open).toFixed(2));
        m.setAttribute('cy', (15 + 2.5 * open).toFixed(2));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [live]);

  const face = (tone: string) => (
    <g fill={tone} stroke={tone}>
      <ellipse data-eye cx={-13} cy={-4} rx={3.1} ry={3.1} stroke="none" />
      <ellipse data-eye cx={13} cy={-4} rx={3.1} ry={3.1} stroke="none" />
      <path data-lid d="M-17.5 -4.5 Q-13 -0.5 -8.5 -4.5" fill="none" stroke-width={2.2} stroke-linecap="round" />
      <path data-lid d="M8.5 -4.5 Q13 -0.5 17.5 -4.5" fill="none" stroke-width={2.2} stroke-linecap="round" />
      <path data-smile d="M-5.5 13.5 Q0 17.5 5.5 13.5" fill="none" stroke-width={2.2} stroke-linecap="round" />
      <ellipse data-mouth cx={0} cy={15} rx={3.6} ry={1} stroke="none" />
    </g>
  );

  const start = (lit / needed) * (2 * R + 6);
  return (
    <svg ref={root} class="moon" width={size} height={size} viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} aria-hidden="true">
      <defs>
        <clipPath id={`${id}d`}>
          <circle r={R} />
        </clipPath>
        <clipPath id={`${id}s`}>
          <circle data-shade r={R + 1.5} cx={SLIDE.x * start} cy={SLIDE.y * start} />
        </clipPath>
        <radialGradient id={`${id}h`}>
          <stop offset="0.55" stop-color="#f3e3b8" stop-opacity="0.55" />
          <stop offset="1" stop-color="#f3e3b8" stop-opacity="0" />
        </radialGradient>
      </defs>
      {!quiet && <circle data-halo r={R + 18} fill={`url(#${id}h)`} style={{ opacity: 0.2 }} />}
      <circle data-bloom r={R + 2} fill="none" stroke="#f3e3b8" stroke-width={2} style={{ opacity: 0 }} />
      {!quiet && (
        <g fill="none" stroke="#f3e3b8" stroke-width={0.6}>
          <circle r={R + 7} opacity={0.22} />
          <circle r={R + 15} opacity={0.1} />
        </g>
      )}
      <g filter="url(#cut)">
        <circle r={R} fill="#f3e3b8" />
        <g fill="#e2cf9d">
          <circle cx={-19} cy={-21} r={6.5} />
          <circle cx={22} cy={-14} r={3.6} />
          <circle cx={17} cy={22} r={5.2} />
          <circle cx={-24} cy={12} r={2.8} />
        </g>
        {!plain && (
          <g>
            <g fill="#c7775f" opacity={0.3}>
              <circle cx={-22} cy={6} r={4.6} />
              <circle cx={22} cy={6} r={4.6} />
            </g>
            {face('#2a2233')}
          </g>
        )}
        <g clip-path={`url(#${id}d)`}>
          {/* the dark sheet lies on top of the cream one, so it casts a soft shadow on it */}
          <g transform="translate(2.2 2.6)" opacity={0.34} style={{ filter: 'blur(2.2px)' }}>
            <circle data-shade r={R + 1.5} cx={SLIDE.x * start} cy={SLIDE.y * start} fill="#5a4a22" />
          </g>
          <circle data-shade r={R + 1.5} cx={SLIDE.x * start} cy={SLIDE.y * start} fill="#1b2440" />
          <g clip-path={`url(#${id}s)`}>
            <g fill="#141a33">
              <circle cx={-19} cy={-21} r={6.5} />
              <circle cx={22} cy={-14} r={3.6} />
              <circle cx={17} cy={22} r={5.2} />
              <circle cx={-24} cy={12} r={2.8} />
            </g>
            {!plain && face('#8d9cc4')}
          </g>
        </g>
      </g>
    </svg>
  );
}
