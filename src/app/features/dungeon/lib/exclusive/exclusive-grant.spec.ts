import { createEntityStats } from '../turn-system/entity-stats-factory';
import { applyExclusiveGrant } from './exclusive-grant';

/** A grant put on a body as a difference from what it records (doc 88 §3, EX-1b). */
describe('applyExclusiveGrant', () => {
    it('adds the four stats with their combat bonus record, and a second apply changes nothing', () => {
        const stats = createEntityStats('Bulbasaur', 10);
        const before = { ...stats };
        expect(applyExclusiveGrant(stats, { spAtk: 10, spDef: 7 })).toBe(true);
        expect(stats.spAtk).toBe(before.spAtk + 10);
        expect(stats.spDef).toBe(before.spDef + 7);
        expect(stats.combatBonuses).toEqual({ spAtk: 10, spDef: 7 });
        expect(stats.exclusiveGrant).toEqual({ spAtk: 10, spDef: 7 });

        expect(applyExclusiveGrant(stats, { spAtk: 10, spDef: 7 })).toBe(false);
        expect(stats.spAtk).toBe(before.spAtk + 10);
    });

    it('moves only the difference when the grant changes, and takes all of it off with an empty one', () => {
        const stats = createEntityStats('Bulbasaur', 10);
        const before = { ...stats };
        applyExclusiveGrant(stats, { spAtk: 10, spDef: 7 });
        applyExclusiveGrant(stats, { spAtk: 10, def: 7, spDef: 14 });
        expect([stats.spAtk, stats.def, stats.spDef]).toEqual([before.spAtk + 10, before.def + 7, before.spDef + 14]);

        applyExclusiveGrant(stats, {});
        expect([stats.spAtk, stats.def, stats.spDef]).toEqual([before.spAtk, before.def, before.spDef]);
        expect(stats.exclusiveGrant).toBeUndefined();
    });

    it('raises max HP and HP together, and holds HP to the new max as it comes off', () => {
        const stats = createEntityStats('Bulbasaur', 10);
        const max = stats.maxHp;
        stats.hp = max - 3;
        applyExclusiveGrant(stats, { maxHp: 10 });
        expect([stats.maxHp, stats.hp]).toEqual([max + 10, max + 7]);

        applyExclusiveGrant(stats, {});
        expect([stats.maxHp, stats.hp]).toEqual([max, max]);

        stats.hp = 4;
        applyExclusiveGrant(stats, { maxHp: 10 });
        applyExclusiveGrant(stats, {});
        expect([stats.maxHp, stats.hp]).toEqual([max, 14]);
    });

    it('never stands a body up that is down', () => {
        const stats = createEntityStats('Bulbasaur', 10);
        stats.hp = 0;
        applyExclusiveGrant(stats, { maxHp: 10 });
        expect(stats.hp).toBe(0);
    });

    it('travels with copied stats: a copy is not given the grant again', () => {
        const stats = createEntityStats('Bulbasaur', 10);
        applyExclusiveGrant(stats, { atk: 5, maxHp: 10 });
        const copy = structuredClone(stats);
        expect(applyExclusiveGrant(copy, { atk: 5, maxHp: 10 })).toBe(false);
        expect(copy).toEqual(stats);
    });

    it('records the mechanic items as they are (EX-1c), keeping the same array while they stay the same', () => {
        const stats = createEntityStats('Scizor', 10);
        const before = { ...stats };
        expect(applyExclusiveGrant(stats, { mechanics: ['red_armlet'] })).toBe(true);
        expect(stats.exclusiveGrant).toEqual({ mechanics: ['red_armlet'] });
        // No stat moves for a mechanic.
        expect([stats.atk, stats.def, stats.maxHp, stats.combatBonuses]).toEqual([
            before.atk,
            before.def,
            before.maxHp,
            before.combatBonuses,
        ]);
        const recorded = stats.exclusiveGrant?.mechanics;

        expect(applyExclusiveGrant(stats, { mechanics: ['red_armlet'] })).toBe(false);
        // A stat change beside the same items keeps the recorded array.
        expect(applyExclusiveGrant(stats, { atk: 5, mechanics: ['red_armlet'] })).toBe(true);
        expect(stats.exclusiveGrant?.mechanics).toBe(recorded);

        expect(applyExclusiveGrant(stats, { atk: 5 })).toBe(true);
        expect(stats.exclusiveGrant).toEqual({ atk: 5 });
        applyExclusiveGrant(stats, {});
        expect(stats.exclusiveGrant).toBeUndefined();
    });
});
