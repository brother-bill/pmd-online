/**
 * The music catalog's row format and the one rule that builds it from the
 * owner's listening pass (`music-vibes.data.json`). Shared by the generator
 * (`scripts/generate-music-catalog.ts`) and the drift check in
 * `music-catalog.spec.ts`, so the two can never spell the rule twice.
 *
 * No imports: node runs this file directly under `--experimental-strip-types`.
 */

/**
 * The scene uses a track can serve (docs/design/music-catalog.md says what
 * scene each one means). Order is the catalog's display order, nothing more.
 */
export const MUSIC_USES = [
    'explore',
    'reveal',
    'danger',
    'dread',
    'boss',
    'legendary',
    'town',
    'rest',
    'night',
    'heartfelt',
    'triumph',
    'farewell',
    'sacred',
    'sea',
    'comedy',
    'festival',
] as const;

export type MusicUse = (typeof MUSIC_USES)[number];

/** Row flag: the owner marked the track "nice song +1". */
export const MUSIC_FAVORITE = 1;
/** Row flag: neither described nor used; never offered by the picker or the jukebox. */
export const MUSIC_RETIRED = 2;

/** `[id, uses joined by spaces, flags]`: the compact shape the game ships. */
export type MusicCatalogRow = readonly [id: string, uses: string, flags: number];

const USE_SET: ReadonlySet<string> = new Set(MUSIC_USES);

function fail(message: string): never {
    throw new Error(`music-vibes.data.json: ${message}`);
}

/**
 * The catalog rows for the listening pass `data`, in the file's order.
 * Throws on anything the game could not trust: a missing id, a duplicate,
 * a use outside `MUSIC_USES`, a retired track that is described, in game or
 * given uses.
 */
export function catalogRows(data: unknown): MusicCatalogRow[] {
    const tracks = (data as { tracks?: unknown } | null)?.tracks;
    if (!Array.isArray(tracks)) fail('no `tracks` array');
    const seen = new Set<string>();
    return tracks.map((raw: unknown, i: number): MusicCatalogRow => {
        const row = raw as {
            id?: unknown;
            described?: unknown;
            favorite?: unknown;
            uses?: unknown;
            inGame?: unknown;
            retired?: unknown;
        };
        const id = row.id;
        if (typeof id !== 'string' || !/^[a-z_]+\/[a-z0-9-]+$/.test(id)) fail(`row ${i} has no usable id`);
        if (seen.has(id)) fail(`${id} is listed twice`);
        seen.add(id);
        const uses = row.uses === undefined ? [] : row.uses;
        if (!Array.isArray(uses)) fail(`${id}: uses is not a list`);
        for (const use of uses) {
            if (typeof use !== 'string' || !USE_SET.has(use)) fail(`${id}: unknown use ${String(use)}`);
        }
        if (new Set(uses).size !== uses.length) fail(`${id}: a use is listed twice`);
        const retired = row.retired === true;
        if (retired && (row.described === true || row.inGame === true || uses.length > 0)) {
            fail(`${id}: only a track neither described, used nor given uses may be retired`);
        }
        const flags = (row.favorite === true ? MUSIC_FAVORITE : 0) | (retired ? MUSIC_RETIRED : 0);
        return [id, uses.join(' '), flags];
    });
}
