import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DEFAULT_WORLD_PATH = path.join(DATA_DIR, 'default-world.json');
const ACTIVE_WORLD_PATH = path.join(DATA_DIR, 'world.json');

const DEBOUNCE_MS = 1500;
const MAX_BACKUPS = 10;
const PERIODIC_BACKUP_MS = 5 * 60 * 1000;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Normalizes world metadata before persisting world state to disk.
 */
// AIGEN - padahal mah di json gpp sih save aja password-nya biar tiap player juga bisa langsung konek gitu secara seamless, lagian itu kan servernya tuh dari container docker, dan itu password-nya punyanya si vnc server, gimana? jadi gimana biar password bisa di save ke servernya juga? seperti IP addres dan port-nya saat ini
export function sanitizeWorldState(state) {
  const clone = JSON.parse(JSON.stringify(state));
  clone.schemaVersion = 1;
  clone.updatedAt = new Date().toISOString();
  return clone;
}

/**
 * Windows-safe JSON WorldStore with serialized write queue, unique temp-file
 * atomic rename with EPERM/EBUSY retries, debounced auto-save, and rotating backups.
 */
export class WorldStore {
  constructor({
    dataDir = DATA_DIR,
    defaultWorldPath = DEFAULT_WORLD_PATH,
    activeWorldPath = ACTIVE_WORLD_PATH,
    backupsDir = BACKUPS_DIR,
  } = {}) {
    this.dataDir = dataDir;
    this.defaultWorldPath = defaultWorldPath;
    this.activeWorldPath = activeWorldPath;
    this.backupsDir = backupsDir;

    this._writeChain = Promise.resolve();
    this._debounceTimer = null;
    this._pendingState = null;
    this._dirtySinceBackup = false;
    this._periodicTimer = null;
  }

  async _ensureDirs() {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.backupsDir, { recursive: true });
  }

  async _atomicWriteJson(targetPath, dataObj) {
    await this._ensureDirs();
    const payload = JSON.stringify(sanitizeWorldState(dataObj), null, 2);
    const tmpName = `world.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    const tmpPath = path.join(this.dataDir, tmpName);

    await fs.writeFile(tmpPath, payload, 'utf8');

    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await fs.rename(tmpPath, targetPath);
        return;
      } catch (err) {
        lastErr = err;
        if (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') {
          await delay(50 * (attempt + 1));
          continue;
        }
        break;
      }
    }

    // Cleanup temp file on unexpected failure
    await fs.unlink(tmpPath).catch(() => {});
    throw lastErr;
  }

  _enqueue(taskFn) {
    const next = this._writeChain.then(taskFn, taskFn);
    this._writeChain = next.catch(() => {});
    return next;
  }

  async readDefaultWorld() {
    const raw = await fs.readFile(this.defaultWorldPath, 'utf8');
    return sanitizeWorldState(JSON.parse(raw));
  }

  async load() {
    await this._ensureDirs();
    try {
      const raw = await fs.readFile(this.activeWorldPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.entities)) {
        return parsed;
      }
    } catch {
      // Missing or invalid world.json -> fall back to seed
    }

    const seed = await this.readDefaultWorld();
    await this._enqueue(() => this._atomicWriteJson(this.activeWorldPath, seed));
    return seed;
  }

  scheduleSave(state) {
    this._pendingState = sanitizeWorldState(state);
    this._dirtySinceBackup = true;
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this._debounceTimer = null;
      this.flush().catch((err) => {
        console.error('[WorldStore] Debounced save failed:', err.message);
      });
    }, DEBOUNCE_MS);
  }

  flush(explicitState = null) {
    if (explicitState) {
      this._pendingState = sanitizeWorldState(explicitState);
      this._dirtySinceBackup = true;
    }
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    const snapshot = this._pendingState;
    if (!snapshot) return this._writeChain;
    this._pendingState = null;

    return this._enqueue(() => this._atomicWriteJson(this.activeWorldPath, snapshot));
  }

  async backup(currentState, tag = 'auto') {
    if (!currentState) return null;
    const safeTag = String(tag).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'auto';
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `world-${ts}-${safeTag}.json`;
    const dest = path.join(this.backupsDir, filename);

    await this._enqueue(async () => {
      await this._atomicWriteJson(dest, currentState);
      await this._pruneBackups();
    });
    this._dirtySinceBackup = false;
    return dest;
  }

  async _pruneBackups() {
    try {
      const entries = await fs.readdir(this.backupsDir);
      const backups = entries
        .filter((f) => f.startsWith('world-') && f.endsWith('.json'))
        .sort();
      while (backups.length > MAX_BACKUPS) {
        const oldest = backups.shift();
        await fs.unlink(path.join(this.backupsDir, oldest)).catch(() => {});
      }
    } catch {
      // Ignore prune errors
    }
  }

  async resetToDefault(currentState = null) {
    if (currentState) {
      await this.backup(currentState, 'before-reset').catch(() => {});
    }
    const seed = await this.readDefaultWorld();
    await this.flush(seed);
    return seed;
  }

  startPeriodicBackup(getStateFn) {
    if (this._periodicTimer) clearInterval(this._periodicTimer);
    this._periodicTimer = setInterval(() => {
      if (!this._dirtySinceBackup) return;
      const st = getStateFn?.();
      if (st) {
        this.backup(st, 'periodic').catch((err) => {
          console.error('[WorldStore] Periodic backup failed:', err.message);
        });
      }
    }, PERIODIC_BACKUP_MS);
    this._periodicTimer.unref?.();
  }

  stop() {
    if (this._periodicTimer) {
      clearInterval(this._periodicTimer);
      this._periodicTimer = null;
    }
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
  }
}
