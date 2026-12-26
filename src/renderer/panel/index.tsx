/** The ordinary window: set-up, tonight, mornings, settings and the morning card. */
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../ui/theme.css';
import '../ui/scene.css';
import './panel.css';
import { api, clock, clockHm, useAppState, useCue, useLive } from '../ui/api';
import { Moon } from '../ui/Moon';
import { Defs, Hanging, Hills, Stars, StarShape } from '../ui/Scene';
import { setSound, sounds } from '../ui/sound';
import { monthlyHours } from '../../core/window';
import { TALK_MS, type AppState, type Live, type Night } from '../../shared/types';
import { Mirror } from '../ui/Mirror';
import { EveningArc, ListEditor, Switch } from './parts';
import { HINT, nightLines, REFUSED, refusedCount, trouble, TROUBLE } from './words';

type Route = 'home' | 'mornings' | 'settings' | 'morning';
type LiveRef = { current: Live };

const KEY_URL = 'https://physiology.presagetech.com/auth/register';
/**
 * The talking step of the yawn test: count to ten out loud. The numbers light up one by one,
 * so there is nothing to read.
 */
function CountAloud(props: { leftMs: number }) {
  const share = Math.max(0, Math.min(1, 1 - props.leftMs / TALK_MS));
  const now = Math.min(10, Math.floor(share * 10) + 1);
  return (
    <div class="paper slip count" aria-label={`Count to ten out loud: ${now}`}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} class={`hand ${i + 1 === now ? 'is-now' : i + 1 < now ? 'is-said' : ''}`}>
          {i + 1}
        </span>
      ))}
      <span class="drain" style={{ transform: `scaleX(${props.leftMs / TALK_MS})` }} />
    </div>
  );
}

function Press(props: { onClick: () => void; children: ComponentChildren; disabled?: boolean }) {
  return (
    <button
      class="press"
      disabled={props.disabled}
      onClick={() => {
        sounds.tap();
        props.onClick();
      }}
    >
      {props.children}
    </button>
  );
}

function Quiet(props: { onClick: () => void; children: ComponentChildren }) {
  return (
    <button class="quiet" onClick={props.onClick}>
      {props.children}
    </button>
  );
}

// ----- set-up ------------------------------------------------------------------------------

type Step = 'ask' | 'key' | 'list' | 'evening' | 'test';

function KeySlip(props: { onSaved?: () => void }) {
  const [key, setKey] = useState('');
  return (
    <div class="key-slip">
      <div class="paper slip">
        <input
          class="hand"
          type="password"
          value={key}
          placeholder="paste your key here"
          spellcheck={false}
          aria-label="SmartSpectra key"
          onInput={(e) => setKey((e.target as HTMLInputElement).value)}
        />
      </div>
      <Press
        disabled={key.trim().length < 8}
        onClick={() => void api.act({ type: 'set-key', key }).then(() => props.onSaved?.())}
      >
        Use this key
      </Press>
      <Quiet onClick={() => void api.act({ type: 'open-link', url: KEY_URL })}>get a free key</Quiet>
    </div>
  );
}

function Setup(props: { state: AppState; live: LiveRef; swing: number }) {
  const { state, live, swing } = props;
  // Developing only: `?step=list` opens set-up at that step.
  const asked = new URLSearchParams(location.search).get('step') as Step | null;
  const [step, setStep] = useState<Step>(state.test ? 'test' : (asked ?? 'ask'));
  const s = state.settings;
  const test = state.test;
  const steps: Step[] = ['ask', 'key', 'list', 'evening', 'test'];
  const tr = step === 'test' && test ? trouble(state) : null;

  let head = '';
  let note: string | null = null;
  let body: ComponentChildren = null;
  let moon = <Moon lit={0} needed={3} size={150} />;

  if (step === 'ask') {
    head = 'May I watch for yawns?';
    body = (
      <>
        <p class="hand note">evenings only. no picture leaves this computer</p>
        <Press onClick={() => setStep(state.hasKey ? 'list' : 'key')}>Yes, watch</Press>
      </>
    );
  } else if (step === 'key') {
    head = 'One key from Presage.';
    note = 'free, it lets me read the camera';
    body = <KeySlip onSaved={() => setStep('list')} />;
  } else if (step === 'list') {
    head = 'What do you do before bed?';
    body = (
      <>
        <ListEditor list={s.list} autoFocus onChange={(list) => void api.act({ type: 'save-settings', patch: { list } })} />
        <Press disabled={s.list.length === 0} onClick={() => setStep('evening')}>
          That's my list
        </Press>
      </>
    );
    moon = <Moon lit={1} needed={3} size={96} />;
  } else if (step === 'evening') {
    head = `Watch from ${clockHm(s.window.start)} to ${clockHm(s.window.end)}.`;
    body = (
      <>
        <EveningArc value={s.window} onChange={(window) => void api.act({ type: 'save-settings', patch: { window } })} />
        <Press onClick={() => setStep('test')}>Sounds right</Press>
      </>
    );
    moon = <Moon lit={2} needed={3} size={96} />;
  } else if (!test) {
    head = 'Let me learn your yawn.';
    note = 'count to ten, then yawn three times';
    body = <Press onClick={() => void api.act({ type: 'test-start' })}>Start</Press>;
  } else if (tr) {
    head = TROUBLE[tr].head;
    note = TROUBLE[tr].note;
    body = tr === 'bad-key' || tr === 'no-key' ? <KeySlip onSaved={() => void api.act({ type: 'test-start' })} /> : null;
  } else if (test.step === 'talk') {
    head = 'Count to ten, out loud.';
    body = (
      <>
        <CountAloud leftMs={test.talkLeftMs} />
        <p class="hand note">{state.sensor.status === 'cant-see' && state.sensor.hint ? HINT[state.sensor.hint] : 'talking is not yawning'}</p>
      </>
    );
    moon = <Moon lit={0} needed={3} size={150} live={live} />;
  } else if (test.step === 'yawn') {
    head = test.yawns === 0 ? 'Now three real yawns.' : test.yawns === 1 ? 'One. Two more.' : 'Two. One more.';
    note =
      state.sensor.status === 'cant-see' && state.sensor.hint
        ? HINT[state.sensor.hint]
        : test.lastRefused
          ? REFUSED[test.lastRefused]
          : 'watch me, yawns are catching';
    moon = <Moon lit={test.yawns} needed={test.needed} size={150} live={live} yawnsAlone />;
    // Nobody can yawn to order every time, so the test never blocks set-up.
    body =
      test.yawns === 0 ? (
        <Quiet onClick={() => void api.act({ type: 'finish-setup' })}>I can't yawn right now</Quiet>
      ) : (
        <Quiet onClick={() => void api.act({ type: 'test-enough' })}>that's enough</Quiet>
      );
  } else {
    head = 'Got it.';
    const seen = test.yawns === 1 ? 'one yawn' : `${test.yawns} yawns`;
    note =
      test.falseCounts === 0
        ? `${seen} counted, none while talking`
        : `${seen} counted, ${test.falseCounts} while talking. try again in better light`;
    body = (
      <>
        <Press onClick={() => void api.act({ type: 'finish-setup' })}>Hang the moon</Press>
        <Quiet onClick={() => void api.act({ type: 'test-start' })}>test again</Quiet>
      </>
    );
    moon = <Moon lit={3} needed={3} size={150} />;
  }

  const testing = step === 'test' && !!test && test.step !== 'done' && !tr;
  return (
    <section class={`screen setup step-${step}`}>
      <div class="top">
        <Hanging length={step === 'list' || step === 'evening' ? 30 : 84} swing={swing}>
          {moon}
        </Hanging>
        {testing && <MirrorDrop />}
      </div>
      <h1 class="display">{head}</h1>
      {note && <p class="hand note">{note}</p>}
      {body}
      <div class="progress" aria-hidden="true">
        {steps
          .filter((x) => x !== 'key' || !state.hasKey || step === 'key')
          .map((x) => (
            <StarShape key={x} size={14} fill={x === step ? '#f2b95c' : 'rgba(243,227,184,.25)'} />
          ))}
      </div>
    </section>
  );
}

// ----- tonight -----------------------------------------------------------------------------

const YAWNS = ['Watching for yawns.', 'One yawn.', 'Two yawns.', 'Three yawns.'];

function Home(props: { state: AppState; live: LiveRef; swing: number; go: (r: Route) => void }) {
  const { state, live, swing, go } = props;
  const t = state.tonight;
  const tr = trouble(state);
  const evening = t.span !== null;
  let head: string;
  let note: string | null = null;
  let action: ComponentChildren = null;

  if (tr && (evening || tr === 'no-key')) {
    head = TROUBLE[tr].head;
    note = TROUBLE[tr].note;
    if (tr === 'no-key' || tr === 'bad-key') action = <KeySlip />;
  } else if (t.phase === 'done') {
    head = 'Goodnight.';
    note = 'the camera is off';
    action = <Quiet onClick={() => void api.act({ type: 'start-now' })}>start a new evening</Quiet>;
  } else if (evening && t.paused) {
    head = 'Stopped for tonight.';
    note = 'the camera is off';
    action = <Press onClick={() => void api.act({ type: 'pause-tonight', paused: false })}>Carry on</Press>;
  } else if (evening) {
    head = t.phase === 'bedtime' ? 'Time for bed.' : YAWNS[Math.min(t.stage, 3)]!;
    note =
      state.sensor.status === 'cant-see' && state.sensor.hint
        ? HINT[state.sensor.hint]
        : t.stage === 0
          ? 'the little star means the camera is on'
          : t.stage === 2
            ? 'one more and the screen dims'
            : null;
    action = <Quiet onClick={() => void api.act({ type: 'pause-tonight', paused: true })}>stop for tonight</Quiet>;
  } else {
    head = t.next ? `I'll watch from ${clock(t.next.start)}.` : 'Asleep until this evening.';
    note = 'the camera is off';
    action = <Press onClick={() => void api.act({ type: 'start-now' })}>Start now</Press>;
  }

  return (
    <section class="screen home">
      <div class="top">
        <Hanging length={92} swing={swing}>
          <Moon lit={t.stage} needed={t.needed} size={170} live={live} asleep={!evening || t.paused || t.phase === 'done'} />
        </Hanging>
        {state.settings.list.length > 0 && (
          <div class="my-list">
            <Hanging length={150} sway={0.9} period={8}>
              <button class="paper tag-list" onClick={() => go('settings')} aria-label="Change my list">
                <span class="hole" />
                {state.settings.list.map((x, i) => (
                  <span class="hand" key={i}>
                    {x}
                  </span>
                ))}
              </button>
            </Hanging>
          </div>
        )}
      </div>
      <h1 class="display">{head}</h1>
      {note && <p class="hand note">{note}</p>}
      {action}
    </section>
  );
}

// ----- mornings ----------------------------------------------------------------------------

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function Mornings(props: { state: AppState }) {
  const { state } = props;
  const nights = [...state.nights].slice(0, 14).reverse();
  const [picked, setPicked] = useState<string | null>(null);
  const shown = nights.find((n) => n.id === picked) ?? nights[nights.length - 1] ?? null;
  const lines = shown ? nightLines(shown) : null;
  const check = state.lastCheck;

  return (
    <section class="screen mornings">
      <div class="line" aria-hidden="true" />
      <div class="nights">
        {nights.map((n, i) => {
          const quick = n.bedtimeAt && n.lidClosedAt && n.lidClosedAt - n.bedtimeAt <= 10 * 60_000;
          return (
            <button
              key={n.id}
              class={`night ${shown?.id === n.id ? 'is-picked' : ''}`}
              onMouseEnter={() => setPicked(n.id)}
              onFocus={() => setPicked(n.id)}
              aria-label={`${new Date(n.startedAt).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}: ${nightLines(n).head}`}
            >
              <Hanging length={26 + ((i * 37) % 44)} sway={1.6} period={5 + ((i * 13) % 40) / 10}>
                <Moon lit={Math.min(3, n.bedtimeAt ? 3 : n.yawns.length)} needed={3} size={40} plain quiet />
              </Hanging>
              <span class="hand day">{DAYS[new Date(n.startedAt).getDay()]}</span>
              {quick ? <StarShape size={13} fill="#f2b95c" /> : <span class="no-star" />}
            </button>
          );
        })}
      </div>
      {lines ? (
        <>
          <h1 class="display">{lines.head}</h1>
          <p class="hand note">{lines.note ?? ' '}</p>
        </>
      ) : (
        <>
          <h1 class="display">No mornings yet.</h1>
          <p class="hand note">the first one arrives after your first evening</p>
        </>
      )}
      {check && (
        <div class="check">
          <span class="hand">
            last yawn test: {check.yawns} caught, {check.falseCounts} counted while talking
            {check.talkFlagShare !== null &&
              `, and the SDK's talking flag was on for ${Math.round(check.talkFlagShare * 100)}% of the reading`}
          </span>
          <Quiet onClick={() => void api.act({ type: 'test-start' })}>test again</Quiet>
        </div>
      )}
    </section>
  );
}

// ----- settings ----------------------------------------------------------------------------

function Forget() {
  const [held, setHeld] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = () => {
    setHeld(true);
    timer.current = setTimeout(() => {
      sounds.snap();
      void api.act({ type: 'delete-everything' });
    }, 1600);
  };
  const stop = () => {
    setHeld(false);
    clearTimeout(timer.current);
  };
  return (
    <button
      class={`forget ${held ? 'is-held' : ''}`}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && start()}
      onKeyUp={stop}
    >
      <span class="hatch" />
      <span class="hand">hold to forget everything</span>
    </button>
  );
}

function Settings(props: { state: AppState }) {
  const { state } = props;
  const s = state.settings;
  const [keyOpen, setKeyOpen] = useState(false);
  const save = (patch: Partial<AppState['settings']>) => void api.act({ type: 'save-settings', patch });
  const hours = Math.round(monthlyHours(s.window));

  return (
    <section class="screen settings">
      <div class="cols">
        <div class="col">
          <h2 class="display">
            {clockHm(s.window.start)} to {clockHm(s.window.end)}
          </h2>
          <EveningArc value={s.window} onChange={(window) => save({ window })} />
          <p class="hand note">at most {hours} camera hours a month, less when you go to bed</p>
        </div>
        <div class="col">
          <ListEditor list={s.list} rows={Math.max(3, s.list.length)} onChange={(list) => save({ list })} />
        </div>
      </div>
      <div class="switches">
        <Switch on={s.warm} label="warm the screen at the second yawn" onChange={(warm) => save({ warm })} />
        <Switch on={s.sound} label="music-box sounds" onChange={(sound) => save({ sound })} />
        {state.platform !== 'linux' && (
          <Switch on={s.openAtLogin} label="open with the computer" onChange={(openAtLogin) => save({ openAtLogin })} />
        )}
      </div>
      <div class="foot">
        {keyOpen ? (
          <KeySlip onSaved={() => setKeyOpen(false)} />
        ) : (
          <>
            <Quiet onClick={() => setKeyOpen(true)}>{state.hasKey ? 'change the key' : 'add a key'}</Quiet>
            <Quiet onClick={() => void api.act({ type: 'test-start' })}>test my yawn again</Quiet>
            <Quiet onClick={() => void api.act({ type: 'sees', on: !state.seesOpen })}>
              {state.seesOpen ? 'hide what the camera sees' : 'show what the camera sees'}
            </Quiet>
            <Forget />
          </>
        )}
      </div>
      <p class="hand kept">kept on this computer: your list and your yawn times. no pictures</p>
    </section>
  );
}

/**
 * The camera picture is never shown unless asked for: a closed paper frame hangs beside the
 * moon during the yawn test, and one press opens it (another closes it again).
 */
function MirrorDrop() {
  const [open, setOpen] = useState(false);
  return (
    <div class="mirror-drop">
      <Hanging length={130} sway={0.8} period={8.5}>
        <button
          class={`mirror-peek ${open ? 'is-open' : ''}`}
          aria-pressed={open}
          aria-label={open ? 'Hide the camera picture' : 'Show the camera picture'}
          onClick={() => setOpen(!open)}
        >
          {open ? <Mirror width={112} /> : <span class="hand">show me</span>}
        </button>
      </Hanging>
    </div>
  );
}

// ----- the yawn test, reopened from settings ---------------------------------------------------

function Retest(props: { state: AppState; live: LiveRef; swing: number }) {
  const { state, live, swing } = props;
  const test = state.test!;
  const tr = trouble(state);
  const head = tr
    ? TROUBLE[tr].head
    : test.step === 'talk'
      ? 'Count to ten, out loud.'
      : test.step === 'yawn'
        ? ['Now three real yawns.', 'One. Two more.', 'Two. One more.'][Math.min(test.yawns, 2)]!
        : 'Got it.';
  const note = tr
    ? TROUBLE[tr].note
    : state.sensor.status === 'cant-see' && state.sensor.hint
      ? HINT[state.sensor.hint]
      : test.step === 'talk'
        ? 'talking is not yawning'
        : test.step === 'yawn'
          ? test.lastRefused
            ? REFUSED[test.lastRefused]
            : 'watch me, yawns are catching'
          : `${test.yawns === 1 ? 'one yawn' : `${test.yawns} yawns`} counted, ${
              test.falseCounts === 0 ? 'none' : test.falseCounts
            } while talking`;
  return (
    <section class="screen setup step-test">
      <div class="top">
        <Hanging length={84} swing={swing}>
          <Moon lit={test.step === 'done' ? 3 : test.yawns} needed={3} size={150} live={live} yawnsAlone={test.step === 'yawn'} />
        </Hanging>
        {test.step !== 'done' && !tr && <MirrorDrop />}
      </div>
      <h1 class="display">{head}</h1>
      <p class="hand note">{note}</p>
      {test.step === 'talk' && !tr && (
        <CountAloud leftMs={test.talkLeftMs} />
      )}
      {test.step === 'done' ? (
        <Press onClick={() => void api.act({ type: 'test-stop' })}>Done</Press>
      ) : test.step === 'yawn' && test.yawns > 0 ? (
        <Quiet onClick={() => void api.act({ type: 'test-enough' })}>that's enough</Quiet>
      ) : (
        <Quiet onClick={() => void api.act({ type: 'test-stop' })}>stop the test</Quiet>
      )}
    </section>
  );
}

// ----- the morning card ------------------------------------------------------------------------

function MorningCard(props: { night: Night; onSeen: () => void }) {
  const { night, onSeen } = props;
  const lines = nightLines(night);
  const others = refusedCount(night);
  const date = new Date(night.startedAt);
  const total = night.seenMs + night.unseenMs;
  return (
    <section class="screen morning">
      <div class="paper card">
        <div class="card-moons" aria-hidden="true">
          {night.yawns.slice(0, 5).map((_, i) => (
            <Hanging key={i} length={14 + ((i * 17) % 22)} sway={1.4} period={5 + i}>
              <Moon lit={Math.min(3, i + 1)} needed={3} size={38} plain quiet />
            </Hanging>
          ))}
        </div>
        <h1 class="display">{lines.head}</h1>
        {lines.note && <p class="hand big">{lines.note}</p>}
        <p class="hand small">
          {total > 0 && `I could see you for ${Math.round(night.seenMs / 60_000)} of ${Math.round(total / 60_000)} minutes. `}
          {others > 0 && `${others} other mouth movement${others === 1 ? '' : 's'}, not counted.`}
        </p>
        <div class="postmark" aria-hidden="true">
          <span>{date.toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
          <span>{date.toLocaleDateString([], { weekday: 'long' })}</span>
        </div>
      </div>
      <Press onClick={onSeen}>Morning</Press>
    </section>
  );
}

// ----- frame -----------------------------------------------------------------------------------

function Nav(props: { route: Route; go: (r: Route) => void }) {
  const items: [Route, string, number][] = [
    ['home', 'tonight', 34],
    ['mornings', 'mornings', 58],
    ['settings', 'settings', 40],
  ];
  return (
    <nav class="nav">
      {items.map(([r, label, len], i) => (
        <Hanging key={r} length={len} sway={1.4} period={6 + i * 1.3}>
          <button
            class={`paper nav-tag ${props.route === r ? 'is-here' : ''}`}
            aria-current={props.route === r ? 'page' : undefined}
            onClick={() => {
              sounds.tap();
              props.go(r);
            }}
          >
            <span class="hole" />
            <span class="hand">{label}</span>
          </button>
        </Hanging>
      ))}
    </nav>
  );
}

function App() {
  const state = useAppState();
  const live = useLive();
  const [route, setRoute] = useState<Route>('home');
  const [swing, setSwing] = useState(0);
  const greeted = useRef(false);

  useEffect(() => api.onRoute((r) => setRoute(r as Route)), []);
  useEffect(() => {
    if (state) setSound(state.settings.sound);
  }, [state?.settings.sound]);
  useEffect(() => {
    if (state?.morning && !greeted.current) {
      greeted.current = true;
      setRoute('morning');
    }
  }, [state?.morning?.id]);

  const testing = !!state?.test;
  useCue((c) => {
    if (c.type !== 'yawn') return;
    setSwing((n) => n + 1);
    // During the test this window is the only one open, so it plays the notes.
    if (testing) sounds.yawn(c.stage);
  });

  if (!state) return null;
  const setup = !state.settings.ready;
  // Daylight belongs to the morning card alone: never to the yawn test, even if a card is waiting.
  const day = !setup && !testing && route === 'morning' && !!state.morning;
  const asleep = state.tonight.phase === 'done' || (!state.tonight.span && !setup && !testing);

  let screen: ComponentChildren;
  if (setup) screen = <Setup state={state} live={live} swing={swing} />;
  else if (testing) screen = <Retest state={state} live={live} swing={swing} />;
  else if (day) {
    screen = (
      <MorningCard
        night={state.morning!}
        onSeen={() => {
          void api.act({ type: 'morning-seen', id: state.morning!.id });
          setRoute('home');
        }}
      />
    );
  } else if (route === 'mornings') screen = <Mornings state={state} />;
  else if (route === 'settings') screen = <Settings state={state} />;
  else screen = <Home state={state} live={live} swing={swing} go={setRoute} />;

  return (
    <div class={`panel ${day ? 'is-day' : ''} platform-${state.platform}`}>
      <Defs />
      <div class="titlebar" />
      {!day && <Stars count={40} seed={5} bottom={0.62} />}
      {!day && <Hills up asleep={asleep} />}
      {day && <div class="day-moon" aria-hidden="true" />}
      {!setup && !day && !testing && <Nav route={route} go={setRoute} />}
      <main>{screen}</main>
    </div>
  );
}

render(<App />, document.getElementById('root')!);
