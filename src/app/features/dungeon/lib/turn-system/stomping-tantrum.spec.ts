import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { resolveMovePower } from '../../../../shared/lib/pokemon-data/pmd-move-power';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { moveUseFailed, recordMoveOutcome } from './move-outcome';
import { resolvePartyStrike } from './party-strike-resolver';
import { applyCombatSheet } from './remote-peer-entity';
import { FLOOR_SEED, makeEnemy, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * Stomping Tantrum (Rescue Team DX, Bulbapedia: "Its damage is increased if
 * the move the user last used was unsuccessful"): every use of a move records
 * on its user whether it failed (`EntityStats.lastMoveFailed`, judged by
 * `move-outcome.ts`), and Stomping Tantrum's power is multiplied by
 * `BALANCE.stompingTantrumFailedScalar` while the record says so. The gameplay
 * stream is pinned at 0.5: every roll hits, none crits, each takes the middle
 * variance.
 */

function body(id: string, speciesName: string, x: number, isPlayer: boolean): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats(speciesName, 30),
        moves: ['Stomping Tantrum', 'Tackle', 'Swords Dance', 'Solar Beam'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A Donphan one tile left of a 10,000-HP `foe`, facing it. */
function duel(foe = 'Snorlax') {
    const user = body('p', 'Donphan', 1, true);
    const target = body('e', foe, 2, false);
    target.stats.hp = target.stats.maxHp = 10_000;
    const bodies = [user, target];
    const context: TurnEngineContext = {
        getEntityAt: pos => bodies.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        addDamageTrace: () => undefined,
        applyStatusToEntity: () => true,
    };
    const act = (action: EntityAction) => CombatResolver.resolve(user, action, context);
    const cast = (moveName: string) => act({ type: 'attack', moveName, direction: 'right' });
    return { user, target, bodies, context, act, cast };
}

/** Stomping Tantrum's damage on a fresh Snorlax, with the user's record as given. */
function tantrumDamage(failedBefore: boolean): number {
    const { user, cast } = duel();
    if (failedBefore) user.stats.lastMoveFailed = true;
    const [result] = cast('Stomping Tantrum');
    expect(result.hit).toBe(true);
    return result.damage;
}

describe('Stomping Tantrum: more power after the user\'s last move failed', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('multiplies its power by BALANCE.stompingTantrumFailedScalar (the main series\' x2) on the rule', () => {
        expect(BALANCE.stompingTantrumFailedScalar).toBe(2);
        const move = getPMDMove('Stomping Tantrum');
        expect(resolveMovePower(move, { attackerLastMoveFailed: false }, 10)).toEqual({ power: move.basePower, scalar: 1 });
        expect(resolveMovePower(move, { attackerLastMoveFailed: true }, 10)).toEqual({
            power: move.basePower,
            scalar: BALANCE.stompingTantrumFailedScalar,
        });
    });

    it('hits twice as hard when the last move failed, and as itself when it worked', () => {
        const plain = tantrumDamage(false);
        const boosted = tantrumDamage(true);
        expect(plain).toBeGreaterThan(0);
        expect(boosted).toBeGreaterThanOrEqual(plain * 2 - 1);
        expect(boosted).toBeLessThanOrEqual(plain * 2 + 1);
    });

    it('reads the record a missed move left, through the resolver, and a hit clears it', () => {
        const { user, cast } = duel();
        // Accuracy at the floor: Tackle cannot land on a 0.5 draw.
        user.stats.statStages.accuracy = 0;
        expect(cast('Tackle')[0].hit).toBe(false);
        expect(user.stats.lastMoveFailed).toBe(true);
        user.stats.statStages.accuracy = 10;
        const boosted = cast('Stomping Tantrum')[0].damage;
        // That landed, so the next one reads a success.
        expect(user.stats.lastMoveFailed).toBeUndefined();
        const plain = cast('Stomping Tantrum')[0].damage;
        expect(boosted).toBeGreaterThanOrEqual(plain * 2 - 1);
        expect(boosted).toBeLessThanOrEqual(plain * 2 + 1);
    });

    it('gives Temper Flare the same rule: the main series doubles it after a failed move too', () => {
        const move = getPMDMove('Temper Flare');
        expect(resolveMovePower(move, { attackerLastMoveFailed: false }, 10)).toEqual({ power: move.basePower, scalar: 1 });
        expect(resolveMovePower(move, { attackerLastMoveFailed: true }, 10)).toEqual({
            power: move.basePower,
            scalar: BALANCE.stompingTantrumFailedScalar,
        });
    });

    it('does not boost itself: a Stomping Tantrum that missed boosts only the next one', () => {
        const { user, cast } = duel();
        user.stats.statStages.accuracy = 0;
        expect(cast('Stomping Tantrum')[0].hit).toBe(false);
        expect(user.stats.lastMoveFailed).toBe(true);
    });
});

describe('what counts as a failed move', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('a move that hit nothing in range failed', () => {
        const { user, act, bodies } = duel();
        bodies.pop();
        act({ type: 'attack', moveName: 'Tackle', direction: 'right' });
        expect(user.stats.lastMoveFailed).toBe(true);
    });

    it('a move the target is immune to did nothing, so it failed', () => {
        // No type is immune to another (owner 2026-12-10), so the immunity is
        // an ability's: Levitate against a Ground move.
        const { user, target, cast } = duel('Bronzor');
        target.stats.ability = 'Levitate';
        const [result] = cast('Earthquake');
        expect(result.damage).toBe(0);
        expect(target.stats.hp).toBe(10_000);
        expect(user.stats.lastMoveFailed).toBe(true);
    });

    it('a stat move at its cap did nothing, so it failed; one that raised the stat worked', () => {
        const { user, cast } = duel();
        cast('Swords Dance');
        expect(user.stats.lastMoveFailed).toBeUndefined();
        user.stats.statStages.atk = 20;
        cast('Swords Dance');
        expect(user.stats.lastMoveFailed).toBe(true);
    });

    it('the regular attack and a charge turn leave the record as it was', () => {
        const { user, act, cast } = duel();
        user.stats.lastMoveFailed = true;
        act({ type: 'attack', direction: 'right' });
        expect(user.stats.lastMoveFailed).toBe(true);
        cast('Solar Beam');
        expect(user.stats.charging?.moveName).toBe('Solar Beam');
        expect(user.stats.lastMoveFailed).toBe(true);
        // The release is the use that counts.
        user.stats.charging = undefined;
        act({ type: 'attack', moveName: 'Solar Beam', direction: 'right', chargedRelease: true });
        expect(user.stats.lastMoveFailed).toBeUndefined();
    });

    it('judges a use by every result it had: one landed result is a success', () => {
        const miss = { hit: false, damage: 0, messages: [], targetDefeated: false };
        const hit = { hit: true, damage: 7, messages: [], targetDefeated: false };
        const immune = { hit: true, damage: 0, messages: [logLine('dungeon.log.combat.no-effect')], targetDefeated: false };
        const capped = { hit: true, damage: 0, messages: [logLine('dungeon.log.stat.capped')], targetDefeated: false, boostDeltas: {} };
        const weather = { hit: true, damage: 0, messages: [], targetDefeated: false };
        expect(moveUseFailed([])).toBe(true);
        expect(moveUseFailed([miss, miss])).toBe(true);
        expect(moveUseFailed([immune, capped, miss])).toBe(true);
        expect(moveUseFailed([miss, hit])).toBe(false);
        expect(moveUseFailed([weather])).toBe(false);
    });

    it('records true, and takes the key off again on a success', () => {
        const { user } = duel();
        recordMoveOutcome(user, { type: 'attack', moveName: 'Tackle' }, true);
        expect(user.stats.lastMoveFailed).toBe(true);
        recordMoveOutcome(user, { type: 'attack', moveName: 'Tackle' }, false);
        expect(user.stats.lastMoveFailed).toBeUndefined();
    });
});

describe('Stomping Tantrum on a shared floor', () => {
    const SHEET: CombatSheet = {
        species: 'Donphan',
        level: 30,
        hp: 90,
        maxHp: 90,
        statuses: [],
        statStages: {},
        gender: 'M',
        travelSpeed: 1,
        moves: ['Stomping Tantrum', 'Tackle'],
        moveLinks: [false],
    };

    function hostWorld(sheet: CombatSheet) {
        const world = partyStrikeWorld(sheet);
        world.enemies.splice(0, world.enemies.length, makeEnemy('enemy-0', 'Snorlax', { x: 3, y: 2 }, 50));
        world.enemies[0].stats.hp = world.enemies[0].stats.maxHp = 10_000;
        return world;
    }

    function hostTantrum(sheet: CombatSheet) {
        const world = hostWorld(sheet);
        const outcome = resolvePartyStrike(world.ctx, world.mirror, { moveName: 'Stomping Tantrum', direction: 'right' }, {
            floorSeed: FLOOR_SEED,
            seq: 1,
        });
        return { outcome, damage: 10_000 - world.enemies[0].stats.hp };
    }

    it('the owner\'s sheet carries the record to the host only when it is set, through the parser', () => {
        const owner = body('p', 'Donphan', 1, true);
        expect(combatSheetOf(owner).lastMoveFailed).toBeUndefined();
        owner.stats.lastMoveFailed = true;
        expect(parseCombatSheet(combatSheetOf(owner))?.lastMoveFailed).toBe(true);
        expect(parseCombatSheet({ ...SHEET, lastMoveFailed: 'yes' })).toBeNull();
    });

    it('a sheet without the flag clears a record the mirror kept', () => {
        const world = hostWorld({ ...SHEET, lastMoveFailed: true });
        expect(world.mirror.stats.lastMoveFailed).toBe(true);
        applyCombatSheet(world.mirror, SHEET);
        expect(world.mirror.stats.lastMoveFailed).toBeUndefined();
    });

    it('the host boosts a teammate whose sheet says its last move failed, and reports the new record in self', () => {
        const plain = hostTantrum(SHEET);
        const boosted = hostTantrum({ ...SHEET, lastMoveFailed: true });
        expect(plain.damage).toBeGreaterThan(0);
        expect(boosted.damage).toBeGreaterThan(plain.damage * 1.5);
        // It landed: the owner is told its record changed back.
        expect(boosted.outcome.self?.lastMoveFailed).toBe(false);
        // Nothing changed for the plain one, so `self` says nothing about it.
        expect(plain.outcome.self?.lastMoveFailed).toBeUndefined();
    });
});
