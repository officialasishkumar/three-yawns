/**
 * The landing page. It is the app's own evening, played by scrolling: the night gets later,
 * the moon fills by thirds, the page warms, then dusk falls and the list unrolls.
 * It is drawn with the same moon, hills and stars as the app.
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../src/renderer/ui/theme.css';
import '../src/renderer/ui/scene.css';
import './site.css';
import { Moon, type MoonLive } from '../src/renderer/ui/Moon';
import { Defs, Hanging, Hills, Stars, StarShape } from '../src/renderer/ui/Scene';
import { sounds } from '../src/renderer/ui/sound';

const REPO = 'https://github.com/officialasishkumar/three-yawns';
const LATEST = `${REPO}/releases/latest/download`;
const FILES = {
  mac: { label: 'Mac', note: 'Apple silicon', file: 'Three-Yawns-mac-arm64.dmg' },
  win: { label: 'Windows', note: '10 and 11', file: 'Three-Yawns-win-x64.exe' },
  linux: { label: 'Linux', note: 'AppImage', file: 'Three-Yawns-linux-x86_64.AppImage' },
} as const;
type Os = keyof typeof FILES;

/** Filled in when the film is published. */
const FILM_URL: string | null = 'https://youtu.be/7V1w0ce7SuY';

const LIST = ['moisturiser', 'magnesium', 'glass of water'];
const CLOCK = ['11:34 pm', '11:41 pm', '11:47 pm', '11:52 pm'];

function guessOs(): Os {
  const p = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (p.includes('win')) return 'win';
  if (p.includes('linux') && !p.includes('android')) return 'linux';
  return 'mac';
}

function onPhone(): boolean {
  return /android|iphone|ipad|mobile/i.test(navigator.userAgent);
}

function Download(props: { os: Os; big?: boolean }) {
  const f = FILES[props.os];
  // It is a desktop app: on a phone, point at the downloads instead of starting one.
  if (typeof navigator !== 'undefined' && onPhone()) {
    return (
      <a class={`press ${props.big ? 'is-big' : ''}`} href="#get">
        Get it for your computer
      </a>
    );
  }
  return (
    <a class={`press ${props.big ? 'is-big' : ''}`} href={`${LATEST}/${f.file}`}>
      Download for {f.label}
    </a>
  );
}

/** The evening, played by scrolling. */
function Evening() {
  const wrap = useRef<HTMLDivElement>(null);
  const live = useRef<MoonLive>({ open: 0, eyes: 1, breath: 0 });
  const [step, setStep] = useState(0);
  const [swing, setSwing] = useState(0);
  const [ticked, setTicked] = useState<boolean[]>(LIST.map(() => false));
  const heard = useRef(false);
  const os = useRef<Os>('mac');
  const [, redraw] = useState(0);

  useEffect(() => {
    os.current = guessOs();
    redraw(1);
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = -1;
    const read = () => {
      const el = wrap.current;
      if (el) {
        const total = el.offsetHeight - window.innerHeight;
        const p = Math.max(0, Math.min(3.999, (-el.getBoundingClientRect().top / total) * 4));
        const s = Math.floor(p);
        // The moon yawns as each new hour arrives: mouth open around the boundary, eyes squeezed.
        const near = Math.min(Math.abs(p - Math.round(p)), 0.5);
        const at = Math.round(p);
        const yawn = at >= 1 && at <= 3 ? Math.max(0, 1 - near / 0.16) : 0;
        live.current = { open: yawn * yawn * (3 - 2 * yawn), eyes: 1 - 0.8 * yawn, breath: Math.sin(performance.now() / 1900) * 0.6 };
        if (s !== last) {
          if (s > last && last >= 0) {
            setSwing((n) => n + 1);
            if (heard.current) sounds.yawn(s);
          }
          last = s;
          setStep(s);
        }
      }
      raf = requestAnimationFrame(read);
    };
    raf = requestAnimationFrame(read);
    return () => cancelAnimationFrame(raf);
  }, []);

  const done = ticked.every(Boolean);
  const night = step >= 3;
  const tick = (i: number) => {
    heard.current = true;
    setTicked((now) => {
      const next = now.map((t, j) => (j === i ? !t : t));
      if (next[i]) sounds.tick(next.filter(Boolean).length - 1, LIST.length);
      else sounds.untick();
      return next;
    });
  };

  const heads = [
    'Three yawns, and your laptop sends you to bed.',
    'One yawn.',
    'Two yawns.',
    '',
  ];
  const notes = [
    "a small app for the hour you keep ignoring",
    'it noticed. nothing else happens yet.',
    'your screen slowly warms.',
    '',
  ];

  return (
    <div class="evening" ref={wrap}>
      <div class={`stage step-${step} ${night ? 'is-night' : ''} ${done && night ? 'is-done' : ''}`}>
        <Stars count={54} seed={8} bottom={0.66} />
        <div class="warm" />
        <div class="dusk" />
        <Hills up asleep={done && night} />

        <div class="hang">
          <Hanging length={night ? 34 : 92} swing={swing}>
            <div class="the-moon">
              <Moon lit={Math.min(step, 3)} needed={3} size={170} live={live} asleep={done && night} yawnsAlone={step === 0} />
            </div>
            <div class="list-drop">
              <div class="thread" style={{ height: '30px' }} />
              <div class="paper list">
                <span class="hole" />
                {LIST.map((text, i) => (
                  <button class={`tick ${ticked[i] ? 'is-done' : ''}`} key={i} aria-pressed={ticked[i]} onClick={() => tick(i)}>
                    <span class="tick-star">
                      <StarShape class="outline" size={30} stroke="#2a2233" />
                      <StarShape class="fill" size={30} fill="#f2b95c" stroke="#d9963a" />
                    </span>
                    <span class="hand">{text}</span>
                  </button>
                ))}
                <div class="goodnight">
                  <div>
                    <span class="display">Goodnight.</span>
                    <span class="hand">close the lid</span>
                  </div>
                </div>
              </div>
            </div>
          </Hanging>
        </div>

        <div class="clock-tag">
          <Hanging length={46} sway={1.6} period={6.5}>
            <div class="paper clock">
              <span class="hole" />
              <span class="hand">{CLOCK[step]}</span>
            </div>
          </Hanging>
        </div>

        <div class="copy" key={step}>
          {heads[step] && <h1 class="display">{heads[step]}</h1>}
          {notes[step] && <p class="hand note">{notes[step]}</p>}
          {step === 0 && (
            <div class="actions">
              <Download os={os.current} big />
              <a class="quiet" href="#get">
                Windows, Linux and the code
              </a>
            </div>
          )}
        </div>

        {night && (
          <p class="hand caption">
            {done ? 'that is the whole app.' : 'the third one. your own list, in your own words. tick it off.'}
          </p>
        )}
        {step === 0 && <p class="hand hint">scroll. it's getting late.</p>}
      </div>
    </div>
  );
}

/** A toy version of the rule that matters most: a yawn is held. */
function HoldTheMoon() {
  const live = useRef<MoonLive>({ open: 0, eyes: 1, breath: 0 });
  const [lit, setLit] = useState(0);
  const [said, setSaid] = useState('press and hold the moon');
  const [swing, setSwing] = useState(0);
  const down = useRef(0);
  const raf = useRef(0);
  const counted = useRef(false);

  const loop = () => {
    const held = down.current ? performance.now() - down.current : 0;
    const k = down.current ? Math.min(1, held / 700) : Math.max(0, live.current.open - 0.08);
    live.current = { open: k, eyes: 1 - 0.8 * k, breath: 0.4 * Math.sin(performance.now() / 1500) };
    if (down.current && held >= 1000 && !counted.current) {
      counted.current = true;
      setLit((n) => {
        const next = n >= 3 ? 1 : n + 1;
        sounds.yawn(next);
        return next;
      });
      setSwing((n) => n + 1);
      setSaid('held for a second: that counts');
    }
    if (down.current || live.current.open > 0.01) raf.current = requestAnimationFrame(loop);
  };
  const start = (e: Event) => {
    e.preventDefault();
    down.current = performance.now();
    counted.current = false;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(loop);
  };
  const stop = () => {
    if (!down.current) return;
    if (!counted.current) setSaid('that one was too quick');
    down.current = 0;
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <div class="toy">
      <Hanging length={40} swing={swing}>
        <button
          class="toy-moon"
          aria-label="Press and hold to make the moon yawn"
          onPointerDown={start}
          onPointerUp={stop}
          onPointerLeave={stop}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && start(e)}
          onKeyUp={stop}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Moon lit={lit} needed={3} size={150} live={live} />
        </button>
      </Hanging>
      <p class="hand note" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

function Rule(props: { title: string; children: string; tilt: number }) {
  return (
    <div class="paper rule" style={{ transform: `rotate(${props.tilt}deg)` }}>
      <span class="hole" />
      <h3 class="display">{props.title}</h3>
      <p class="hand">{props.children}</p>
    </div>
  );
}

function App() {
  const [os, setOs] = useState<Os>('mac');
  const [day, setDay] = useState(false);
  useEffect(() => setOs(guessOs()), []);
  // The top bar is cream over the night and ink once the page has reached morning.
  useEffect(() => {
    const check = () => {
      const m = document.querySelector('.morning');
      if (m) setDay(m.getBoundingClientRect().bottom < 120);
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);
  return (
    <>
      <Defs />
      <header class={`bar ${day ? 'is-day' : ''}`}>
        <a class="name display" href="#top">
          Three Yawns
        </a>
        <nav>
          {FILM_URL && (
            <a class="hand" href={FILM_URL}>
              watch it work
            </a>
          )}
          <a class="hand" href={REPO}>
            the code
          </a>
          <a class="hand" href="#get">
            download
          </a>
        </nav>
      </header>

      <main id="top">
        <Evening />

        <section class="read">
          <h2 class="display">How it knows a yawn</h2>
          <p class="hand lead">
            through your camera and the Presage SmartSpectra SDK, which reads the shape of your face, and your breathing
            when your chest is in view
          </p>
          <div class="read-grid">
            <HoldTheMoon />
            <div class="rules">
              <Rule title="Tall and narrow" tilt={-1.4}>
                a laugh is wide and shallow. a yawn is not.
              </Rule>
              <Rule title="Held" tilt={1.1}>
                for about a second, in one slow movement. words open the mouth for a quarter of that.
              </Rule>
              <Rule title="And a second sign" tilt={-0.6}>
                your eyes narrow, or your chest takes one deep breath.
              </Rule>
            </div>
          </div>
          <p class="hand lead">
            talking, laughing and eating are seen and not counted. in the morning it tells you how many it let go.
          </p>
        </section>

        <section class="morning">
          <div class="paper card">
            <div class="card-moons" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <Hanging key={n} length={12 + n * 7} sway={1.4} period={5 + n}>
                  <Moon lit={n} needed={3} size={40} plain quiet />
                </Hanging>
              ))}
            </div>
            <h2 class="display">3 yawns in 11 minutes.</h2>
            <p class="hand big">Lid closed 4 minutes after the third.</p>
            <p class="hand small">the card you get the next morning</p>
          </div>
        </section>

        <section class="asks">
          <h2 class="display">It asks first</h2>
          <ul>
            <li class="hand">The camera is on only in the evening hours you choose, with a small amber star to say so.</li>
            <li class="hand">Your list, your settings and the times of your yawns stay on your computer. No pictures are kept.</li>
            <li class="hand">One button forgets everything.</li>
            <li class="hand">It is a nudge, not a medical device. The list is yours; it never tells you what to put on it.</li>
          </ul>
        </section>

        <section class="get" id="get">
          <h2 class="display">Hang the moon</h2>
          <div class="downloads">
            {(Object.keys(FILES) as Os[]).map((k, i) => (
              <a key={k} class={`paper dl ${k === os ? 'is-yours' : ''}`} href={`${LATEST}/${FILES[k].file}`} style={{ transform: `rotate(${[-1.6, 1, -0.7][i]}deg)` }}>
                <span class="hole" />
                <span class="display">{FILES[k].label}</span>
                <span class="hand">{FILES[k].note}</span>
              </a>
            ))}
          </div>
          <p class="hand lead">
            free and open source. you will need a free key from{' '}
            <a href="https://physiology.presagetech.com/auth/register">Presage</a>, whose SDK does the seeing.
          </p>
          <p class="hand small">
            the builds are not signed yet: on a Mac, right-click the app and choose Open the first time.
          </p>
          <div class="links">
            <a class="quiet" href={REPO}>
              read the code
            </a>
            <a class="quiet" href={`${REPO}#consent-and-data-handling`}>
              consent and data, in full
            </a>
            <a class="quiet" href={`${REPO}/blob/main/VALIDATION.md`}>
              how it was tested
            </a>
          </div>
        </section>
      </main>

      <footer class="hand">
        made by Asish Kumar for the DEV Presage SmartSpectra SDK Challenge. goodnight.
      </footer>
    </>
  );
}

render(<App />, document.getElementById('root')!);
