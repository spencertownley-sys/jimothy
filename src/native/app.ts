import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { LocalStorageAdapter, SAVE_KEY } from '../core/save/LocalStorageAdapter';
import type { SaveV1 } from '../core/save/SaveV1';

/**
 * The iPhone app (Capacitor) runs this same game. Everything here is a no-op in a browser.
 *
 * Saves: the game keeps its save in localStorage, which iOS may clear from an app's web view when
 * the phone runs low on space. The app keeps a copy in the app's own settings store (Capacitor
 * Preferences) and puts it back before the game reads it.
 */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** Before the game boots: if localStorage lost the save but the backup has one, restore it. */
export async function restoreNativeSave(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const local = localStorage.getItem(SAVE_KEY);
    const { value } = await Preferences.get({ key: SAVE_KEY });
    if (!local && value) localStorage.setItem(SAVE_KEY, value);
    else if (local && local !== value) await Preferences.set({ key: SAVE_KEY, value: local });
  } catch {
    /* the game still runs on localStorage alone */
  }
}

/** The browser's save adapter, plus a copy of every write in the app's settings store. */
export class NativeSaveAdapter extends LocalStorageAdapter {
  override save(data: SaveV1): void {
    super.save(data);
    void Preferences.set({ key: SAVE_KEY, value: JSON.stringify(data) }).catch(() => undefined);
  }

  override clear(): void {
    super.clear();
    void Preferences.remove({ key: SAVE_KEY }).catch(() => undefined);
  }
}
