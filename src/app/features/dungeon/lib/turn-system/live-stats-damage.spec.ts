import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { megaFormeByName } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import { estimateStrike } from './ally-move-scoring';
import { CombatResolver } from './combat-resolver';
import {
    applyPermanentBoosts, createEntityStats, createOutlawStats, reformStats,
} from './entity-stats-factory';
import type { DamageTrace, DungeonEntity, EntityStats, TurnEngineContext } from './entity-types';
import { applyIqStatSkills, STAT_TRADE_DOWN, STAT_TRADE_UP } from './iq-skills';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { battleStatsOf, strikeDamageContext } from './strike-inputs';

/**
 * The combat resolver rolls with each body's ACTUAL stats (owner
 * 2026-12-07): before, the calc rebuilt both sides from species and level
 * (at IV 31, where bodies are built at 15) and saw only `combatBonuses`, as
 * a ratio, so Aggressor, Defender and an outlaw's edge changed the Status
 * panel and nothing in a fight. These are the bodies' own numbers going in.
 */

const LEVEL = 30;

function body(id: string, speciesName: string, stats: EntityStats, isPlayer = false): DungeonEntity {
    stats.hp = stats.maxHp = 5000;
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: isPlayer ? { x: 1, y: 1 } : { x: 2, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function board(entities: DungeonEntity[]): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog([]),
        removeEntity: () => undefined,
        addDamageTrace: (_trace: DamageTrace) => undefined,
        applyStatusToEntity: () => true,
    };
}

/** One resolver strike, `attacker` (the player, on the left) into `target`, on a pinned draw. */
function strike(
    attacker: [string, EntityStats], target: [string, EntityStats], moveName = 'Tackle',
): number {
    const a = body('a', attacker[0], attacker[1], true);
    const t = body('t', target[0], target[1]);
    const [result] = CombatResolver.resolve(a, { type: 'attack', moveName, direction: 'right' }, board([a, t]));
    return result.damage;
}

const built = (species: string, level = LEVEL) => createEntityStats(species, level);
function withIq(species: string, skill: string): EntityStats {
    const stats = built(species);
    stats.iqSkills = [skill];
    applyIqStatSkills(stats);
    return stats;
}

describe('the resolver reads the bodies\' live stats', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('a vitamin counts once: in the stat, never again through its combatBonuses record', () => {
        const vitamin = built('Machop');
        applyPermanentBoosts(vitamin, { atk: 10 }, 'Machop');
        expect(vitamin.combatBonuses).toEqual({ atk: 10 });
        const raisedOnly = built('Machop');
        raisedOnly.atk += 10;

        const plain = strike(['Machop', built('Machop')], ['Geodude', built('Geodude')]);
        const drunk = strike(['Machop', vitamin], ['Geodude', built('Geodude')]);
        expect(drunk).toBeGreaterThan(plain);
        expect(drunk).toBe(strike(['Machop', raisedOnly], ['Geodude', built('Geodude')]));
    });

    it('Aggressor raises the damage its holder deals', () => {
        const plain = strike(['Machop', built('Machop')], ['Geodude', built('Geodude')]);
        expect(strike(['Machop', withIq('Machop', 'Aggressor')], ['Geodude', built('Geodude')])).toBeGreaterThan(plain);
    });

    it('Aggressor raises the damage its holder takes', () => {
        const plain = strike(['Machop', built('Machop')], ['Geodude', built('Geodude')]);
        expect(strike(['Machop', built('Machop')], ['Geodude', withIq('Geodude', 'Aggressor')])).toBeGreaterThan(plain);
    });

    it('Defender lowers the damage its holder takes and deals', () => {
        const plain = strike(['Machop', built('Machop')], ['Geodude', built('Geodude')]);
        expect(strike(['Machop', built('Machop')], ['Geodude', withIq('Geodude', 'Defender')])).toBeLessThan(plain);
        expect(strike(['Machop', withIq('Machop', 'Defender')], ['Geodude', built('Geodude')])).toBeLessThan(plain);
    });

    it('an outlaw hits harder than a wild Pokémon of its species and level, and takes less', () => {
        // Chansey's Defense is low enough for ×1.1 to show in a whole number.
        const wild = strike(['Rattata', built('Rattata')], ['Chansey', built('Chansey')]);
        expect(strike(['Rattata', createOutlawStats('Rattata', LEVEL)], ['Chansey', built('Chansey')])).toBeGreaterThan(wild);
        const intoWild = strike(['Machop', built('Machop')], ['Rattata', built('Rattata')]);
        expect(strike(['Machop', built('Machop')], ['Rattata', createOutlawStats('Rattata', LEVEL)])).toBeLessThan(intoWild);
    });

    it('a Mega forme hits with the Mega\'s stats', () => {
        const forme = megaFormeByName('Charizard', 'Mega-X')!;
        const mega = reformStats(built('Charizard'), 'Charizard', forme.megaSpecies);
        expect(mega.atk).toBeGreaterThan(built('Charizard').atk);
        const plain = strike(['Charizard', built('Charizard')], ['Geodude', built('Geodude')], 'Scratch');
        expect(strike(['Charizard', mega], ['Geodude', built('Geodude')], 'Scratch')).toBeGreaterThan(plain);
    });

    it('the strike context and the ally\'s estimate carry the same four stats', () => {
        const attacker = body('a', 'Machop', withIq('Machop', 'Aggressor'), true);
        const target = body('t', 'Geodude', built('Geodude'));
        const context = board([attacker, target]);
        const damage = strikeDamageContext(attacker, target, 'Tackle', {}, context, false);
        expect(damage.attackerStats).toEqual(battleStatsOf(attacker));
        expect(damage.defenderStats).toEqual(battleStatsOf(target));

        const plainAttacker = body('a', 'Machop', built('Machop'), true);
        const plain = estimateStrike(plainAttacker, target, 'Tackle', board([plainAttacker, target]))!;
        const aggressor = estimateStrike(attacker, target, 'Tackle', context)!;
        expect(aggressor.landed).toBeGreaterThan(plain.landed);
    });
});

describe('a floor host\'s mirror of a teammate at a level cap', () => {
    it('keeps the body\'s flat bonuses and stat trade on the stats rebuilt at the cap', () => {
        const mirror = new RemotePeerEntity('peer', 'Machop', 40, { x: 0, y: 0 });
        const fold = applyCombatSheet(mirror, {
            species: 'Machop', level: 40, atk: 999, def: 999,
            combatBonuses: { atk: 10, def: 4 }, iqSkills: ['Aggressor'],
        }, 20);
        expect(fold.clamped).toBe(true);
        const atCap = createEntityStats('Machop', 20);
        expect(mirror.stats.atk).toBe(Math.round((atCap.atk + 10) * STAT_TRADE_UP));
        expect(mirror.stats.def).toBe(Math.round((atCap.def + 4) * STAT_TRADE_DOWN));
        expect(mirror.stats.spAtk).toBe(Math.round(atCap.spAtk * STAT_TRADE_UP));
    });

    it('an honest sheet at or under the cap is taken as sent', () => {
        const mirror = new RemotePeerEntity('peer', 'Machop', 20, { x: 0, y: 0 });
        applyCombatSheet(mirror, { species: 'Machop', level: 20, atk: 77, def: 55, combatBonuses: { atk: 10 } }, 20);
        expect(mirror.stats.atk).toBe(77);
        expect(mirror.stats.def).toBe(55);
    });
});
