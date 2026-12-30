import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { MusicService } from '../../../core/services/music/music.service';
import { CAMP_BGM, NIGHT_BGM, PLOT_BGM } from '../../../shared/config/music-registry';

/** The device's choice of song at home (`HOME_SONGS`); absent while the home plays its own by the hour. */
export const HOME_SONG_KEY = 'pmd:home-song';

/** The songs a player may have at home at every hour: the camp's of today, and the base's old theme. */
export const HOME_SONGS = ['camp', 'base'] as const;
export type HomeSong = (typeof HOME_SONGS)[number];

const TRACKS: Readonly<Record<HomeSong, string>> = { camp: CAMP_BGM, base: PLOT_BGM };

/** The title of each song the home plays by itself or by choice. Literal keys, for `i18n-keys.spec.ts`. */
const TITLE_KEYS: Readonly<Record<string, string>> = {
    [CAMP_BGM]: 'story.home.song.name.camp',
    [PLOT_BGM]: 'story.home.song.name.base',
    [NIGHT_BGM]: 'story.home.song.name.night',
};

/**
 * Which track the home should move its music to now, or null to leave it
 * alone: only one of the home's own songs gives way. A story's score, a
 * room's own track and silence belong to whoever started them, and they give
 * the home its song back through `mapMusic()`.
 */
export function homeSongChange(now: string, playing: string | null): string | null {
    return playing !== null && playing !== now && playing in TITLE_KEYS ? now : null;
}

function stored(): HomeSong | null {
    try {
        const value = localStorage.getItem(HOME_SONG_KEY);
        return HOME_SONGS.find(song => song === value) ?? null;
    } catch {
        return null;
    }
}

/**
 * The song at the player's own home, camp and house (owner 2026-12-29:
 * "let the player choose between today's camp song and the old theme").
 *
 * With no choice the home plays what it always did: the camp's song by day
 * and the night's after dark. A song that was chosen plays at every hour,
 * the night too, or a player choosing after dark would hear nothing change.
 * Kept on the device, never in the save, and never heard at somebody else's
 * home (`PlotScene.hourMusic`).
 */
@Injectable({ providedIn: 'root' })
export class HomeSongService {
    private readonly music = inject(MusicService);
    private readonly translations = inject(TranslationService);
    private readonly _choice = signal(stored());
    /** The song chosen for every hour, or null: the home's own by the hour. */
    readonly choice = this._choice.asReadonly();
    /** The chosen song's track, or null with none chosen. */
    readonly track = computed(() => {
        const choice = this._choice();
        return choice && TRACKS[choice];
    });
    /** The title of the home's song playing now, or null while something else plays, or nothing. */
    private readonly titleKey = computed(() => TITLE_KEYS[this.music.track() ?? ''] ?? null);
    private readonly opener = signal<(() => void) | null>(null);
    /** The player is at their own home: the song's button is there, in the HUD dock or the camp's 3D row. */
    readonly offered = computed(() => this.opener() !== null);

    choose(choice: HomeSong | null): void {
        this._choice.set(choice);
        try {
            if (choice) localStorage.setItem(HOME_SONG_KEY, choice);
            else localStorage.removeItem(HOME_SONG_KEY);
        } catch {
            // Storage is blocked: the choice lasts as long as the page.
        }
    }

    /** What the button says: "Song: Wayfarer's Rest", or what it is for while another song plays. */
    buttonLabel(): string {
        const key = this.titleKey();
        return key ? this.t('story.home.song.button', { song: this.t(key) }) : this.t('story.home.song.title');
    }

    /** The choice's line about what plays now. */
    playingLine(): string {
        const key = this.titleKey();
        if (key) return this.t('story.home.song.playing', { song: this.t(key) });
        return this.t(this.music.track() ? 'story.home.song.playing-other' : 'story.home.song.playing-none');
    }

    /** The scene the player is home in opens the choice, for as long as the home is theirs; the returned function takes it back. */
    setOpener(open: () => void): () => void {
        this.opener.set(open);
        return () => {
            if (this.opener() === open) this.opener.set(null);
        };
    }

    /** The song button, wherever it is drawn. */
    openMenu(): void {
        this.opener()?.();
    }

    private t(key: string, params?: Record<string, string>): string {
        return this.translations.instant(key, params) as string;
    }
}
