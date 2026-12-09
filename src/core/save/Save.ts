import { LocalStorageAdapter } from './LocalStorageAdapter';
import type { SaveAdapter } from './SaveAdapter';
import { freshSave, type SaveV1 } from './SaveV1';

/** Process-wide save handle. `Save.get()` is the live object; mutate it then `Save.commit()`. */
class SaveStore {
  private adapter: SaveAdapter = new LocalStorageAdapter();
  private data: SaveV1 | null = null;

  useAdapter(adapter: SaveAdapter): void {
    this.adapter = adapter;
    this.data = null;
  }

  get(): SaveV1 {
    if (!this.data) this.data = this.adapter.load();
    return this.data;
  }

  commit(): void {
    if (this.data) this.adapter.save(this.data);
  }

  /** New Game: progress, run clock and one-off moments start over; options (controls, assists, speedrun) stay. */
  reset(): void {
    const options = this.data?.options;
    this.data = freshSave();
    if (options) this.data.options = options;
    this.adapter.clear();
    this.commit();
  }

  hasProgress(): boolean {
    const s = this.get();
    return s.cleared.length > 0 || Object.keys(s.geoducks).length > 0 || s.lattesTotal > 0;
  }

  recordClear(levelId: string, timeMs: number, geoducks: boolean[], lattes: number, nextLevelId?: string): void {
    const s = this.get();
    if (!s.cleared.includes(levelId)) s.cleared.push(levelId);
    if (nextLevelId && !s.unlocked.includes(nextLevelId)) s.unlocked.push(nextLevelId);
    const prev = s.geoducks[levelId] ?? [false, false, false];
    s.geoducks[levelId] = prev.map((v, i) => v || geoducks[i] === true);
    s.lattesTotal += lattes;
    if (!(levelId in s.bestTimes) || timeMs < s.bestTimes[levelId]) s.bestTimes[levelId] = timeMs;
    this.commit();
  }

  recordGeoduck(levelId: string, index: number): void {
    const s = this.get();
    const prev = s.geoducks[levelId] ?? [false, false, false];
    prev[index] = true;
    s.geoducks[levelId] = prev;
    this.commit();
  }

  /** Speedrun clock: game time is added while a level runs; written to storage now and then. */
  addRunTime(ms: number): void {
    this.get().speedrun.totalMs += ms;
  }

  /** The first time a world is finished on this run, its split is the run clock at that moment. */
  recordSplit(key: string): void {
    const sr = this.get().speedrun;
    if (!(key in sr.splits)) sr.splits[key] = sr.totalMs;
    this.commit();
  }

  resetSpeedrun(): void {
    this.get().speedrun = { totalMs: 0, splits: {} };
    this.commit();
  }

  /** Marks a one-off moment as shown; false if it already had been. */
  markSeen(key: string): boolean {
    const s = this.get();
    if (s.seen.includes(key)) return false;
    s.seen.push(key);
    this.commit();
    return true;
  }

  totalGeoducks(): number {
    return Object.values(this.get().geoducks).reduce((n, arr) => n + arr.filter(Boolean).length, 0);
  }
}

export const Save = new SaveStore();
