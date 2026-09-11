import {
    DOJO_BELTS,
    DOJO_BOUTS,
    DOJO_ID,
    DOJO_RULESETS,
    DOJO_TRAP_POOL,
    beltRank,
    dojoBoutUnlocked,
    dojoDungeonDef,
    dojoHeadCount,
    getDojoBout,
    getDojoRuleset,
    highestBelt,
} from './dojo.config';
import { DEFAULT_TRAP_TYPES } from '../lib/dungeon/dungeon-state';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { DUNGEON_BGM_OVERRIDES } from './music-registry';

describe('dojo config (Marowak Dojo)', () => {
    it('is a ladder: every bout but the first needs the belt below it', () => {
        expect(DOJO_BOUTS[0].requiresBelt).toBeNull();
        for (let i = 1; i < DOJO_BOUTS.length; i++) {
            expect(DOJO_BOUTS[i].requiresBelt).toBe(DOJO_BOUTS[i - 1].belt);
        }
        // …and the belts it awards climb DOJO_BELTS in order
        expect(DOJO_BOUTS.map(bout => bout.belt)).toEqual([...DOJO_BELTS]);
    });

    it('offers a bout only once its predecessor belt is held', () => {
        const gang = getDojoBout('bidoof-gang')!;
        expect(dojoBoutUnlocked(gang, [])).toBe(false);
        expect(dojoBoutUnlocked(gang, ['white'])).toBe(true);
        expect(dojoBoutUnlocked(DOJO_BOUTS[0], [])).toBe(true);
    });

    it('ranks belts by ladder position, not insertion order', () => {
        expect(beltRank('white')).toBe(0);
        expect(beltRank('black')).toBe(DOJO_BELTS.length - 1);
        expect(highestBelt([])).toBeNull();
        expect(highestBelt(['yellow', 'white'])).toBe('yellow');
        expect(highestBelt(['black', 'white'])).toBe('black');
    });

    it('every ruleset a bout names exists, with a sane level cap', () => {
        let previousCap = 0;
        for (const bout of DOJO_BOUTS) {
            const ruleset = DOJO_RULESETS[bout.ruleset];
            expect(ruleset).toBeDefined();
            expect(ruleset.levelCap).toBeGreaterThanOrEqual(previousCap);
            previousCap = ruleset.levelCap;
            // Every fighter must be reachable under the cap it fights under
            for (const member of bout.team) {
                expect(member.level).toBeLessThanOrEqual(ruleset.levelCap);
                expect(member.level).toBeGreaterThan(0);
            }
        }
        expect(getDojoRuleset('no-such-ruleset').id).toBe('bare');
    });

    it('is bagless everywhere today — the kit field exists, unused', () => {
        for (const ruleset of Object.values(DOJO_RULESETS)) {
            expect(ruleset.kit).toEqual([]);
        }
    });

    it('lays only traps a normal floor could also lay', () => {
        expect(DOJO_TRAP_POOL.length).toBeGreaterThan(0);
        for (const trap of DOJO_TRAP_POOL) {
            expect(DEFAULT_TRAP_TYPES).toContain(trap);
        }
        // Restricted, not the whole pool — that is the point of the parameter
        expect(DOJO_TRAP_POOL.length).toBeLessThan(DEFAULT_TRAP_TYPES.length);
    });

    it('counts heads as entrant + team (the arena footprint input)', () => {
        expect(dojoHeadCount(getDojoBout('marowak-first')!)).toBe(2);
        expect(dojoHeadCount(getDojoBout('bidoof-gang')!)).toBe(5);
    });

    it('wears its OWN id, never a registry dungeon’s', () => {
        const def = dojoDungeonDef(DOJO_BOUTS[0]);
        expect(def.id).toBe(DOJO_ID);
        expect(def.floors).toBe(1);
        expect(DUNGEON_REGISTRY.some(entry => entry.id === DOJO_ID)).toBe(false);
        // The tileset IS a shipped one, so the loader always resolves it
        expect(DUNGEON_REGISTRY.some(entry => entry.tileset === def.tileset)).toBe(true);
    });

    it('has its canon theme wired by that id', () => {
        expect(DUNGEON_BGM_OVERRIDES[DOJO_ID]).toBe('blue_rescue_team/1-24-makuhita-dojo');
    });
});
