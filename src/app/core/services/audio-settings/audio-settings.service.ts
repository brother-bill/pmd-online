import { Injectable, computed, signal } from '@angular/core';

const STORAGE_KEY = 'pmd:audio-settings';

/**
 * v2 (2026-07): default master dropped 100% → 30%. The old default was set
 * while the menu theme bypassed the mixer at a whisper; with every track on
 * the mixer, 100% master is uncomfortably loud. Stored v1 settings get
 * master re-baselined once (music/sfx choices are kept).
 */
const SETTINGS_VERSION = 2;
const DEFAULT_MASTER = 0.3;

interface StoredSettings {
    v?: number;
    master: number;
    music: number;
    sfx: number;
}

/**
 * User-facing volume settings (main menu → Settings → Audio), persisted in
 * localStorage. Consumers multiply their own baseline levels by these
 * gains: MusicService applies `musicGain` to the music element's GainNode
 * (`AudioGraphService` — NOT `el.volume`, which iOS ignores), and the
 * Phaser game's global sound volume follows `sfxGain` (all in-game
 * one-shots go through Phaser's sound manager, whose WebAudio backend is
 * a gain node too, so those sliders already worked everywhere).
 */
@Injectable({ providedIn: 'root' })
export class AudioSettingsService {
    private readonly _master = signal(DEFAULT_MASTER);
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
                if (typeof stored.music === 'number') this._music.set(clamp(stored.music));
                if (typeof stored.sfx === 'number') this._sfx.set(clamp(stored.sfx));
                if ((stored.v ?? 1) >= SETTINGS_VERSION) {
                    if (typeof stored.master === 'number') {
                        this._master.set(clamp(stored.master));
                    }
                } else {
                    // v1 → v2: re-baseline master to the new 30% default
                    this.persist();
                }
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
                    v: SETTINGS_VERSION,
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
