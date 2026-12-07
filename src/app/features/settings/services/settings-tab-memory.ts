import { Injectable, signal } from '@angular/core';
import type { SettingsTab } from '../lib/settings-tabs';

/**
 * The Settings tab the player last stood on, for this session only: Settings
 * opens on it again until the page reloads. Deliberately not persisted — a
 * new session starts on the first tab, where the account is.
 *
 * A root service rather than a module variable, so it belongs to one app
 * (and one TestBed) and never leaks between spec files sharing a worker.
 */
@Injectable({ providedIn: 'root' })
export class SettingsTabMemory {
    readonly last = signal<SettingsTab | null>(null);
}
