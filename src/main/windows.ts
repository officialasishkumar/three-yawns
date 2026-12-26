/**
 * The app's three kinds of window.
 *
 *   moon     a small always-on-top window: the visible sign that the camera is on
 *   panel    the ordinary window: set-up, tonight, mornings, settings
 *   overlay  one see-through window per screen: warms the screen, then dims it and holds the list
 */
import { app, BrowserWindow, screen, shell, type Display, type Rectangle } from 'electron';
import { join } from 'node:path';
import { Recorder, type DeskArea } from './record';

const PRELOAD = join(__dirname, '../preload/preload.js');
const PAGE = (name: string) => join(__dirname, `../renderer/${name}.html`);
const MAC = process.platform === 'darwin';

/** Developing only: THREE_YAWNS_SEES_AT="x,y" places the camera-view window (from the top left of the work area). */
const DEV = !app.isPackaged;
const SEES_AT = DEV && process.env.THREE_YAWNS_SEES_AT ? process.env.THREE_YAWNS_SEES_AT.split(',').map(Number) : null;

/**
 * Developing only: with THREE_YAWNS_RECORD=<folder> no window is ever shown. They are drawn
 * off-screen on a pretend desktop (1280 by 720 points, or THREE_YAWNS_RECORD_DESK=WxH) and
 * recorded at 1920 pixels across (see record.ts).
 */
const RECORD_DIR = DEV ? (process.env.THREE_YAWNS_RECORD ?? null) : null;
const [DESK_W, DESK_H] = (process.env.THREE_YAWNS_RECORD_DESK ?? '1280x720').split('x').map(Number) as [number, number];
const DESK: DeskArea = { x: 0, y: 0, width: DESK_W || 1280, height: DESK_H || 720 };
const RECORD_SCALE = 1920 / DESK.width;

/** The moon hangs from the top edge of a screen in a window this size. */
export const MOON_W = 190;
export const MOON_H = 300;

function harden(win: BrowserWindow): void {
  // Windows only ever show the bundled pages.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const webPreferences = {
  preload: PRELOAD,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  backgroundThrottling: false,
  // Enough pixels per point for the pretend desktop to come out 1920 across.
  ...(RECORD_DIR ? { offscreen: { deviceScaleFactor: RECORD_SCALE } } : {}),
};

/** Put a window on the screen, unless the windows are being recorded off-screen. */
function reveal(win: BrowserWindow, focus = false): void {
  if (RECORD_DIR || win.isDestroyed()) return;
  if (focus) {
    win.show();
    win.focus();
  } else {
    win.showInactive();
  }
}

export class Windows {
  /** Developing only: the off-screen recording, when one is being made. */
  readonly recorder: Recorder | null = RECORD_DIR ? new Recorder(RECORD_DIR, { desk: DESK, scale: RECORD_SCALE }) : null;
  panel: BrowserWindow | null = null;
  moon: BrowserWindow | null = null;
  sees: BrowserWindow | null = null;
  overlays = new Map<number, BrowserWindow>();
  private overlayInteractive = false;

  all(): BrowserWindow[] {
    return [this.panel, this.moon, this.sees, ...this.overlays.values()].filter(
      (w): w is BrowserWindow => !!w && !w.isDestroyed(),
    );
  }

  // ----- panel -----------------------------------------------------------------------------

  openPanel(onClosed: () => void): BrowserWindow {
    if (this.panel && !this.panel.isDestroyed()) {
      if (this.panel.isMinimized()) this.panel.restore();
      reveal(this.panel, true);
      return this.panel;
    }
    const win = new BrowserWindow({
      width: 980,
      height: 680,
      minWidth: 860,
      minHeight: 600,
      show: false,
      backgroundColor: '#141226',
      title: 'Three Yawns',
      titleBarStyle: MAC ? 'hiddenInset' : 'hidden',
      ...(MAC ? { trafficLightPosition: { x: 18, y: 18 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#e9dcc3', height: 44 } }),
      webPreferences,
    });
    harden(win);
    win.once('ready-to-show', () => reveal(win, true));
    win.on('closed', () => {
      this.panel = null;
      onClosed();
    });
    void win.loadFile(PAGE('panel'));
    this.panel = win;
    return win;
  }

  closePanel(): void {
    if (this.panel && !this.panel.isDestroyed()) this.panel.close();
  }

  // ----- moon ------------------------------------------------------------------------------

  /** The moon always hangs from the top edge of a screen; only its place along the edge is kept. */
  private moonSpot(saved: { x: number; y: number } | null): { x: number; y: number } {
    const primary = RECORD_DIR ? DESK : screen.getPrimaryDisplay().workArea;
    const fallback = { x: primary.x + primary.width - MOON_W - 40, y: primary.y };
    if (!saved) return fallback;
    // Recording: the saved place along the top edge, on the pretend desktop.
    if (RECORD_DIR) return { x: Math.min(DESK.width - MOON_W, Math.max(0, saved.x)), y: 0 };
    const display = screen.getDisplayNearestPoint({ x: saved.x + MOON_W / 2, y: saved.y + 20 });
    const a = display.workArea;
    const x = Math.min(a.x + a.width - MOON_W, Math.max(a.x, saved.x));
    return { x, y: a.y };
  }

  /** Where the moon's window is, or would be. */
  moonBounds(saved: { x: number; y: number } | null): { x: number; y: number; width: number; height: number } {
    if (this.moon && !this.moon.isDestroyed()) return this.moon.getBounds();
    return { ...this.moonSpot(saved), width: MOON_W, height: MOON_H };
  }

  showMoon(saved: { x: number; y: number } | null): void {
    if (this.moon && !this.moon.isDestroyed()) {
      if (!this.moon.isVisible()) reveal(this.moon);
      return;
    }
    const at = this.moonSpot(saved);
    const win = new BrowserWindow({
      x: at.x,
      y: at.y,
      width: MOON_W,
      height: MOON_H,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      focusable: false,
      alwaysOnTop: true,
      title: 'Three Yawns',
      ...(MAC ? { type: 'panel' as const } : {}),
      webPreferences,
    });
    harden(win);
    win.setAlwaysOnTop(true, 'floating');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // Only the moon itself takes the pointer; the empty part of its window lets clicks through.
    // (Linux cannot forward pointer movement through a window, so there the window stays solid.)
    if (process.platform !== 'linux') win.setIgnoreMouseEvents(true, { forward: true });
    win.once('ready-to-show', () => reveal(win));
    this.recorder?.attach('moon', win);
    win.on('closed', () => {
      if (this.moon === win) this.moon = null;
    });
    void win.loadFile(PAGE('moon'));
    this.moon = win;
  }

  /** The pointer came onto, or left, the moon itself. */
  setMoonHover(on: boolean): void {
    if (!this.moon || this.moon.isDestroyed() || process.platform === 'linux') return;
    this.moon.setIgnoreMouseEvents(!on, { forward: true });
  }

  /** Slide the moon along the top edge. Returns where it ended up. */
  dragMoon(x: number): { x: number; y: number } | null {
    if (!this.moon || this.moon.isDestroyed()) return null;
    const b = this.moon.getBounds();
    const spot = this.moonSpot({ x: Math.round(x), y: b.y });
    this.moon.setPosition(spot.x, spot.y);
    return spot;
  }

  hideMoon(): void {
    if (this.moon && !this.moon.isDestroyed()) this.moon.close();
    this.moon = null;
  }

  // ----- what the camera sees ---------------------------------------------------------------

  openSees(onClosed: () => void): void {
    if (this.sees && !this.sees.isDestroyed()) {
      reveal(this.sees);
      return;
    }
    const area = RECORD_DIR ? DESK : screen.getPrimaryDisplay().workArea;
    const win = new BrowserWindow({
      x: area.x + (SEES_AT?.[0] ?? 36),
      y: area.y + (SEES_AT?.[1] ?? 36),
      width: 440,
      height: 434,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      title: 'Three Yawns',
      ...(MAC ? { type: 'panel' as const } : {}),
      webPreferences,
    });
    harden(win);
    // One step above the dimmed screen, so the picture stays visible through bedtime.
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.once('ready-to-show', () => reveal(win));
    this.recorder?.attach('sees', win);
    win.on('closed', () => {
      if (this.sees === win) this.sees = null;
      onClosed();
    });
    void win.loadFile(PAGE('sees'));
    this.sees = win;
  }

  closeSees(): void {
    if (this.sees && !this.sees.isDestroyed()) this.sees.close();
    this.sees = null;
  }

  // ----- overlays --------------------------------------------------------------------------

  private makeOverlay(display: Display): BrowserWindow {
    const b: Rectangle = display.bounds;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      focusable: false,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      title: 'Three Yawns',
      ...(MAC ? { type: 'panel' as const, roundedCorners: false } : {}),
      webPreferences,
    });
    harden(win);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(true);
    win.once('ready-to-show', () => reveal(win));
    this.recorder?.attach('overlay', win);
    win.on('closed', () => this.overlays.delete(display.id));
    void win.loadFile(PAGE('overlay'), { query: { primary: String(display.id === this.primaryId()) } });
    return win;
  }

  /** The screen the pointer is on: that is where the list goes. */
  private primaryId(): number {
    if (RECORD_DIR) return screen.getPrimaryDisplay().id;
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
  }

  /** Make sure every screen has its overlay (they start clear and click-through). */
  ensureOverlays(): void {
    // Recording: one pretend screen, the size of the pretend desktop.
    const displays: Display[] = RECORD_DIR
      ? [{ ...screen.getPrimaryDisplay(), bounds: { ...DESK }, workArea: { ...DESK } }]
      : screen.getAllDisplays();
    for (const d of displays) {
      const have = this.overlays.get(d.id);
      if (have && !have.isDestroyed()) {
        have.setBounds(d.bounds);
        continue;
      }
      this.overlays.set(d.id, this.makeOverlay(d));
    }
    for (const [id, win] of this.overlays) {
      if (!displays.some((d) => d.id === id)) {
        if (!win.isDestroyed()) win.close();
        this.overlays.delete(id);
      }
    }
  }

  /** While the list is up the overlay takes clicks and keys; otherwise everything passes through. */
  setOverlayInteractive(on: boolean): void {
    if (on === this.overlayInteractive) return;
    this.overlayInteractive = on;
    for (const win of this.overlays.values()) {
      if (win.isDestroyed()) continue;
      win.setIgnoreMouseEvents(!on);
      win.setFocusable(on);
      if (on) reveal(win, true);
    }
  }

  closeOverlays(): void {
    this.overlayInteractive = false;
    for (const win of this.overlays.values()) if (!win.isDestroyed()) win.close();
    this.overlays.clear();
  }
}
