/**
 * Developing only (never in an installed copy): records the app's own windows without
 * putting them on the screen.
 *
 * With THREE_YAWNS_RECORD=<folder> the windows are drawn off-screen, as if on a small empty
 * desktop of their own, and every picture each one draws is written to a video of that window
 * (with its see-through parts kept). `tools/compose-take.mjs` lays those videos over a
 * backdrop to make one picture of the whole "screen". Nothing of the real screen is read.
 *
 * Every stream runs on one shared clock of frames, so the videos line up exactly.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow, NativeImage } from 'electron';

export interface DeskArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Stream {
  name: string;
  /** Where the window sits on the pretend desktop, in device pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The frame of the shared clock at which this stream's first picture was written. */
  startFrame: number;
  ffmpeg: ChildProcessWithoutNullStreams;
  latest: Buffer;
  clear: Buffer;
  /** Frames owed to the file: the shared clock has ticked this many times more than was written. */
  owed: number;
  busy: boolean;
  file: string;
}

const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';

export class Recorder {
  readonly fps: number;
  /** The pretend desktop, in the same units as window positions. */
  readonly desk: DeskArea;
  readonly scale: number;
  private streams = new Map<string, Stream>();
  private made = 0;
  private frame = 0;
  private timer: NodeJS.Timeout;
  private readonly startedAt = Date.now();
  private stopped = false;

  constructor(
    private readonly dir: string,
    opts: { fps?: number; desk?: DeskArea; scale?: number } = {},
  ) {
    this.fps = opts.fps ?? 30;
    this.desk = opts.desk ?? { x: 0, y: 0, width: 1280, height: 720 };
    this.scale = opts.scale ?? 1.5;
    mkdirSync(dir, { recursive: true });
    // A steady clock, corrected for drift: frame n is due at n / fps seconds.
    this.timer = setInterval(() => {
      const due = Math.floor(((Date.now() - this.startedAt) / 1000) * this.fps);
      while (this.frame < due) {
        this.frame++;
        for (const s of this.streams.values()) s.owed++;
      }
      for (const s of this.streams.values()) this.pump(s);
    }, 1000 / this.fps / 2);
  }

  /** Seconds on the recording's clock right now. */
  get now(): number {
    return this.frame / this.fps;
  }

  /** Start recording a window (drawn off-screen) under this name. */
  attach(name: string, win: BrowserWindow): void {
    if (this.stopped) return;
    win.webContents.setFrameRate(this.fps);
    const onPaint = (_e: unknown, _dirty: unknown, image: NativeImage): void => this.paint(name, win, image);
    win.webContents.on('paint', onPaint);
    win.once('closed', () => this.gone(name));
  }

  private paint(name: string, win: BrowserWindow, image: NativeImage): void {
    if (this.stopped || win.isDestroyed()) return;
    const bitmap = image.toBitmap();
    const dip = image.getSize();
    // The bitmap is in device pixels; the size may be reported in points.
    const k = Math.round(Math.sqrt(bitmap.length / 4 / Math.max(1, dip.width * dip.height)) * 100) / 100 || 1;
    const width = Math.round(dip.width * k);
    const height = Math.round(dip.height * k);
    if (width * height * 4 !== bitmap.length) return;
    let s = [...this.streams.values()].find((x) => x.name === name && x.width === width && x.height === height && !x.ffmpeg.killed && x.ffmpeg.exitCode === null);
    if (!s) {
      // A new size is a new file; whatever this window drew before at another size is retired.
      this.gone(name);
      const b = win.getBounds();
      s = this.open(name, Math.round((b.x - this.desk.x) * this.scale), Math.round((b.y - this.desk.y) * this.scale), width, height);
    }
    s.latest = bitmap;
  }

  /** The window was closed: from here its place in the picture is empty. */
  private gone(name: string): void {
    for (const s of this.streams.values()) if (s.name === name) s.latest = s.clear;
  }

  private open(name: string, x: number, y: number, width: number, height: number): Stream {
    const file = `${name}-${++this.made}.mov`;
    const ffmpeg = spawn(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${width}x${height}`, '-framerate', String(this.fps), '-i', 'pipe:0',
      '-c:v', 'qtrle', '-pix_fmt', 'argb', join(this.dir, file),
    ]);
    ffmpeg.stderr.on('data', (d) => console.error(`[record] ${name}: ${String(d).trim()}`));
    ffmpeg.stdin.on('error', () => {});
    const clear = Buffer.alloc(width * height * 4);
    const s: Stream = { name, x, y, width, height, startFrame: this.frame, ffmpeg, latest: clear, clear, owed: 0, busy: false, file };
    this.streams.set(file, s);
    return s;
  }

  /** Write the frames this stream owes, repeating its latest picture, without flooding the pipe. */
  private pump(s: Stream): void {
    if (s.busy || s.owed <= 0 || s.ffmpeg.exitCode !== null) return;
    while (s.owed > 0) {
      s.owed--;
      if (!s.ffmpeg.stdin.write(s.latest)) {
        s.busy = true;
        s.ffmpeg.stdin.once('drain', () => {
          s.busy = false;
          this.pump(s);
        });
        return;
      }
    }
  }

  /** Finish every file and write `layout.json`, which says where and when each one belongs. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    const frames = this.frame;
    await Promise.all(
      [...this.streams.values()].map(
        (s) =>
          new Promise<void>((resolve) => {
            const finish = (): void => {
              s.ffmpeg.once('close', () => resolve());
              s.ffmpeg.stdin.end();
            };
            // Whatever is still owed is written first, so that every file ends on the same frame.
            const flush = (): void => {
              while (s.owed > 0) {
                s.owed--;
                if (!s.ffmpeg.stdin.write(s.latest)) {
                  s.ffmpeg.stdin.once('drain', flush);
                  return;
                }
              }
              finish();
            };
            if (s.busy) s.ffmpeg.stdin.once('drain', flush);
            else flush();
          }),
      ),
    );
    writeFileSync(
      join(this.dir, 'layout.json'),
      JSON.stringify(
        {
          fps: this.fps,
          frames,
          seconds: frames / this.fps,
          scale: this.scale,
          width: Math.round(this.desk.width * this.scale),
          height: Math.round(this.desk.height * this.scale),
          startedAt: new Date(this.startedAt).toISOString(),
          streams: [...this.streams.values()].map((s) => ({
            name: s.name,
            file: s.file,
            x: s.x,
            y: s.y,
            width: s.width,
            height: s.height,
            startFrame: s.startFrame,
            startSeconds: s.startFrame / this.fps,
          })),
        },
        null,
        2,
      ),
    );
  }
}
