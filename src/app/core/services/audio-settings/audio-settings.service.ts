import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { clamp01 } from '../../../shared/lib/util/clamp';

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
    /** The quick mute (Ctrl/Cmd+M). Absent in a save from before it: off. */
    muted?: boolean;
    /** "Mute when the tab is in the background". Absent: off (owner 2026-12-06). */
    muteInBackground?: boolean;
}

/**
 * User-facing volume settings (main menu → Settings → Audio), persisted in
 * localStorage. Consumers multiply their own baseline levels by these
 * gains: MusicService applies `musicGain` to the music element's GainNode
 * (`AudioGraphService` — NOT `el.volume`, which iOS ignores), and the
 * Phaser game's global sound volume follows `sfxGain` (all in-game
 * one-shots go through Phaser's sound manager, whose WebAudio backend is
 * a gain node too, so those sliders already worked everywhere).
 *
 * Two switches sit over the sliders and never move them (owner, 2026-12-06):
 *
 * - `muted`, the quick mute (`INPUT_ACTIONS.AUDIO_MUTE`, Ctrl+M or Cmd+M by
 *   default, `MuteShortcutComponent`). It persists, like the sliders, it
 *   reaches every open tab of the game (`start()`, owner 2026-12-09), and
 *   the HUD dock shows a speaker button for as long as it is on.
 * - `muteInBackground`, off by default: while it is on, the game is silent
 *   whenever the page is hidden (another tab, a minimized window). The page
 *   state comes from `visibilitychange`, armed in `start()`
 *   (`provideAudioSettings()`).
 *
 * Either one makes `silenced` true, and `musicGain` and `sfxGain` read 0
 * while it is. Every sound in the game already goes through one of those
 * two gains, so muting is one switch here rather than one per player of
 * sound; a level that a fade owns gives way to it (`MusicService`,
 * `AmbienceService`, `TitleVideoService`).
 */
@Injectable({ providedIn: 'root' })
export class AudioSettingsService {
    private readonly _master = signal(DEFAULT_MASTER);
    private readonly _music = signal(0.7);
    private readonly _sfx = signal(1);

    private readonly _muted = signal(false);
    private readonly _muteInBackground = signal(false);
    private readonly _pageHidden = signal(false);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private started = false;

    readonly master = this._master.asReadonly();
    readonly music = this._music.asReadonly();
    readonly sfx = this._sfx.asReadonly();
    /** The quick mute is on. */
    readonly muted = this._muted.asReadonly();
    /** The "Mute when the tab is in the background" setting. */
    readonly muteInBackground = this._muteInBackground.asReadonly();
    /** The page is hidden (`document.visibilityState`), as of the last `visibilitychange`. */
    readonly pageHidden = this._pageHidden.asReadonly();

    /** Nothing should sound: the quick mute, or a hidden page with background mute on. */
    readonly silenced = computed(() => this._muted() || (this._muteInBackground() && this._pageHidden()));

    /** Effective music multiplier (master × music), 0 while `silenced`. */
    readonly musicGain = computed(() => (this.silenced() ? 0 : this._master() * this._music()));
    /** Effective SFX multiplier (master × sfx), 0 while `silenced`. */
    readonly sfxGain = computed(() => (this.silenced() ? 0 : this._master() * this._sfx()));

    constructor() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw && !this.apply(raw)) {
                // v1 → v2: re-baseline master to the new 30% default
                this.persist();
            }
        } catch {
            /* corrupted storage — keep defaults */
        }
    }

    /**
     * Take a stored record (this tab's at boot, another tab's after) into the
     * signals. Returns false for a record from before v2, whose master is
     * left at the default rather than read. Throws on a record that is not
     * JSON; a field of the wrong type is skipped.
     */
    private apply(raw: string): boolean {
        const stored = JSON.parse(raw) as Partial<StoredSettings> | null;
        if (!stored || typeof stored !== 'object') return true;
        if (typeof stored.music === 'number') this._music.set(clamp01(stored.music));
        if (typeof stored.sfx === 'number') this._sfx.set(clamp01(stored.sfx));
        if (typeof stored.muted === 'boolean') this._muted.set(stored.muted);
        if (typeof stored.muteInBackground === 'boolean') this._muteInBackground.set(stored.muteInBackground);
        if ((stored.v ?? 1) < SETTINGS_VERSION) return false;
        if (typeof stored.master === 'number') this._master.set(clamp01(stored.master));
        return true;
    }

    /**
     * Follow the page's visibility, for `muteInBackground`, and the other
     * open tabs of the game (owner 2026-12-09: the quick mute has to mute
     * them too). Every tab keeps these settings in the one localStorage
     * record, and the browser fires `storage` in every OTHER tab of the
     * origin when one writes it, so a tab that hears it takes the record as
     * its own: the mute, the background switch and the sliders. Taking the
     * sliders too is what keeps a later write from this tab (its own mute,
     * say) from putting back the levels another tab just moved. A record
     * taken this way is not written back, so two tabs never echo.
     * `provideAudioSettings()` calls it at boot; a second call is a no-op.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
        const doc = this.document;
        const read = () => this._pageHidden.set(doc.visibilityState === 'hidden');
        read();
        doc.addEventListener('visibilitychange', read);
        const view = doc.defaultView;
        const sync = (event: StorageEvent) => {
            // A null key is another tab's localStorage.clear(): nothing to take.
            if (event.key !== STORAGE_KEY || event.newValue === null) return;
            try {
                this.apply(event.newValue);
            } catch {
                /* another tab wrote something unreadable: keep ours */
            }
        };
        view?.addEventListener('storage', sync);
        this.destroyRef.onDestroy(() => {
            doc.removeEventListener('visibilitychange', read);
            view?.removeEventListener('storage', sync);
        });
    }

    setMuted(muted: boolean): void {
        this._muted.set(muted);
        this.persist();
    }

    /** The quick mute's toggle; returns the new state. */
    toggleMuted(): boolean {
        this.setMuted(!this._muted());
        return this._muted();
    }

    setMuteInBackground(on: boolean): void {
        this._muteInBackground.set(on);
        this.persist();
    }

    setMaster(value: number): void {
        this._master.set(clamp01(value));
        this.persist();
    }

    setMusic(value: number): void {
        this._music.set(clamp01(value));
        this.persist();
    }

    setSfx(value: number): void {
        this._sfx.set(clamp01(value));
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
                    muted: this._muted(),
                    muteInBackground: this._muteInBackground(),
                } satisfies StoredSettings),
            );
        } catch {
            /* storage full/blocked — settings stay session-only */
        }
    }
}
