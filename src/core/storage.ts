/**
 * Storage for the app, in one place.
 *
 * - `kv`: small keys (settings, favorites, sort orders) in Capacitor
 *   Preferences (SharedPreferences on Android, localStorage in the browser).
 * - Files: larger JSON (the catalog, Liked, history, the lyrics cache) through our
 *   JukeFiles plugin: `cyberjuke/<name>.json` in the app's files, or
 *   `cyberjuke-cache/<name>.json` in its cache. In the browser they fall back
 *   to localStorage (`cyberjuke.file:<path>`).
 *
 * A file write is skipped when the text is the same as what was last read or
 * written. Reads, writes and removes of one file run one at a time, in call order
 * (of writes queued meanwhile, the latest wins), so a remove can't be undone by a
 * write still going. A native write replaces the file whole or not at all, so a crash
 * or an empty battery can't lose what was there. A file that is there but can't be
 * read isn't overwritten until a read works again.
 *
 * Migration: a file made from data that used to live in Preferences names its old
 * keys. When the file doesn't exist yet, the first old key found is copied into it
 * and, once that write has succeeded, every old key is removed. Readers accept the
 * old shapes, so the next save rewrites the file in the new one.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { logError } from './log';

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Capacitor Preferences. */
export const kv: KV = {
  get: async (key) => (await Preferences.get({ key })).value,
  set: async (key, value) => {
    await Preferences.set({ key, value });
  },
  remove: async (key) => {
    await Preferences.remove({ key });
  },
};

/** Read a JSON value from a small key; `fallback` when missing or unreadable. */
export async function readJson<T>(store: KV, key: string, fallback: T): Promise<T> {
  try {
    const value = await store.get(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Write a JSON value to a small key. A failed write is logged (the place only, never the value) and the app goes on. */
export function writeJson(store: Pick<KV, 'set'>, key: string, value: unknown): void {
  store.set(key, JSON.stringify(value)).catch((e) => logError('storage.kv', e));
}

type Area = 'data' | 'cache';
const AREA_DIRS: Record<Area, string> = { data: 'cyberjuke', cache: 'cyberjuke-cache' };

export function filePath(area: Area, name: string): string {
  return `${AREA_DIRS[area]}/${name}.json`;
}

/** Where file text lives: the device filesystem, or localStorage in the browser. */
export interface FileBackend {
  /** The file's text, or null when there is none. Rejects when it exists but can't be read. */
  read(area: Area, path: string): Promise<string | null>;
  write(area: Area, path: string, text: string): Promise<void>;
  remove(area: Area, path: string): Promise<void>;
}

interface JukeFilesPlugin {
  /** null: there is none. Rejects when it can't be read. */
  read(o: { path: string }): Promise<{ text: string | null }>;
  /** Whole or not at all; rejects when it isn't saved. */
  write(o: { path: string; text: string }): Promise<void>;
  remove(o: { path: string }): Promise<void>;
}
const JukeFiles = registerPlugin<JukeFilesPlugin>('JukeFiles');

/** The JukeFiles plugin (FilesPlugin.kt): the path says which of the app's folders. */
const nativeFiles: FileBackend = {
  read: async (_area, path) => (await JukeFiles.read({ path })).text,
  write: (_area, path, text) => JukeFiles.write({ path, text }),
  remove: (_area, path) => JukeFiles.remove({ path }),
};

export const LOCAL_FILE_PREFIX = 'cyberjuke.file:';

/** localStorage, for the browser build (dev, e2e). */
export function localFiles(ls: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage): FileBackend {
  const k = (area: Area, path: string) => `${LOCAL_FILE_PREFIX}${area}/${path}`;
  return {
    read: async (area, path) => ls.getItem(k(area, path)),
    write: async (area, path, text) => ls.setItem(k(area, path), text),
    remove: async (area, path) => ls.removeItem(k(area, path)),
  };
}

let defaultBackend: FileBackend | null = null;
function files(): FileBackend {
  return (defaultBackend ??= Capacitor.isNativePlatform() ? nativeFiles : localFiles());
}

interface TextFileOptions {
  backend?: FileBackend;
  /** Preferences keys this file replaces (newest shape first). */
  legacyKeys?: readonly string[];
  kv?: KV;
}

export interface TextFile {
  readonly path: string;
  /**
   * The text (migrating old keys on first use), or null when there is none. Never
   * rejects: a read that fails (the file is there but can't be read) returns null and
   * sets `unreadable`.
   */
  read(): Promise<string | null>;
  /**
   * Write unless it's what the file already holds. Never rejects (failures are logged):
   * true when the file holds it, or what was asked for after it.
   * Skipped while `unreadable`: a file we couldn't read isn't replaced by what we have
   * without it. A later read() that works lifts that.
   */
  write(text: string): Promise<boolean>;
  /** Delete the file, after any write still going (it can't come back). */
  remove(): Promise<void>;
  /** The last read failed for a reason other than a missing file. */
  readonly unreadable: boolean;
}

export function textFile(area: Area, name: string, opts: TextFileOptions = {}): TextFile {
  const path = filePath(area, name);
  const backend = () => opts.backend ?? files();
  const store = opts.kv ?? kv;
  const legacy = opts.legacyKeys ?? [];
  /** What the file holds, as far as we know (undefined: unknown). */
  let last: string | null | undefined;
  let pending: string | null = null;
  let writing: Promise<boolean> | null = null;
  let unreadable = false;
  /** Bumped by remove(): a write loop from before it stops. */
  let gen = 0;
  /** Every write, remove and read of the file, in call order: none of them overlap. */
  let chain: Promise<unknown> = Promise.resolve();
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    const p = chain.then(job);
    chain = p.catch(() => {});
    return p;
  };

  async function drain(g: number): Promise<boolean> {
    let saved = false;
    while (pending != null && g === gen) {
      const text = pending;
      pending = null;
      try {
        if (unreadable) throw new Error('skipped: the file could not be read'); // found out since it was asked for
        await backend().write(area, path, text);
        saved = true;
      } catch (e) {
        logError(`storage.write ${path}`, e);
        saved = false;
        if (last === text) last = undefined; // retry next time, even with the same text
      }
    }
    if (g !== gen) return false; // removed meanwhile
    writing = null;
    return saved;
  }

  async function dropLegacy(): Promise<void> {
    for (const key of legacy) await store.remove(key).catch(() => {});
  }

  return {
    path,
    get unreadable() {
      return unreadable;
    },
    read() {
      // After the writes already asked for, so it sees what they wrote.
      return queue(async () => {
        let text: string | null;
        try {
          text = await backend().read(area, path);
        } catch (e) {
          logError(`storage.read ${path}`, e);
          unreadable = true;
          return null;
        }
        unreadable = false;
        if (text != null) {
          // A write asked for meanwhile is newer than what's on disk.
          if (!writing) last = text;
          // A previous migration may have stopped before removing the old keys.
          if (legacy.length) void dropLegacy();
          return text;
        }
        for (const key of legacy) {
          const old = await store.get(key).catch(() => null);
          if (!old) continue;
          try {
            await backend().write(area, path, old);
            if (!writing) last = old;
            await dropLegacy();
          } catch (e) {
            // Keep the old keys: the migration runs again next start.
            logError(`storage.migrate ${path}`, e);
          }
          return old;
        }
        if (!writing) last = null;
        return null;
      });
    },
    write(text) {
      if (unreadable) {
        logError(`storage.write ${path}`, new Error('skipped: the file could not be read'));
        return Promise.resolve(false);
      }
      if (text === last || text === pending) return writing ?? Promise.resolve(true);
      last = text;
      pending = text;
      const g = gen;
      return (writing ??= queue(() => drain(g)));
    },
    remove() {
      gen++;
      pending = null;
      writing = null;
      last = null;
      return queue(async () => {
        try {
          await backend().remove(area, path);
          // Nothing unread is left to protect from a write.
          unreadable = false;
        } catch (e) {
          logError(`storage.remove ${path}`, e);
        }
        await dropLegacy();
      });
    },
  };
}

/** How long after a save that failed it's tried again, until one works. */
export const SAVE_RETRY_MS = 60_000;

/** Told when a list couldn't be saved (a full phone), once until a save of it works: the app says so. */
let unsaved: () => void = () => {};
export function onUnsaved(fn: () => void): void {
  unsaved = fn;
}

/** A JSON value in a file (see textFile): the person's own lists. `parse` checks what was read. */
export interface JsonFile<T> {
  readonly path: string;
  load(): Promise<T | null>;
  /** As TextFile.write: whether it's saved. One that failed is tried again by itself (and see onUnsaved). */
  save(value: T): Promise<boolean>;
  /** The last load failed for a reason other than a missing file (see TextFile.unreadable). */
  readonly unreadable?: boolean;
}

export function jsonFile<T>(area: Area, name: string, parse: (raw: unknown) => T | null, opts: TextFileOptions = {}): JsonFile<T> {
  const file = textFile(area, name, opts);
  let retry: ReturnType<typeof setTimeout>;
  let failing = false;
  async function save(value: T): Promise<boolean> {
    clearTimeout(retry);
    const saved = await file.write(JSON.stringify(value));
    if (saved) failing = false;
    // A file that can't be read isn't written to: whoever loads it reads it again first.
    else if (!file.unreadable) {
      if (!failing) unsaved();
      failing = true;
      clearTimeout(retry);
      retry = setTimeout(() => void save(value), SAVE_RETRY_MS);
    }
    return saved;
  }
  return {
    path: file.path,
    get unreadable() {
      return file.unreadable;
    },
    async load() {
      const text = await file.read();
      if (text == null) return null;
      try {
        return parse(JSON.parse(text));
      } catch {
        return null; // corrupt: start over (the next save replaces it)
      }
    },
    save,
  };
}
