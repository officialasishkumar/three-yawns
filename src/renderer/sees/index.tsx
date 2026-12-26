/**
 * "What the camera sees": a small window with the camera picture in true colour and a clock.
 * It sits above everything, including the dimmed screen, so the person can always check what
 * is being looked at. It only has a picture while the camera is on.
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import '../ui/theme.css';
import './sees.css';
import { api, useAppState } from '../ui/api';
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
