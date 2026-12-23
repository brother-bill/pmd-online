import { DOJO_ID } from './dojo/dojo.config';
import { DUNGEON_REGISTRY, getDungeonById, tilesetForFloor } from './dungeon-registry';
import { catalogTrack } from './music-catalog';
import {
    AMBIENCE_BGM,
    CANYON_BGM,
    CAVESTOP_BGM,
    CLIFF_BGM,
    DUNGEON_BGM,
    DUNGEON_SECTION_BGM,
    FIELD_BGM,
    FOREST_BGM,
    GARDEN_BGM,
    HUB_BGM,
    NORTH_BGM,
    PLOT_BGM,
    SNOW_BGM,
    SOUTH_BGM,
    SPRING_BGM,
    THEME_BGM,
    bgmForDungeon,
    bgmForFloor,
} from './music-registry';

/**
 * Every dungeon's own regular-floor track (owner 2026-11-29: "you're telling
 * me all of our dungeons 100+ use the same 22 songs? surely we have more
 * variance?"). docs/design/music-catalog.md, "Dungeon tracks".
 */

/** How many dungeons one track may be the regular-floor track of. */
const MAX_DUNGEONS_PER_TRACK = 2;

/**
 * The fewest distinct regular-floor tracks across the registry. The owner's
 * ask was 80 or more; 103 on 2026-11-29 (Spacial Cliffs plays under its own
 * cliffs and the rift they lead to). A lower count is a regression.
 */
const MIN_DISTINCT_TRACKS = 100;

/** Rows that are not registry dungeons: the dojo's bouts, a town theme by design. */
const NON_REGISTRY_ROWS: readonly string[] = [DOJO_ID];

/** Town and camp beds: a dungeon playing one would sound like home. */
const PLACE_BEDS: ReadonlySet<string> = new Set([
    HUB_BGM,
    NORTH_BGM,
    SOUTH_BGM,
    PLOT_BGM,
    FOREST_BGM,
    CANYON_BGM,
    CLIFF_BGM,
    SNOW_BGM,
    GARDEN_BGM,
    SPRING_BGM,
    CAVESTOP_BGM,
    FIELD_BGM,
    ...Object.values(AMBIENCE_BGM),
]);

function dungeonsByTrack(): Map<string, string[]> {
    const byTrack = new Map<string, string[]>();
    for (const def of DUNGEON_REGISTRY) {
        const track = bgmForDungeon(def);
        byTrack.set(track, [...(byTrack.get(track) ?? []), def.id]);
    }
    return byTrack;
}

describe('dungeon regular-floor tracks (DUNGEON_BGM)', () => {
    it('every registry dungeon has its own row, so none falls back to its theme tag', () => {
        const missing = DUNGEON_REGISTRY.filter(def => DUNGEON_BGM[def.id] === undefined).map(def => def.id);
        expect(missing).toEqual([]);
        for (const def of DUNGEON_REGISTRY) expect(bgmForDungeon(def), def.id).toBe(DUNGEON_BGM[def.id].track);
    });

    it('every row names a registry dungeon (or the dojo) and says why in words', () => {
        const ids = new Set(DUNGEON_REGISTRY.map(def => def.id));
        const unknown = Object.keys(DUNGEON_BGM).filter(id => !ids.has(id) && !NON_REGISTRY_ROWS.includes(id));
        expect(unknown).toEqual([]);
        for (const [id, row] of Object.entries(DUNGEON_BGM)) expect(row.why.trim().length, id).toBeGreaterThan(15);
    });

    it("every dungeon's track is an explore track of the catalog, never retired and never a town or camp bed", () => {
        for (const def of DUNGEON_REGISTRY) {
            const track = bgmForDungeon(def);
            const row = catalogTrack(track);
            expect(row, `${def.id}: ${track}`).toBeDefined();
            expect(row?.retired, `${def.id}: ${track}`).toBe(false);
            expect(row?.uses, `${def.id}: ${track} is not an explore track`).toContain('explore');
            expect(PLACE_BEDS.has(track), `${def.id}: ${track} is a place's own bed`).toBe(false);
        }
        for (const id of NON_REGISTRY_ROWS) expect(catalogTrack(DUNGEON_BGM[id].track), id).toBeDefined();
    });

    it(`no track is the regular-floor track of more than ${MAX_DUNGEONS_PER_TRACK} dungeons`, () => {
        const over = [...dungeonsByTrack()].filter(([, ids]) => ids.length > MAX_DUNGEONS_PER_TRACK);
        expect(over).toEqual([]);
    });

    it('two dungeons next to each other in story order never share a track', () => {
        const shared: string[] = [];
        for (let i = 1; i < DUNGEON_REGISTRY.length; i++) {
            const [a, b] = [DUNGEON_REGISTRY[i - 1], DUNGEON_REGISTRY[i]];
            if (bgmForDungeon(a) === bgmForDungeon(b)) shared.push(`${a.id} + ${b.id}: ${bgmForDungeon(a)}`);
        }
        expect(shared).toEqual([]);
    });

    it(`the registry plays at least ${MIN_DISTINCT_TRACKS} distinct tracks on its regular floors`, () => {
        expect(dungeonsByTrack().size).toBeGreaterThanOrEqual(MIN_DISTINCT_TRACKS);
    });

    it("Golden Chamber plays Mt. Blaze Peak, not Rescue Team's Mt. Blaze cutscene theme (owner 2026-12-20, #7045)", () => {
        expect(bgmForDungeon(getDungeonById('golden-chamber')!)).toBe('rescue_team_dx/1-42-mt-blaze-peak');
    });

    it('the theme-tag fallback is still a catalog track for every tag', () => {
        for (const [tag, track] of Object.entries(THEME_BGM)) expect(catalogTrack(track), tag).toBeDefined();
    });
});

describe("deeper sections' own tracks (DUNGEON_SECTION_BGM, #7034)", () => {
    const sectionOwners = new Map(
        DUNGEON_REGISTRY.flatMap(def => (def.tilesetSections ?? []).map(section => [section.tileset, def] as const)),
    );

    it("every row is a section some registry dungeon wears, and says why in words", () => {
        for (const [tileset, row] of Object.entries(DUNGEON_SECTION_BGM)) {
            expect(sectionOwners.has(tileset), tileset).toBe(true);
            expect(row.why.trim().length, tileset).toBeGreaterThan(15);
        }
    });

    it("every row is an explore track of the catalog, never retired, never a place's bed, never its dungeon's own track", () => {
        for (const [tileset, { track }] of Object.entries(DUNGEON_SECTION_BGM)) {
            const row = catalogTrack(track);
            expect(row, `${tileset}: ${track}`).toBeDefined();
            expect(row?.retired, `${tileset}: ${track}`).toBe(false);
            expect(row?.uses, `${tileset}: ${track} is not an explore track`).toContain('explore');
            expect(PLACE_BEDS.has(track), `${tileset}: ${track}`).toBe(false);
            expect(track, tileset).not.toBe(bgmForDungeon(sectionOwners.get(tileset)!));
        }
    });

    it("Quicksand Cave plays its own theme above the Pit and the Pit's from its first floor", () => {
        const cave = getDungeonById('quicksand-cave')!;
        const pitFrom = cave.tilesetSections![0].fromFloor;
        const at = (floor: number) => bgmForFloor(cave, tilesetForFloor(cave, floor));
        expect(at(1)).toBe('explorers_of_sky/1-41-quicksand-cave');
        expect(at(pitFrom - 1)).toBe('explorers_of_sky/1-41-quicksand-cave');
        expect(at(pitFrom)).toBe('explorers_of_sky/1-42-quicksand-pit');
        expect(at(cave.floors)).toBe('explorers_of_sky/1-42-quicksand-pit');
    });

    it("a section with no row keeps its dungeon's track", () => {
        const wish = getDungeonById('wish-cave')!;
        expect(DUNGEON_SECTION_BGM['WishCave2']).toBeUndefined();
        expect(bgmForFloor(wish, 'WishCave2')).toBe(bgmForDungeon(wish));
    });

    it("another dungeon's section tileset never brings its track", () => {
        const woods = getDungeonById('tiny-woods')!;
        expect(bgmForFloor(woods, 'QuicksandPit')).toBe(bgmForDungeon(woods));
    });
});
