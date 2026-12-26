/**
 * One see-through window over each screen.
 *
 *   second yawn   the screen slowly warms
 *   third yawn    dusk falls from the top, hills rise, the moon comes down on its thread
 *                 and the person's own list unrolls from it
 *   list done     the moon falls asleep and the screen goes on darkening
 *
 * Until the third yawn this window is clear to the pointer; clicks go through it.
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import '../ui/theme.css';
import '../ui/scene.css';
import './overlay.css';
import { api, useAppState, useCue, useLive } from '../ui/api';
import { Moon } from '../ui/Moon';
import { Defs, Hanging, Hills, Stars, StarShape } from '../ui/Scene';
import { setSound, sounds } from '../ui/sound';

const params = new URLSearchParams(location.search);
const PRIMARY = params.get('primary') !== 'false';
/** Developing only: skip the slow fades when taking pictures. */
const FAST = params.get('fast') === '1';

function Line(props: { text: string; done: boolean; index: number; total: number; locked: boolean }) {
  const { text, done, index, total, locked } = props;
  const toggle = () => {
    if (locked) return;
    if (done) sounds.untick();
    else sounds.tick(index, total);
    void api.act({ type: 'tick', index, done: !done });
  };
  return (
    <button
      class={`tick ${done ? 'is-done' : ''}`}
      aria-pressed={done}
      style={{ '--i': index }}
      onClick={toggle}
    >
      <span class="tick-star">
        <StarShape class="outline" size={34} stroke="#2a2233" />
        <StarShape class="fill" size={34} fill="#f2b95c" stroke="#d9963a" />
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      <span class="tick-text hand">
        {text}
        <svg class="strike" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
          <path d="M1 6 C12 1 20 9 32 5 S54 1 66 6 S88 9 99 4" />
        </svg>
      </span>
    </button>
  );
}

function App() {
  const state = useAppState();
  const live = useLive();
  const [swing, setSwing] = useState(0);
  const [lowered, setLowered] = useState(false);
  const [canLeave, setCanLeave] = useState(false);

  const phase = state?.tonight.phase;
  const bedtime = phase === 'bedtime';
  const done = phase === 'done' && !!state?.tonight.goodnight;
  const night = bedtime || done;

  useCue((c) => {
    if (!PRIMARY) return;
    if (c.type === 'bedtime') {
      sounds.yawn(3);
      setSwing((n) => n + 1);
      setTimeout(() => sounds.unroll(), 3300);
    } else if (c.type === 'lifted') {
      sounds.lift();
    }
  });

  useEffect(() => {
    if (state) setSound(state.settings.sound);
  }, [state?.settings.sound]);

  // The moon starts where it hung all evening, then comes down to the middle.
  useEffect(() => {
    if (!night) {
      setLowered(false);
      return;
    }
    const id = setTimeout(() => setLowered(true), FAST ? 0 : 60);
    return () => clearTimeout(id);
  }, [night]);

  // Once the list has unrolled, the keyboard is on its first line: Tab and Space do the rest.
  useEffect(() => {
    if (!bedtime || !PRIMARY) return;
    const id = setTimeout(() => document.querySelector<HTMLButtonElement>('.tick:not(.is-done)')?.focus({ preventScroll: true }), FAST ? 0 : 3900);
    return () => clearTimeout(id);
  }, [bedtime]);

  useEffect(() => {
    if (!done) {
      setCanLeave(false);
      return;
    }
    const id = setTimeout(() => setCanLeave(true), FAST ? 0 : 2500);
    return () => clearTimeout(id);
  }, [done]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (bedtime && e.key === 'Escape') void api.act({ type: 'not-yet' });
      else if (done && canLeave) void api.act({ type: 'goodnight-seen' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [bedtime, done, canLeave]);

  if (!state) return null;
  const t = state.tonight;
  const list = state.settings.list.length ? state.settings.list : ['bed'];
  const warm = state.settings.warm && t.stage >= 2 && !night && !t.paused;
  // Where the evening moon hangs, measured inside this window.
  const startX = state.moon.x + state.moon.width / 2 - window.screenX;
  const startY = Math.max(0, state.moon.y - window.screenY);

  return (
    <div
      class={`overlay ${warm ? 'is-warm' : ''} ${night ? 'is-night' : ''} ${done ? 'is-done' : ''} ${FAST ? 'is-fast' : ''}`}
      onClick={() => done && canLeave && void api.act({ type: 'goodnight-seen' })}
    >
      <Defs />
      <div class="warm" style={{ '--x': `${startX}px` }} />
      <div class="dusk" />
      <div class="deeper" />
      {night && <Stars class="night-stars" count={PRIMARY ? 46 : 30} seed={PRIMARY ? 21 : 37} bottom={0.58} />}
      <Hills up={night} asleep={done} />
      {PRIMARY && night && (
        <div class={`drop ${lowered ? 'is-lowered' : ''}`} style={{ '--x': `${startX}px`, '--y': `${startY}px` }}>
          <Hanging length={lowered ? Math.round(window.innerHeight * 0.13) : 58} swing={swing} sway={0.7} period={9}>
            <div class="big-moon">
              <Moon lit={t.needed} needed={t.needed} size={150} live={live} asleep={done} />
            </div>
            <div class="list-drop">
              <div class="thread" style={{ height: '44px' }} />
              <div class="paper list">
                <span class="hole" />
                {list.map((text, i) => (
                  <Line key={i} text={text} index={i} total={list.length} done={done || (t.ticked[i] ?? false)} locked={done} />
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
      )}
      {PRIMARY && bedtime && (
        <button class="quiet not-yet" onClick={() => void api.act({ type: 'not-yet' })}>
          not yet
        </button>
      )}
    </div>
  );
}

render(<App />, document.getElementById('root')!);
