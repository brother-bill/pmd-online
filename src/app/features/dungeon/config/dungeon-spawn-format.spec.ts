import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

describe('unified dungeon spawn format (doc 16)', () => {
    const all = Object.values(DUNGEON_SPAWN_TABLES).flat();

    it('every entry is well-formed (weight ≥1; level ≥1 when set; floors a valid range)', () => {
        for (const e of all) {
            expect(e.species.length).toBeGreaterThan(0);
            expect(e.weight).toBeGreaterThanOrEqual(1);
            if (e.level !== undefined) expect(e.level).toBeGreaterThanOrEqual(1);
            if (e.floors) {
                expect(e.floors.length).toBe(2);
                expect(e.floors[0]).toBeLessThanOrEqual(e.floors[1]);
                expect(e.floors[0]).toBeGreaterThanOrEqual(1);
            }
        }
    });

    it('every table key is a real dungeon id', () => {
        const ids = new Set(DUNGEON_REGISTRY.map(d => d.id));
        for (const id of Object.keys(DUNGEON_SPAWN_TABLES)) expect(ids.has(id)).toBe(true);
    });

    it('EoS-blended dungeons carry faithful per-floor bands (core) + a floorless tail (B)', () => {
        // Apple Woods matches an Explorers of Sky dungeon by name.
        const apple = DUNGEON_SPAWN_TABLES['apple-woods'];
        expect(apple).toBeDefined();
        // Core: entries with explicit levels AND floor bands (the EoS data).
        const core = apple.filter(e => e.level !== undefined && e.floors);
        expect(core.length).toBeGreaterThan(0);
        expect(core.some(e => e.species === 'Caterpie')).toBe(true);
        // Tail: floorless, weight-1 newer-gen coverage entries.
        const tail = apple.filter(e => !e.floors);
        expect(tail.length).toBeGreaterThan(0);
        expect(tail.every(e => e.weight === 1)).toBe(true);
    });

    it('at least the 39 name-matched dungeons are blended', () => {
        const blended = Object.values(DUNGEON_SPAWN_TABLES).filter(t =>
            t.some(e => e.level !== undefined && e.floors),
        );
        expect(blended.length).toBeGreaterThanOrEqual(39);
    });

    it('procedural (non-EoS) dungeons stay flat: no levels, no floor bands', () => {
        // Tiny Woods is a Rescue-Team name with no EoS spawn table.
        const tiny = DUNGEON_SPAWN_TABLES['tiny-woods'];
        expect(tiny.every(e => e.level === undefined && !e.floors)).toBe(true);
    });
});
