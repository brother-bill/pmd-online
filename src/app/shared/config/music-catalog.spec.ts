import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../testing/app-sources';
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
import { MUSIC_LOOP_ROWS, MUSIC_SEAM_ROWS } from './music-loops.generated';
import { catalogRows } from './music-catalog-rows';
import * as REGISTRY from './music-registry';
import { BOSS_OUTRO_BGM, DUNGEON_BGM, DUNGEON_SECTION_BGM, bgmForDungeon, musicTrackPath } from './music-registry';
import type { BossSceneBgm } from './music-registry';
import VIBES from './music-vibes.data.json';
import { CAMPS } from './terrain-registry';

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
 * Today's tracks over `MAX_FIXED_SCENES`, with the count they stood at and
 * why. This list ONLY SHRINKS: a track may not climb past its count, a new
 * track may not join, and a track back at or under the limit must leave the
 * list. Empty since 2026-11-29: the thirteen theme-tag dungeon tracks left
 * when every dungeon got its own row in `DUNGEON_BGM`, and the guardian
 * cutscene score (depths, fight, heartwarming) when the Act 1 guardians got
 * their own arrival and fight tracks and every boss its own after-battle
 * track (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`, `BOSS_OUTRO_BGM`). The shared
 * slots still open and fight every later Keeper scene without a row; they
 * count once per scene file that plays them, as any `BOSS_CUTSCENE_BGM`
 * slot does.
 */
const FIXED_CHOICE_ALLOWLIST: Readonly<Record<string, { readonly scenes: number; readonly why: string }>> = {};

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

/**
 * `music-registry.ts` exports whose values are per-dungeon tables, counted
 * once per dungeon that plays them (a deeper section's row once per section
 * a dungeon wears).
 */
const PER_DUNGEON_TABLES = new Set(['THEME_BGM', 'DUNGEON_BGM', 'DUNGEON_SECTION_BGM']);

/**
 * `music-registry.ts` exports whose rows are one scene each (`BossSceneBgm`),
 * counted once per row: a boss's arrival, fight or after-battle scene, and a
 * story scene said on a dungeon floor (`STORY_FLOOR_BGM`).
 */
const PER_BOSS_TABLES = new Set(['BOSS_INTRO_BGM', 'BOSS_FIGHT_BGM', 'BOSS_OUTRO_BGM', 'STORY_FLOOR_BGM']);

/**
 * Bosses whose after-battle scenes share a track on purpose, each pair with
 * why. Empty: every boss has its own (owner playtest 2026-11-29). A track
 * named here must be shared by exactly the bosses listed.
 */
const BOSS_OUTRO_SHARED: Readonly<Record<string, { readonly bosses: readonly string[]; readonly why: string }>> = {};

/**
 * A boss whose after-battle track is its own dungeon's floor track, with
 * why: allowed only for a namesake theme that fits the scene. None today.
 */
const OUTRO_IS_FLOOR_TRACK: Readonly<Record<string, string>> = {};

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

function sourceFiles(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts'] });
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
        if (PER_BOSS_TABLES.has(name)) {
            for (const [id, row] of Object.entries(value as Record<string, BossSceneBgm>)) add(row.track, `${name}:${id}`);
        } else if (typeof value === 'string') {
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
            const files = dir ? sourceFiles(join(process.cwd(), dir)).map(path => [path, appSourceText(path)]) : [];
            for (const [key, track] of Object.entries(value as Record<string, string>)) {
                const slot = `${name}.${key}`;
                const users = files.filter(([, text]) => new RegExp(`\\b${name}\\.${key}\\b`).test(text));
                if (users.length === 0) add(track, slot);
                for (const [path] of users) add(track, `${slot} @ ${relative(process.cwd(), path)}`);
            }
        }
    }
    for (const def of DUNGEON_REGISTRY) {
        add(bgmForDungeon(def), `dungeon:${def.id}`);
        for (const section of def.tilesetSections ?? []) {
            const row = DUNGEON_SECTION_BGM[section.tileset];
            if (row) add(row.track, `dungeon:${def.id}:${section.tileset}`);
        }
    }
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
    'custom/beach-at-dusk-long': 'sea',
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
            'src/app/shared/config/music-loops.generated.ts',
            'src/app/features/restaurant/scenes/radio/radio-track.ts',
        ]);
        // A quoted string, not a doc comment's backticked example.
        const literal = /['"](rescue_team_dx|explorers_of_sky|blue_rescue_team)\/[a-z0-9-]+['"]/;
        const offenders = sourceFiles(join(process.cwd(), 'src/app'))
            .map(path => relative(process.cwd(), path))
            .filter(path => !allowed.has(path) && literal.test(appSourceText(join(process.cwd(), path))));
        expect(offenders).toEqual([]);
    });
});

describe('boss outros (owner playtest 2026-11-29: "all the music is the same for the outro for the bosses")', () => {
    const byTrack = new Map<string, string[]>();
    for (const [id, row] of Object.entries(BOSS_OUTRO_BGM)) byTrack.set(row.track, [...(byTrack.get(row.track) ?? []), id]);

    it('no two bosses share an after-battle track, but the allow-list, each with its reason', () => {
        for (const [track, bosses] of byTrack) {
            if (bosses.length < 2) continue;
            const allowed = BOSS_OUTRO_SHARED[track];
            expect(allowed, `${track} is the outro of ${bosses.join(', ')}: give each its own, or allow-list it with why`).toBeDefined();
            expect([...bosses].sort(), track).toEqual([...allowed.bosses].sort());
            expect(allowed.why, track).not.toBe('');
        }
        for (const track of Object.keys(BOSS_OUTRO_SHARED)) {
            expect(byTrack.get(track)?.length ?? 0, `${track} is no longer shared: take it off the allow-list`).toBeGreaterThan(1);
        }
    });

    it('no boss makes up to the reconciliation theme every outro used to share (Bidoof keeps it, through the template)', () => {
        expect(byTrack.has(REGISTRY.BOSS_CUTSCENE_BGM.heartwarming)).toBe(false);
        expect(Object.hasOwn(BOSS_OUTRO_BGM, 'tiny-woods')).toBe(false);
    });

    it('an outro is never its own dungeon\'s floor track, but an allow-listed namesake theme', () => {
        for (const [id, row] of Object.entries(BOSS_OUTRO_BGM)) {
            if (DUNGEON_BGM[id]?.track !== row.track) continue;
            expect(OUTRO_IS_FLOOR_TRACK[id], `${id}'s outro is its floor track`).toBeTruthy();
        }
    });

    it('every boss scene row is a catalog track, never retired, and says who and why', () => {
        for (const name of PER_BOSS_TABLES) {
            for (const [id, row] of Object.entries((REGISTRY as unknown as Record<string, Record<string, BossSceneBgm>>)[name])) {
                expect(catalogTrack(row.track), `${name}:${id}`).toBeDefined();
                expect(isRetiredTrack(row.track), `${name}:${id}`).toBe(false);
                expect(row.boss, `${name}:${id}`).not.toBe('');
                expect(row.why.length, `${name}:${id}`).toBeGreaterThan(20);
            }
        }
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
        // A library track loops inside its file instead (`loopPoint`).
        expect(REGISTRY.loopSeam(REGISTRY.HUB_BGM)).toBeNull();
        for (const id of Object.keys(ORIGINALS)) {
            const seam = REGISTRY.loopSeam(id)!;
            // The seam fits in a 75 s file, and a fade-in never outlasts the lead.
            expect(seam.leadMs, id).toBeGreaterThan(0);
            expect(seam.leadMs, id).toBeLessThan(10_000);
            expect(seam.fadeInMs, id).toBeLessThanOrEqual(seam.leadMs);
        }
    });

    it('are on the café radio: Sacred Shrine on the shelf, Night Town in runs saved before 2026-12-26', () => {
        expect(REGISTRY.RESTAURANT_RADIO_TRACKS).toContain('original/sacred-shrine');
        expect(REGISTRY.RESTAURANT_RADIO_TRACKS).not.toContain('original/night-town');
        expect(REGISTRY.RESTAURANT_RETIRED_RADIO_TRACKS).toContain('original/night-town');
    });
});

describe('the base camp\'s song (owner 2026-12-26)', () => {
    it('streams from its own key on every camp, starts over under its fade, and credits Olde World Melodies', () => {
        expect(musicTrackPath(REGISTRY.CAMP_BGM)).toBe('sound/custom/wayfarers-rest.mp3');
        for (const camp of CAMPS) expect(camp.descriptor.bgm, camp.id).toBe(REGISTRY.CAMP_BGM);
        expect(REGISTRY.loopSeam(REGISTRY.CAMP_BGM)).toEqual({ leadMs: 4500, fadeInMs: 0 });
        expect(REGISTRY.loopPoint(REGISTRY.CAMP_BGM)).toBeNull();
        const credit = AUDIO.assets.find(asset => asset.path === musicTrackPath(REGISTRY.CAMP_BGM));
        expect(credit?.contributors).toEqual([{ role: 'composer', credit: 'Olde World Melodies' }]);
    });
});

describe('the night\'s song (owner 2026-12-26)', () => {
    it('streams from its own key, is on the radio\'s shelf, and credits kamikazeC300', () => {
        expect(REGISTRY.NIGHT_BGM).toBe('custom/realm-of-sovereign-grimoire');
        expect(musicTrackPath(REGISTRY.NIGHT_BGM)).toBe('sound/custom/realm-of-sovereign-grimoire.mp3');
        expect(REGISTRY.RESTAURANT_RADIO_TRACKS).toContain(REGISTRY.NIGHT_BGM);
        const credit = AUDIO.assets.find(asset => asset.path === musicTrackPath(REGISTRY.NIGHT_BGM));
        expect(credit?.contributors).toEqual([{ role: 'composer', credit: 'kamikazeC300' }]);
    });

    it('loops inside its file, one 157.503 s loop apart, within the 192.05 s it holds', () => {
        const { startS, endS } = REGISTRY.loopPoint(REGISTRY.NIGHT_BGM)!;
        expect(endS - startS).toBeCloseTo(157.503, 3);
        // The copy of the opening runs from 187 s to the fade at 190.5 s.
        expect(endS).toBeGreaterThan(187.1);
        expect(endS + BALANCE.musicLoop.points.crossfadeMs / 1000).toBeLessThan(190.5);
    });
});

/**
 * Where a track loops (Discord feedback 2026-12-24). A new or replaced track
 * with neither a point nor a seam falls back to looping its whole file, which
 * is the gap players reported: `pnpm run measure:music-loops`.
 */
describe('music loop points', () => {
    /** Looped whole on purpose: the title film is cut to its length. */
    const WHOLE = ['rescue_team_dx/1-2-title-screen'];

    it('every library track has one way round, and only one', () => {
        for (const { id } of MUSIC_CATALOG) {
            const ways = [REGISTRY.loopPoint(id), REGISTRY.loopSeam(id)].filter(way => way !== null);
            expect(ways, id).toHaveLength(WHOLE.includes(id) ? 0 : 1);
        }
    });

    it('names only tracks the game has', () => {
        for (const id of [...Object.keys(MUSIC_LOOP_ROWS), ...Object.keys(MUSIC_SEAM_ROWS)]) {
            expect(catalogTrack(id) !== undefined || id === REGISTRY.QUIZ_BGM, id).toBe(true);
        }
    });

    it('joins after the file starts, and no loop is a stray repeated phrase', () => {
        for (const [id, [startS, endS]] of Object.entries(MUSIC_LOOP_ROWS)) {
            expect(startS, id).toBeGreaterThan(0);
            // The shortest is Team Charm's unused intro, 6.96 s.
            expect(endS - startS, id).toBeGreaterThan(5);
        }
        for (const [id, [leadMs, fadeInMs]] of Object.entries(MUSIC_SEAM_ROWS)) {
            expect(leadMs, id).toBeGreaterThan(0);
            expect(leadMs, id).toBeLessThan(10_000);
            expect(fadeInMs, id).toBeLessThanOrEqual(leadMs);
        }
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
        // Five night tracks since the night's song (2026-12-26): the window skips
        // the last three heard, so it is one of the two heard before them.
        const night = tracksFor('night').map(track => track.id);
        expect(night).toHaveLength(5);
        expect(night).toContain(REGISTRY.NIGHT_BGM);
        for (const seed of SEEDS.slice(0, 40)) expect(night.slice(0, 2)).toContain(pickTrack('night', { avoid: night, seed }));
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
