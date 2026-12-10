import { Injectable, signal } from '@angular/core';
import { open } from '@tauri-apps/plugin-dialog';
import { invokeCommand, isTauriRuntime } from '../ipc/tauri-ipc';

const STORAGE_KEY = 'dexorium.sprites.folder';

@Injectable({ providedIn: 'root' })
export class SpriteFolderService {
  /**
   * Folder whose images can be loaded. It only holds a value once the desktop shell has opened
   * that folder to the WebView, so sprites never try (and fail) to load before it is allowed.
   */
  readonly folder = signal<string | null>(null);

  constructor() {
    const stored = this.load();
    if (stored) {
      void this.allow(stored).then((allowed) => {
        if (allowed) {
          this.folder.set(stored);
        }
      });
    }
  }

  /** Asks the desktop shell to open the folder; the browser preview needs no permission. */
  private async allow(folder: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }

    try {
      await invokeCommand<void>('allow_sprite_folder', { path: folder });
      return true;
    } catch {
      return false;
    }
  }

  private load(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  private persist(value: string | null): void {
    try {
      if (value) {
        localStorage.setItem(STORAGE_KEY, value);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures (private mode, quota, ...).
    }
  }

  async pickFolder(): Promise<void> {
    if (!isTauriRuntime()) {
      return;
    }

    const selected = await open({ directory: true, multiple: false, title: 'Sprites folder' });
    if (typeof selected === 'string' && selected.length > 0 && (await this.allow(selected))) {
      this.folder.set(selected);
      this.persist(selected);
    }
  }

  clear(): void {
    this.folder.set(null);
    this.persist(null);
  }
}
