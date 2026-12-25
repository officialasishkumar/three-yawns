/**
 * Everything the app keeps, in one JSON file in the user-data folder, plus the SDK key,
 * which is stored separately and encrypted with the operating system's keychain when it has one.
 */
import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, type Night, type SelfCheck, type Settings } from '../shared/types';
import type { EveningSnapshot } from '../core/evening';

interface Saved {
  version: 1;
  settings: Settings;
  /** The night in progress, so a restart does not lose the count. */
  tonight: { night: Night; evening: Partial<EveningSnapshot>; paused: boolean } | null;
  nights: Night[];
  lastCheck: SelfCheck | null;
}

const KEEP_NIGHTS = 120;

function fresh(): Saved {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, tonight: null, nights: [], lastCheck: null };
}

export class Store {
  private readonly dir: string;
  private readonly file: string;
  private readonly keyFile: string;
  private data: Saved;
  private timer: NodeJS.Timeout | null = null;

  constructor(dir = app.getPath('userData')) {
    this.dir = dir;
    this.file = join(dir, 'three-yawns.json');
    this.keyFile = join(dir, 'sdk-key');
    this.data = this.read();
  }

  private read(): Saved {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Saved>;
      const base = fresh();
      return {
        version: 1,
        settings: { ...base.settings, ...(raw.settings ?? {}) },
        tonight: raw.tonight ?? null,
        nights: Array.isArray(raw.nights) ? raw.nights : [],
        lastCheck: raw.lastCheck ?? null,
      };
    } catch {
      return fresh();
    }
  }

  get settings(): Settings {
    return this.data.settings;
  }
  get nights(): Night[] {
    return this.data.nights;
  }
  get tonight(): Saved['tonight'] {
    return this.data.tonight;
  }
  get lastCheck(): SelfCheck | null {
    return this.data.lastCheck;
  }

  patchSettings(patch: Partial<Settings>): void {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
  }

  setTonight(t: Saved['tonight']): void {
    this.data.tonight = t;
    this.save();
  }

  setLastCheck(c: SelfCheck): void {
    this.data.lastCheck = c;
    this.save();
  }

  /** Moves a finished night into the history (replacing any earlier record of the same night). */
  fileNight(night: Night): void {
    this.data.nights = [night, ...this.data.nights.filter((n) => n.id !== night.id)].slice(0, KEEP_NIGHTS);
    this.save();
  }

  updateNight(id: string, patch: Partial<Night>): void {
    this.data.nights = this.data.nights.map((n) => (n.id === id ? { ...n, ...patch } : n));
    this.save();
  }

  /** Writes soon; several changes in a row become one write. */
  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 250);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      mkdirSync(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (e) {
      console.error('[store] could not save', e);
    }
  }

  // ----- SDK key ---------------------------------------------------------------------------

  /** The key from the keychain-encrypted file, or from the environment when developing. */
  getKey(): string | null {
    try {
      if (existsSync(this.keyFile)) {
        const raw = readFileSync(this.keyFile);
        const text =
          raw.subarray(0, 4).toString() === 'enc:' && safeStorage.isEncryptionAvailable()
            ? safeStorage.decryptString(raw.subarray(4))
            : raw.subarray(0, 4).toString() === 'raw:'
              ? raw.subarray(4).toString('utf8')
              : '';
        if (text.trim()) return text.trim();
      }
    } catch (e) {
      console.error('[store] could not read the key', e);
    }
    const env = process.env.SMARTSPECTRA_API_KEY?.trim();
    return env ? env : null;
  }

  setKey(key: string): void {
    const clean = key.trim();
    mkdirSync(this.dir, { recursive: true });
    if (!clean) {
      rmSync(this.keyFile, { force: true });
      return;
    }
    const body = safeStorage.isEncryptionAvailable()
      ? Buffer.concat([Buffer.from('enc:'), safeStorage.encryptString(clean)])
      : Buffer.concat([Buffer.from('raw:'), Buffer.from(clean, 'utf8')]);
    writeFileSync(this.keyFile, body, { mode: 0o600 });
  }

  /** The delete button: the list, the settings, every night, the test result and the key. */
  deleteEverything(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    rmSync(this.file, { force: true });
    rmSync(`${this.file}.tmp`, { force: true });
    rmSync(this.keyFile, { force: true });
    this.data = fresh();
  }
}
