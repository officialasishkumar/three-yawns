/**
 * What the camera sees.
 *
 * In set-up it is shown in a round paper frame in two tones (night blue and moon cream).
 * In the "what the camera sees" window it is shown in true colour, so there is no doubt about
 * what is being looked at. The picture comes from the main process a few times a second and
 * is only ever drawn here; it is not kept.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from './api';

export function Mirror(props: { width: number; height?: number; tone?: 'paper' | 'true'; round?: boolean }) {
  const { width, height = width, tone = 'paper', round = true } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    void api.act({ type: 'preview', on: true });
    let stale: ReturnType<typeof setTimeout> | undefined;
    const off = api.onPreview((f) => {
      const c = canvas.current;
      if (!c) return;
      const g = c.getContext('2d');
      if (!g) return;
      // Crop to the frame's shape, from the middle.
      const want = width / height;
      const w = Math.min(f.width, Math.round(f.height * want));
      const h = Math.min(f.height, Math.round(f.width / want));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const x0 = Math.floor((f.width - w) / 2);
      const y0 = Math.floor((f.height - h) / 2);
      const img = g.createImageData(w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          // Mirrored, like a mirror.
          const s = ((y + y0) * f.width + (x0 + w - 1 - x)) * 4;
          const o = (y * w + x) * 4;
          if (tone === 'true') {
            d[o] = f.data[s]!;
            d[o + 1] = f.data[s + 1]!;
            d[o + 2] = f.data[s + 2]!;
          } else {
            const l = (f.data[s]! * 0.3 + f.data[s + 1]! * 0.59 + f.data[s + 2]! * 0.11) / 255;
            const k = l * l * (3 - 2 * l);
            d[o] = 27 + (243 - 27) * k;
            d[o + 1] = 36 + (227 - 36) * k;
            d[o + 2] = 64 + (184 - 64) * k;
          }
          d[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      setLive(true);
      clearTimeout(stale);
      stale = setTimeout(() => setLive(false), 1500);
    });
    return () => {
      clearTimeout(stale);
      off();
      void api.act({ type: 'preview', on: false });
    };
  }, [width, height, tone]);

  return (
    <div
      class={`mirror ${live ? 'is-live' : ''} ${round ? 'is-round' : ''}`}
      style={{ width: `${width}px`, height: `${height}px` }}
    >
      <canvas ref={canvas} />
    </div>
  );
}
