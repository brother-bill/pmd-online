import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { mixSeed, weightedIndex } from '../lib/util/rng';
import { BALANCE } from './balance.config';
import { MUSIC_CATALOG_ROWS } from './music-catalog.generated';
import { AMBIENCE_KINDS, MUSIC_FAVORITE, MUSIC_RETIRED, MUSIC_USES } from './music-catalog-rows';
import type { AmbienceKind, MusicUse } from './music-catalog-rows';

export { AMBIENCE_KINDS, MUSIC_USES };
export type { AmbienceKind, MusicUse };

/**
 * The music catalog (docs/design/music-catalog.md): every track of the CDN
 * soundtrack library, the scene uses it can serve, and whether the owner
 * marked it a favorite.
 *
 * Built from the owner's listening pass (`music-vibes.data.json`, 2026-11-28)
 * through the generated table beside this file, so the game carries ids,
 * uses and two flags rather than the owner's notes. A scene that wants music
 * for a kind of moment asks `pickTrack(use, …)`; it never hard-codes a
 * library id.
 */

/** One library track as the game sees it. */
export interface MusicTrack {
    /** `<game>/<slug>`, the id `music-registry.ts` and `MusicService` use. */
    readonly id: string;
    readonly uses: readonly MusicUse[];
    /** The owner marked it "nice song +1": the café's jukebox carries it, and the picker favors it. */
    readonly favorite: boolean;
    /** Neither described nor used: kept on the CDN, never offered. */
    readonly retired: boolean;
    /**
     * What the track carries when the owner named it ambience (the `ambience`
     * use): coast water, a river, underwater, wind, fire, or `plain`. Null
     * for every other track.
     */
    readonly ambience: AmbienceKind | null;
}

export const MUSIC_CATALOG: readonly MusicTrack[] = MUSIC_CATALOG_ROWS.map(([id, uses, flags, ambience]) => ({
    id,
    uses: uses === '' ? [] : (uses.split(' ') as MusicUse[]),
    favorite: (flags & MUSIC_FAVORITE) !== 0,
    retired: (flags & MUSIC_RETIRED) !== 0,
    ambience: ambience ?? null,
}));

const BY_ID: ReadonlyMap<string, MusicTrack> = new Map(MUSIC_CATALOG.map(track => [track.id, track]));

const BY_USE: ReadonlyMap<MusicUse, readonly MusicTrack[]> = new Map(
    MUSIC_USES.map(use => [use, MUSIC_CATALOG.filter(track => !track.retired && track.uses.includes(use))]),
);

/** The catalog's row for a library id, or undefined for anything else (a `custom/` or `feature/` track). */
export function catalogTrack(id: string): MusicTrack | undefined {
    return BY_ID.get(id);
}

/** True for a track the catalog retired: the picker and the jukebox never offer it. */
export function isRetiredTrack(id: string): boolean {
    return BY_ID.get(id)?.retired === true;
}

/** Every track that can serve `use`, in library order. Never a retired one. */
export function tracksFor(use: MusicUse): readonly MusicTrack[] {
    return BY_USE.get(use) ?? [];
}

/**
 * The tracks the owner named as ambience, in library order: every one of
 * `kind` when given, otherwise all of them. A place's ambient bed
 * (`ambience-registry.ts`) plays one of these as the place's music.
 */
export function ambienceTracks(kind?: AmbienceKind): readonly MusicTrack[] {
    const all = tracksFor('ambience');
    return kind === undefined ? all : all.filter(track => track.ambience === kind);
}

/** The owner's favorites, in library order (the café's jukebox lists every one). */
export function favoriteTracks(): readonly MusicTrack[] {
    return MUSIC_CATALOG.filter(track => track.favorite && !track.retired);
}

export interface PickTrackOptions {
    /**
     * Ids played recently, NEWEST LAST (a history you append to). The newest
     * is never picked again while the use has another track, and the
     * `BALANCE.musicPick.recentWindow` newest are skipped while any other
     * track is left.
     */
    readonly avoid?: readonly string[];
    /**
     * The same seed (and the same `avoid`) always gives the same track, so a
     * party that shares a seed hears one song. Without one the pick is
     * `Math.random`'s. Never the gameplay stream: choosing a song must not
     * move a combat roll.
     */
    readonly seed?: number | string;
}

/**
 * A track for `use`: favorites weighted `BALANCE.musicPick.favoriteWeight`
 * to every other track's `otherWeight`, never the track that just played,
 * and none of the last few while another is left.
 */
export function pickTrack(use: MusicUse, options: PickTrackOptions = {}): string {
    const pool = tracksFor(use);
    if (pool.length === 0) throw new Error(`music catalog: no track serves "${use}"`);
    const { favoriteWeight, otherWeight, recentWindow } = BALANCE.musicPick;
    const avoid = options.avoid ?? [];
    const last = avoid[avoid.length - 1];
    const fresh = pool.filter(track => track.id !== last);
    const candidates = fresh.length > 0 ? fresh : pool;
    const recent = new Set(avoid.slice(-recentWindow));
    const unheard = candidates.filter(track => !recent.has(track.id));
    const from = unheard.length > 0 ? unheard : candidates;
    const weights = from.map(track => (track.favorite ? favoriteWeight : otherWeight));
    return from[weightedIndex(weights, pickRng(use, options.seed))].id;
}

function pickRng(use: MusicUse, seed: number | string | undefined): () => number {
    if (seed === undefined) return Math.random;
    const base = typeof seed === 'number' ? seed | 0 : hashString(seed);
    return mulberry32(mixSeed(base, hashString(use)));
}
