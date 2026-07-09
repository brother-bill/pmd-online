import { Injectable, computed, signal } from '@angular/core';

const STORAGE_KEY = 'pmd:audio-settings';

interface StoredSettings {
    master: number;
    music: number;
    sfx: number;
}

/**
 * User-facing volume settings (main menu → Settings → Audio), persisted in
 * localStorage. Consumers multiply their own baseline levels by these
 * gains: MusicService applies `musicGain` to the HTMLAudio element, and
 * the Phaser game's global sound volume follows `sfxGain` (all in-game
 * one-shots go through Phaser's sound manager).
 */
@Injectable({ providedIn: 'root' })
export class AudioSettingsService {
    private readonly _master = signal(1);
    private readonly _music = signal(0.7);
    private readonly _sfx = signal(1);

    readonly master = this._master.asReadonly();
    readonly music = this._music.asReadonly();
    readonly sfx = this._sfx.asReadonly();

    /** Effective music multiplier (master × music). */
    readonly musicGain = computed(() => this._master() * this._music());
    /** Effective SFX multiplier (master × sfx). */
    readonly sfxGain = computed(() => this._master() * this._sfx());

    constructor() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const stored = JSON.parse(raw) as Partial<StoredSettings>;
                if (typeof stored.master === 'number') this._master.set(clamp(stored.master));
                if (typeof stored.music === 'number') this._music.set(clamp(stored.music));
                if (typeof stored.sfx === 'number') this._sfx.set(clamp(stored.sfx));
            }
        } catch {
            /* corrupted storage — keep defaults */
        }
    }

    setMaster(value: number): void {
        this._master.set(clamp(value));
        this.persist();
    }

    setMusic(value: number): void {
        this._music.set(clamp(value));
        this.persist();
    }

    setSfx(value: number): void {
        this._sfx.set(clamp(value));
        this.persist();
    }

    private persist(): void {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                    master: this._master(),
                    music: this._music(),
                    sfx: this._sfx(),
                } satisfies StoredSettings),
            );
        } catch {
            /* storage full/blocked — settings stay session-only */
        }
    }
}

function clamp(value: number): number {
    return Math.min(1, Math.max(0, value));
}
