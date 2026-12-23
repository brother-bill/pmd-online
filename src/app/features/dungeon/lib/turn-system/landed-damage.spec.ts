/**
 * The burn layer (#7048 (a), owner 2026-12-20): Explorers of Sky's
 * `BURN_DAMAGE_MULTIPLIER` (204/256) on every damaging hit a burned attacker
 * lands, physical or special, with the owner's Guts exemption and the flat
 * families untouched. `burnWeakens` is the one test the resolver, the ally's
 * move scoring and the wiki's calculator ask; `landedDamage` is the
 * arithmetic all three run. The resolver's own strikes are checked in
 * `damage-claims.spec.ts`.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import type { EntityStatus, DungeonEntity } from './entity-types';
import { createEntityStats } from './entity-stats-factory';
import { burnWeakens, landedDamage, type LandedDamageLayers } from './landed-damage';

const NO_LAYERS: LandedDamageLayers = {
    flat: false, burnWeakened: false, enemyTuning: null, wideOpenScalar: 1, screenScalar: 1, floorScalar: 1,
};

const status = (type: EntityStatus['type']): EntityStatus => ({ type, turnsLeft: -1 });

function attacker(ability: string, statuses: EntityStatus[]): DungeonEntity {
    const stats = createEntityStats('Machop', 10);
    stats.ability = ability;
    delete stats.secondAbility;
    return {
        id: 'attacker',
        speciesName: 'Machop',
        pokemonId: '0066',
        position: { x: 0, y: 0 },
        direction: 'right',
        stats,
        statuses,
        moves: [],
        isPlayer: true,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

const PHYSICAL = { category: 'Physical' };
const SPECIAL = { category: 'Special' };
const STATUS_MOVE = { category: 'Status' };

describe('burnWeakens', () => {
    it('cuts a burned attacker\'s physical AND special hits', () => {
        const burned = attacker('No Guard', [status('burn')]);
        expect(burnWeakens(burned, PHYSICAL)).toBe(true);
        expect(burnWeakens(burned, SPECIAL)).toBe(true);
    });

    it('leaves an attacker with no burn alone', () => {
        const clean = attacker('No Guard', [status('poison')]);
        expect(burnWeakens(clean, PHYSICAL)).toBe(false);
        expect(burnWeakens(clean, SPECIAL)).toBe(false);
    });

    it('exempts a Guts holder from every hit (owner), unless Guts is suppressed', () => {
        const guts = attacker('Guts', [status('burn')]);
        expect(burnWeakens(guts, PHYSICAL)).toBe(false);
        expect(burnWeakens(guts, SPECIAL)).toBe(false);
        const suppressed = attacker('Guts', [status('burn'), status('gastroAcid')]);
        expect(burnWeakens(suppressed, PHYSICAL)).toBe(true);
        expect(burnWeakens(suppressed, SPECIAL)).toBe(true);
    });

    it('never weakens a status move, and weakens a move the dex lacks like any hit', () => {
        const burned = attacker('No Guard', [status('burn')]);
        expect(burnWeakens(burned, STATUS_MOVE)).toBe(false);
        expect(burnWeakens(burned, null)).toBe(true);
    });
});

describe('landedDamage: the burn layer', () => {
    it('is EoS\'s BURN_DAMAGE_MULTIPLIER, 0xCC / 256', () => {
        expect(BALANCE.burnDamageScalar).toBe(0xcc / 256);
    });

    it('multiplies the roll and rounds down', () => {
        for (const roll of [5, 10, 37, 100, 256]) {
            const hit = landedDamage(roll, { ...NO_LAYERS, burnWeakened: true });
            expect(hit.afterBurn).toBe(Math.floor(roll * BALANCE.burnDamageScalar));
            expect(hit.landed).toBe(hit.afterBurn);
        }
        expect(landedDamage(256, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(204);
    });

    it('a special hit a burn weakens is cut the same as a physical one', () => {
        const burned = attacker('No Guard', [status('burn')]);
        const physical = landedDamage(40, { ...NO_LAYERS, burnWeakened: burnWeakens(burned, PHYSICAL) });
        const special = landedDamage(40, { ...NO_LAYERS, burnWeakened: burnWeakens(burned, SPECIAL) });
        expect(special.landed).toBe(Math.floor(40 * BALANCE.burnDamageScalar));
        expect(special.landed).toBe(physical.landed);
    });

    it('a Guts holder\'s hit lands whole', () => {
        const guts = attacker('Guts', [status('burn')]);
        for (const move of [PHYSICAL, SPECIAL]) {
            expect(landedDamage(40, { ...NO_LAYERS, burnWeakened: burnWeakens(guts, move) }).landed).toBe(40);
        }
    });

    it('never touches a flat hit (fixed damage, one-hit KO)', () => {
        const hit = landedDamage(20, { ...NO_LAYERS, burnWeakened: true, flat: true });
        expect(hit.afterBurn).toBe(20);
        expect(hit.landed).toBe(20);
    });

    it('never takes a hit below 1', () => {
        expect(landedDamage(1, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(1);
        expect(landedDamage(0, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(1);
    });
});
