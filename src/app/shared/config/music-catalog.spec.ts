import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import AUDIO from '../../../../public/asset-attribution/audio.json';
import { gameplayRng, seedGameplayRng } from '../lib/util/rng';
import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import {
    AMBIENCE_KINDS,
    MUSIC_CATALOG,
    MUSIC_USES,
    ambienceTracks,
    catalogTrack,
    favoriteTracks,
    isRetiredTrack,
    pickTrack,
    tracksFor,
} from './music-catalog';
import type { MusicUse } from './music-catalog';
import { MUSIC_CATALOG_ROWS } from './music-catalog.generated';
import { catalogRows } from './music-catalog-rows';
import * as REGISTRY from './music-registry';
import { bgmForDungeon, musicTrackPath } from './music-registry';
import VIBES from './music-vibes.data.json';

/**
 * The music catalog (docs/design/music-catalog.md): the owner's listening
 * pass made into scene uses, the picker over them, and the variety rules
 * that keep the soundtrack from collapsing onto a few tracks.
 */

interface VibeRow {
    readonly n: number;
    readonly id: string;
    readonly title: string;
    readonly described: boolean;
    readonly favorite?: boolean;
    readonly tags?: readonly string[];
    readonly vibe?: string;
    readonly uses?: readonly string[];
    readonly usesNote?: string;
    readonly inGame: boolean;
    readonly retired?: boolean;
    readonly ambience?: string;
}

const ROWS = (VIBES as { tracks: readonly VibeRow[] }).tracks;

/** How many scenes one track may be the fixed choice of (owner 2026-11-28: "a good variance in song usage"). */
const MAX_FIXED_SCENES = 3;

/**
 * Today's tracks over `MAX_FIXED_SCENES`, with the count they stood at on
 * 2026-11-28 and why. This list ONLY SHRINKS: a track may not climb past its
 * count, a new track may not join, and a track back at or under the limit
 * must leave the list. Each one is a theme tag's dungeon track (every
 * dungeon of that tag with no override plays it) or the guardian cutscene
 * score; the story-score pass (#5120) is where they get split.
 */
const FIXED_CHOICE_ALLOWLIST: Readonly<Record<string, { readonly scenes: number; readonly why: string }>> = {
    'explorers_of_sky/1-29-apple-woods': { scenes: 11, why: 'THEME_BGM.forest: every forest dungeon without an override' },
    'explorers_of_sky/1-31-cave-and-side-path': { scenes: 10, why: 'THEME_BGM.cave, also the fallback for an untagged dungeon' },
    'explorers_of_sky/1-111-fortune-ravine': { scenes: 9, why: 'THEME_BGM.ruin' },
    'explorers_of_sky/1-129-spacial-cliffs': { scenes: 8, why: 'THEME_BGM.sky' },
    'explorers_of_sky/1-109-murky-forest': { scenes: 8, why: 'THEME_BGM.spooky' },
    'explorers_of_sky/1-24-waterfall-cave': { scenes: 7, why: 'THEME_BGM.water' },
    'explorers_of_sky/1-37-far-amp-plains': { scenes: 6, why: 'THEME_BGM.electric' },
    'explorers_of_sky/1-34-steam-cave': { scenes: 5, why: 'THEME_BGM.fire' },
    'explorers_of_sky/1-132-icicle-forest': { scenes: 5, why: 'THEME_BGM.ice' },
    'explorers_of_sky/1-107-deep-star-cave': { scenes: 5, why: 'THEME_BGM.space' },
    'explorers_of_sky/1-40-northern-desert': { scenes: 5, why: 'THEME_BGM.desert' },
    'explorers_of_sky/1-121-boulder-quarry': { scenes: 4, why: 'THEME_BGM.rock' },
    'explorers_of_sky/1-36-amp-plains': { scenes: 4, why: 'THEME_BGM.meadow' },
    'explorers_of_sky/1-6-in-the-depths-of-the-pit': {
        scenes: 7,
        why: 'BOSS_CUTSCENE_BGM.depths: every guardian encounter opens on it',
    },
    'explorers_of_sky/1-68-dialga-s-fight-to-the-finish': {
        scenes: 6,
        why: 'BOSS_CUTSCENE_BGM.fight: every guardian encounter fights to it',
    },
    'explorers_of_sky/1-15-heartwarming': {
        scenes: 5,
        why: 'BOSS_CUTSCENE_BGM.heartwarming (every reconciled guardian) and STORY_BGM.heartwarming (A1-9)',
    },
};

/**
 * Tracks the game plays that the owner did not describe and that have no
 * described twin to borrow uses from. They keep playing where they play
 * (the café's radio); the picker never offers them until the owner tags
 * them. Only shrinks.
 */
const UNDESCRIBED_IN_GAME_WITHOUT_USES: readonly string[] = [
    'blue_rescue_team/1-9-happiness',
    'blue_rescue_team/2-2-training-unused-2',
];

/** `music-registry.ts` exports whose values are per-dungeon tables, counted once per dungeon that plays them. */
const PER_DUNGEON_TABLES = new Set(['THEME_BGM', 'DUNGEON_BGM_OVERRIDES']);

/** Story-score tables one slot of which many scenes share, counted once per scene file that names the slot. */
const SHARED_SCORE_TABLES: Readonly<Record<string, string>> = {
    BOSS_CUTSCENE_BGM: 'src/app/features/dungeon/scenes',
};

/**
 * Tables whose slots are named row by row in one score file, counted once
 * per row that names the slot: the story score (R20), where one row is one
 * story point (`story-score.config.ts`, read as text: a shared spec may not
 * import a feature).
 */
const SCORE_ROW_TABLES: Readonly<Record<string, string>> = {
    STORY_SCORE_BGM: 'src/app/features/story/config/story-score.config.ts',
};

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
    });
}

/**
 * Every scene whose music is a FIXED choice, keyed by track: each scene
 * constant and story-score slot in `music-registry.ts` is one scene, a
 * dungeon table is one scene per dungeon that plays its track, and a
 * guardian slot is one scene per encounter file that names it. The radio's
 * lists (arrays) are a jukebox, not a scene, and are left out.
 */
function fixedChoices(): Map<string, string[]> {
    const scenes = new Map<string, string[]>();
    const add = (track: string, scene: string) => scenes.set(track, [...(scenes.get(track) ?? []), scene]);
    for (const [name, value] of Object.entries(REGISTRY)) {
        if (PER_DUNGEON_TABLES.has(name) || typeof value === 'function' || typeof value === 'number') continue;
        if (typeof value === 'string') {
            add(value, name);
        } else if (Array.isArray(value)) {
            expect(name, 'an array export is a jukebox list; a scene table is an object').toMatch(/^RESTAURANT_/);
        } else if (name in SCORE_ROW_TABLES) {
            const text = readFileSync(join(process.cwd(), SCORE_ROW_TABLES[name]), 'utf-8');
            for (const [key, track] of Object.entries(value as Record<string, string>)) {
                const rows = text.match(new RegExp(`\\b${name}\\.${key}\\b`, 'g'))?.length ?? 0;
                expect(rows, `${name}.${key} is in no story-score row: drop it`).toBeGreaterThan(0);
                for (let row = 1; row <= rows; row++) add(track, `${name}.${key} row ${row}`);
            }
        } else {
            const dir = SHARED_SCORE_TABLES[name];
            const files = dir ? sourceFiles(join(process.cwd(), dir)).map(path => [path, readFileSync(path, 'utf-8')]) : [];
            for (const [key, track] of Object.entries(value as Record<string, string>)) {
                const slot = `${name}.${key}`;
                const users = files.filter(([, text]) => new RegExp(`\\b${name}\\.${key}\\b`).test(text));
                if (users.length === 0) add(track, slot);
                for (const [path] of users) add(track, `${slot} @ ${relative(process.cwd(), path)}`);
            }
        }
    }
    for (const def of DUNGEON_REGISTRY) add(bgmForDungeon(def), `dungeon:${def.id}`);
    return scenes;
}

describe('the music catalog over the owner\'s listening pass', () => {
    it('the generated table is the listening pass, row for row (run `pnpm run generate:music-catalog`)', () => {
        expect(MUSIC_CATALOG_ROWS).toEqual(catalogRows(VIBES));
    });

    it('one row per shipped library track, and every one a file the CDN carries', () => {
        const shipped = new Set(AUDIO.assets.filter(a => a.kind === 'music').map(a => a.path));
        expect(MUSIC_CATALOG.length).toBe(shipped.size);
        for (const track of MUSIC_CATALOG) expect(shipped.has(musicTrackPath(track.id)), track.id).toBe(true);
    });

    it('every track the owner described has at least one use', () => {
        const without = ROWS.filter(row => row.described && (row.uses ?? []).length === 0).map(row => `${row.n} ${row.title}`);
        expect(without).toEqual([]);
    });

    it('every use has at least three tracks to pick from', () => {
        for (const use of MUSIC_USES) expect(tracksFor(use).length, use).toBeGreaterThanOrEqual(3);
    });

    it('a hand change to a derived use says so, and the owner\'s words are left alone', () => {
        for (const row of ROWS) {
            if (row.usesNote !== undefined) expect(row.usesNote, `${row.n}`).toMatch(/^(review|by hand|twin): \S/);
            if (row.described) {
                expect(Array.isArray(row.tags), `${row.n} tags`).toBe(true);
                expect(typeof row.vibe, `${row.n} vibe`).toBe('string');
            }
        }
    });

    it('a track neither described nor used is retired, and only those', () => {
        const retired = ROWS.filter(row => row.retired === true).map(row => row.id);
        const unused = ROWS.filter(row => !row.described && !row.inGame).map(row => row.id);
        expect(retired).toEqual(unused);
        expect(retired.length).toBe(18);
        for (const id of retired) {
            expect(isRetiredTrack(id), id).toBe(true);
            expect(catalogTrack(id)?.uses, id).toEqual([]);
        }
    });

    it('an undescribed track the game plays borrows its described twin\'s uses, or is on the owner\'s list', () => {
        const base = (title: string) => title.replace(/\s+\d+$/, '').replace(/!$/, '').toLowerCase();
        const described = ROWS.filter(row => row.described);
        const listed: string[] = [];
        for (const row of ROWS.filter(r => !r.described && r.inGame)) {
            const twins = described.filter(other => base(other.title) === base(row.title));
            if (twins.length === 0) {
                listed.push(row.id);
                expect(row.uses ?? [], row.id).toEqual([]);
                continue;
            }
            expect(row.usesNote, row.id).toMatch(/^twin: /);
            const twinUses = new Set(twins.flatMap(twin => twin.uses ?? []));
            expect(new Set(row.uses), row.id).toEqual(twinUses);
        }
        expect(listed).toEqual([...UNDESCRIBED_IN_GAME_WITHOUT_USES]);
    });

    it('the favorites are the owner\'s 21 "+1" tracks', () => {
        const plusOne = ROWS.filter(row => /\+1/.test(row.vibe ?? '')).map(row => row.id);
        expect(favoriteTracks().map(track => track.id).sort()).toEqual([...plusOne].sort());
        expect(favoriteTracks().length).toBe(21);
    });
});

/**
 * The tracks the owner's music notes name as ambience (2026-11-28, for
 * #5114: "ambient sound can use our new music data"), with the kind each
 * note describes. Every one is in the owner's own words in `vibe`.
 */
const OWNER_AMBIENCE: Readonly<Record<string, (typeof AMBIENCE_KINDS)[number]>> = {
    'rescue_team_dx/1-39-the-mountain-of-fire-1': 'fire',
    'rescue_team_dx/1-40-the-mountain-of-fire-2': 'fire',
    'rescue_team_dx/1-55-rayquaza-s-domain': 'wind',
    'rescue_team_dx/1-66-friend-area-rainbow-peak': 'wind',
    'rescue_team_dx/1-68-friend-area-cryptic-cave': 'wind',
    'rescue_team_dx/1-69-friend-area-southern-island': 'sea',
    'rescue_team_dx/1-70-friend-area-final-island': 'wind',
    'rescue_team_dx/1-73-friend-area-legendary-island': 'sea',
    'rescue_team_dx/1-74-friend-area-deep-sea-current': 'underwater',
    'rescue_team_dx/1-75-friend-area-healing-forest': 'river',
    'rescue_team_dx/1-76-friend-area-seafloor-cave': 'underwater',
    'rescue_team_dx/1-77-friend-area-volcanic-pit': 'fire',
    'rescue_team_dx/1-78-friend-area-stratos-lookout': 'wind',
    'explorers_of_sky/1-66-temporal-pinnacle': 'plain',
    'explorers_of_sky/1-71-have-to-get-home': 'plain',
};

describe('ambience tracks (owner 2026-11-28)', () => {
    it('the owner\'s ambience notes are the ambience use, each with its kind', () => {
        const named = Object.fromEntries(ambienceTracks().map(track => [track.id, track.ambience]));
        expect(named).toEqual(OWNER_AMBIENCE);
        for (const row of ROWS.filter(r => r.ambience !== undefined)) {
            expect(row.vibe ?? '', row.id).toMatch(/ambien/i);
        }
    });

    it('a track carries a kind exactly when it has the ambience use', () => {
        for (const track of MUSIC_CATALOG) {
            expect(track.ambience !== null, track.id).toBe(track.uses.includes('ambience'));
        }
    });

    it('ambienceTracks(kind) is that kind only, and every kind has a track', () => {
        for (const kind of AMBIENCE_KINDS) {
            const tracks = ambienceTracks(kind);
            expect(tracks.length, kind).toBeGreaterThan(0);
            for (const track of tracks) expect(track.ambience, track.id).toBe(kind);
        }
        expect(AMBIENCE_KINDS.flatMap(kind => ambienceTracks(kind)).length).toBe(ambienceTracks().length);
    });

    it('the row rule refuses an ambience use without its kind, or a kind it does not know', () => {
        const row = { id: 'rescue_team_dx/1-69-friend-area-southern-island', described: true, uses: ['sea'] };
        expect(() => catalogRows({ tracks: [{ ...row, uses: ['sea', 'ambience'] }] })).toThrow(/go together/);
        expect(() => catalogRows({ tracks: [{ ...row, ambience: 'sea' }] })).toThrow(/go together/);
        expect(() => catalogRows({ tracks: [{ ...row, uses: ['ambience'], ambience: 'rain' }] })).toThrow(/unknown ambience kind/);
        expect(catalogRows({ tracks: [{ ...row, uses: ['ambience'], ambience: 'sea' }] })).toEqual([[row.id, 'ambience', 0, 'sea']]);
    });
});

describe('enforced variety (owner 2026-11-28)', () => {
    const scenes = fixedChoices();

    it(`no track is the fixed choice of more than ${MAX_FIXED_SCENES} scenes, but the allowlist, which only shrinks`, () => {
        for (const [track, where] of scenes) {
            const allowed = FIXED_CHOICE_ALLOWLIST[track];
            const limit = allowed ? allowed.scenes : MAX_FIXED_SCENES;
            expect(where.length, `${track}: ${where.join(', ')}`).toBeLessThanOrEqual(limit);
        }
        for (const [track, allowed] of Object.entries(FIXED_CHOICE_ALLOWLIST)) {
            const count = scenes.get(track)?.length ?? 0;
            expect(count, `${track} is back under the limit: take it off the allowlist`).toBeGreaterThan(MAX_FIXED_SCENES);
            expect(count, `${track} plays in fewer scenes now: lower its allowlist count to match`).toBe(allowed.scenes);
            expect(allowed.why, track).not.toBe('');
        }
    });

    it('every favorite has a scene (the story score placed the last seventeen, R20)', () => {
        const unplaced = favoriteTracks()
            .map(track => track.id)
            .filter(id => !scenes.has(id));
        expect(unplaced).toEqual([]);
    });

    it('every library track a scene plays is in the catalog, and none is retired', () => {
        for (const track of scenes.keys()) {
            // A screen theme outside the `sound/` library (the quiz's) is not a catalog track.
            if (track.startsWith('feature/')) continue;
            expect(catalogTrack(track), track).toBeDefined();
            expect(isRetiredTrack(track), track).toBe(false);
        }
    });

    it('no scene hard-codes a library id: they live in the registry (and the radio\'s title table)', () => {
        const allowed = new Set([
            'src/app/shared/config/music-registry.ts',
            'src/app/shared/config/music-catalog.generated.ts',
            'src/app/features/restaurant/scenes/radio/radio-track.ts',
        ]);
        // A quoted string, not a doc comment's backticked example.
        const literal = /['"](rescue_team_dx|explorers_of_sky|blue_rescue_team)\/[a-z0-9-]+['"]/;
        const offenders = sourceFiles(join(process.cwd(), 'src/app'))
            .map(path => relative(process.cwd(), path))
            .filter(path => !allowed.has(path) && literal.test(readFileSync(join(process.cwd(), path), 'utf-8')));
        expect(offenders).toEqual([]);
    });
});

describe('the owner\'s original tracks (2026-11-29)', () => {
    const ORIGINALS = { 'original/night-town': 'Night Town', 'original/sacred-shrine': 'Sacred Shrine' } as const;

    it('are catalog rows marked original, with the uses the owner asked for', () => {
        for (const [id, title] of Object.entries(ORIGINALS)) {
            const row = ROWS.find(r => r.id === id) as (VibeRow & { source?: string }) | undefined;
            expect(row?.title, id).toBe(title);
            expect(row?.source, id).toBe('original');
            expect(row?.described, id).toBe(true);
            expect(row?.vibe, id).not.toBe('');
            expect(catalogTrack(id)?.retired, id).toBe(false);
        }
        // Only these two are original: every other row is a game rip or the Stadium's rave.
        expect(ROWS.filter(r => (r as { source?: string }).source === 'original').map(r => r.id)).toEqual(Object.keys(ORIGINALS));
        expect(catalogTrack('original/night-town')?.uses).toEqual(['night', 'town', 'rest']);
        expect(catalogTrack('original/sacred-shrine')?.uses).toEqual(['sacred', 'legendary']);
        expect(REGISTRY.NIGHT_TOWN_BGM).toBe('original/night-town');
        expect(REGISTRY.STORY_SCORE_BGM.sacredShrine).toBe('original/sacred-shrine');
        expect(REGISTRY.BOSS_CUTSCENE_BGM.pass).toBe('original/sacred-shrine');
    });

    it('stream from sound/original/ and cross their loop seam (neither file loops on its own)', () => {
        expect(musicTrackPath('original/night-town')).toBe('sound/original/night-town.mp3');
        expect(musicTrackPath('original/sacred-shrine')).toBe('sound/original/sacred-shrine.mp3');
        expect(REGISTRY.loopSeam('original/night-town')).toEqual(BALANCE.musicLoop.nightTown);
        expect(REGISTRY.loopSeam('original/sacred-shrine')).toEqual(BALANCE.musicLoop.sacredShrine);
        // A library track loops natively, as it always has.
        expect(REGISTRY.loopSeam(REGISTRY.HUB_BGM)).toBeNull();
        for (const id of Object.keys(ORIGINALS)) {
            const seam = REGISTRY.loopSeam(id)!;
            // The seam fits in a 75 s file, and a fade-in never outlasts the lead.
            expect(seam.leadMs, id).toBeGreaterThan(0);
            expect(seam.leadMs, id).toBeLessThan(10_000);
            expect(seam.fadeInMs, id).toBeLessThanOrEqual(seam.leadMs);
        }
    });

    it('are on the café radio\'s shelf', () => {
        for (const id of Object.keys(ORIGINALS)) expect(REGISTRY.RESTAURANT_RADIO_TRACKS, id).toContain(id);
    });
});

describe('pickTrack', () => {
    const SEEDS = Array.from({ length: 400 }, (_, i) => i * 7919 + 1);

    it('only ever offers a track of that use, never a retired one', () => {
        for (const use of MUSIC_USES) {
            const pool = new Set(tracksFor(use).map(track => track.id));
            for (const track of tracksFor(use)) expect(track.retired, track.id).toBe(false);
            for (const seed of SEEDS.slice(0, 40)) expect(pool.has(pickTrack(use, { seed })), use).toBe(true);
        }
    });

    it('never returns the track that just played', () => {
        for (const use of MUSIC_USES) {
            const pool = tracksFor(use).map(track => track.id);
            for (const last of pool) {
                for (const seed of SEEDS.slice(0, 20)) expect(pickTrack(use, { avoid: [last], seed }), use).not.toBe(last);
            }
            // Even when every track of the use was heard lately.
            for (const seed of SEEDS.slice(0, 20)) {
                expect(pickTrack(use, { avoid: pool, seed })).not.toBe(pool[pool.length - 1]);
            }
        }
    });

    it(`skips the last ${BALANCE.musicPick.recentWindow} played while the use has another`, () => {
        const pool = tracksFor('explore').map(track => track.id);
        const recent = pool.slice(0, BALANCE.musicPick.recentWindow);
        for (const seed of SEEDS) expect(recent).not.toContain(pickTrack('explore', { avoid: recent, seed }));
        // A use of exactly three: the window would empty it, so only the newest is skipped.
        const festival = tracksFor('festival').map(track => track.id);
        expect(festival.length).toBe(3);
        const heard = new Set(SEEDS.map(seed => pickTrack('festival', { avoid: festival, seed })));
        expect([...heard].sort()).toEqual(festival.slice(0, 2).sort());
        // Four night tracks since the owner's Night Town (2026-11-29): the window
        // skips the last three heard, so the one heard before them is next.
        const night = tracksFor('night').map(track => track.id);
        expect(night).toHaveLength(4);
        expect(night).toContain(REGISTRY.NIGHT_TOWN_BGM);
        for (const seed of SEEDS.slice(0, 40)) expect(pickTrack('night', { avoid: night, seed })).toBe(night[0]);
    });

    it('the same seed gives the same track, so a party hears one song', () => {
        for (const use of MUSIC_USES) {
            for (const seed of SEEDS.slice(0, 10)) {
                expect(pickTrack(use, { seed, avoid: ['x'] })).toBe(pickTrack(use, { seed, avoid: ['x'] }));
            }
            expect(pickTrack(use, { seed: 'run-42' })).toBe(pickTrack(use, { seed: 'run-42' }));
        }
        // …and seeds spread over the use rather than sticking to one track.
        expect(new Set(SEEDS.map(seed => pickTrack('explore', { seed }))).size).toBeGreaterThan(20);
    });

    it(`a favorite is about ${BALANCE.musicPick.favoriteWeight}x as likely as another track of its use`, () => {
        const use: MusicUse = 'explore';
        const pool = tracksFor(use);
        expect(pool.some(track => track.favorite)).toBe(true);
        const counts = new Map<string, number>();
        const draws = 60_000;
        for (let seed = 1; seed <= draws; seed++) {
            const id = pickTrack(use, { seed });
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        const mean = (favorite: boolean) => {
            const ids = pool.filter(track => track.favorite === favorite).map(track => track.id);
            return ids.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0) / ids.length;
        };
        const ratio = mean(true) / mean(false);
        const expected = BALANCE.musicPick.favoriteWeight / BALANCE.musicPick.otherWeight;
        expect(ratio).toBeGreaterThan(expected * 0.85);
        expect(ratio).toBeLessThan(expected * 1.15);
    });

    it('never touches the gameplay stream, seeded or not', () => {
        seedGameplayRng(99);
        const expected = [gameplayRng(), gameplayRng()];
        seedGameplayRng(99);
        pickTrack('danger', { seed: 3 });
        const first = gameplayRng();
        pickTrack('danger');
        expect([first, gameplayRng()]).toEqual(expected);
    });
});
