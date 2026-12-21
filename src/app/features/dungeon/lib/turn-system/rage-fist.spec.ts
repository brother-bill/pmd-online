import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { PMD_VARIABLE_DAMAGE } from '../../../../shared/lib/pokemon-data/pmd-move-overrides';
import { hitsTakenPower, moveDamageRule, resolveMovePower } from '../../../../shared/lib/pokemon-data/pmd-move-power';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { CombatResolver } from './combat-resolver';
import { combatSheetOf } from './combat-sheet';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { statsAfterRebuild } from './leader-switch';
import { resolvePartyStrike } from './party-strike-resolver';
import { applyCombatSheet } from './remote-peer-entity';
import { FLOOR_SEED, makeEnemy, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * Rage Fist (doc 83 §3.2, #7114): the main series' 50 power, plus 50 for
 * each hit its user has taken "during the battle", up to 350. The dungeon
 * reads the battle as the floor: `EntityStats.hitsTaken`, counted by
 * `noteDamageTaken`, cleared by the stairs and a new spar game. The gameplay
 * stream is pinned at 0.5: every roll hits, none crits, each takes the
 * middle variance.
 */

function body(id: string, speciesName: string, x: number, isPlayer: boolean): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats(speciesName, 30),
        moves: ['Rage Fist', 'Tackle', 'Double Kick'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A Primeape one tile left of a 10,000-HP Snorlax, facing each other. */
function duel() {
    const user = body('p', 'Primeape', 1, true);
    const foe = body('e', 'Snorlax', 2, false);
    user.stats.hp = user.stats.maxHp = 10_000;
    foe.stats.hp = foe.stats.maxHp = 10_000;
    const bodies = [user, foe];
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
    const cast = (who: DungeonEntity, moveName: string, direction: 'left' | 'right') =>
        CombatResolver.resolve(who, { type: 'attack', moveName, direction } as EntityAction, context);
    /** The user's Rage Fist on a fresh 10,000 HP. */
    const rageFist = () => {
        foe.stats.hp = 10_000;
        const [result] = cast(user, 'Rage Fist', 'right');
        expect(result.hit).toBe(true);
        return result.damage;
    };
    return { user, foe, cast, rageFist };
}

describe('Rage Fist: +50 power for each hit its user has taken on the floor', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('is 50 with no hits, +50 a hit, and stops at 350 after six', () => {
        const move = getPMDMove('Rage Fist');
        expect(moveDamageRule(move.id)).toBe('hits-taken');
        expect(move.basePower).toBe(50);
        expect(PMD_VARIABLE_DAMAGE.hitsTakenPowerPerHit).toBe(50);
        expect(PMD_VARIABLE_DAMAGE.hitsTakenMaxHits).toBe(6);
        const power = (hits: number | undefined) => resolveMovePower(move, { attackerHitsTaken: hits }, 10).power;
        expect(power(undefined)).toBe(50);
        expect([0, 1, 2, 3, 6, 7, 40].map(power)).toEqual([50, 100, 150, 200, 350, 350, 350]);
    });

    it('reads a count that is not a whole number at or above 0 as no hits', () => {
        expect(hitsTakenPower(50, -3)).toBe(50);
        expect(hitsTakenPower(50, Number.NaN)).toBe(50);
        expect(hitsTakenPower(50, 2.9)).toBe(150);
    });

    it('rises with each hit the user takes, through the resolver', () => {
        const { user, foe, cast, rageFist } = duel();
        const fresh = rageFist();
        expect(user.stats.hitsTaken).toBeUndefined();
        cast(foe, 'Tackle', 'left');
        expect(user.stats.hitsTaken).toBe(1);
        const once = rageFist();
        cast(foe, 'Tackle', 'left');
        const twice = rageFist();
        expect(fresh).toBeGreaterThan(0);
        expect(once).toBeGreaterThan(fresh);
        expect(twice).toBeGreaterThan(once);
        // Rage Fist hitting the foe counts on the foe, never on its user.
        expect(foe.stats.hitsTaken).toBe(3);
        expect(user.stats.hitsTaken).toBe(2);
    });

    it('counts each strike of a multi-hit move that took HP', () => {
        const { user, foe, cast } = duel();
        const results = cast(foe, 'Double Kick', 'left');
        const landed = results.filter(result => result.hit && result.damage > 0).length;
        expect(landed).toBe(2);
        expect(user.stats.hitsTaken).toBe(2);
    });

    it('resets on a new floor, and a leader switch (the same floor) keeps it', () => {
        const stats = { ...createEntityStats('Primeape', 30), hitsTaken: 4 };
        expect(statsAfterRebuild({ stats, moves: [] }).hitsTaken).toBeUndefined();
        expect(statsAfterRebuild({ stats, moves: [], board: {} } as never).hitsTaken).toBe(4);
    });
});

describe('Rage Fist on a shared floor', () => {
    const SHEET: CombatSheet = {
        species: 'Primeape',
        level: 30,
        hp: 90,
        maxHp: 90,
        statuses: [],
        statStages: {},
        gender: 'M',
        travelSpeed: 1,
        moves: ['Rage Fist', 'Tackle'],
        moveLinks: [false],
    };

    function hostRageFist(sheet: CombatSheet): number {
        const world = partyStrikeWorld(sheet);
        world.enemies.splice(0, world.enemies.length, makeEnemy('enemy-0', 'Snorlax', { x: 3, y: 2 }, 10));
        world.enemies[0].stats.hp = world.enemies[0].stats.maxHp = 10_000;
        resolvePartyStrike(world.ctx, world.mirror, { moveName: 'Rage Fist', direction: 'right' }, {
            floorSeed: FLOOR_SEED,
            seq: 1,
        });
        return 10_000 - world.enemies[0].stats.hp;
    }

    it('the owner\'s sheet carries the count to the host only when above 0, through the parser', () => {
        const owner = body('p', 'Primeape', 1, true);
        expect(combatSheetOf(owner).hitsTaken).toBeUndefined();
        owner.stats.hitsTaken = 3;
        expect(parseCombatSheet(combatSheetOf(owner))?.hitsTaken).toBe(3);
    });

    it('clamps a count out of range to the hits the power reads, and refuses one that is not a number', () => {
        expect(parseCombatSheet({ ...SHEET, hitsTaken: 99 })?.hitsTaken).toBe(PMD_VARIABLE_DAMAGE.hitsTakenMaxHits);
        expect(parseCombatSheet({ ...SHEET, hitsTaken: 2.6 })?.hitsTaken).toBe(3);
        const negative = parseCombatSheet({ ...SHEET, hitsTaken: -4 });
        expect(negative).not.toBeNull();
        expect(negative?.hitsTaken).toBeUndefined();
        expect(parseCombatSheet({ ...SHEET, hitsTaken: 'lots' })).toBeNull();
        expect(parseCombatSheet({ ...SHEET, hitsTaken: Number.POSITIVE_INFINITY })).toBeNull();
    });

    it('a sheet without the count clears a count the mirror kept', () => {
        const world = partyStrikeWorld({ ...SHEET, hitsTaken: 5 });
        expect(world.mirror.stats.hitsTaken).toBe(5);
        applyCombatSheet(world.mirror, SHEET);
        expect(world.mirror.stats.hitsTaken).toBeUndefined();
    });

    it('the host resolves a teammate\'s Rage Fist at the power its sheet\'s count gives', () => {
        setGameplayRng(() => 0.5);
        try {
            const fresh = hostRageFist(SHEET);
            const hit = hostRageFist({ ...SHEET, hitsTaken: 2 });
            const capped = hostRageFist({ ...SHEET, hitsTaken: 6 });
            expect(fresh).toBeGreaterThan(0);
            expect(hit).toBeGreaterThan(fresh * 2);
            expect(capped).toBeGreaterThan(hit * 1.5);
            // A forged count past the cap reaches the calc as six hits.
            expect(hostRageFist(parseCombatSheet({ ...SHEET, hitsTaken: 1_000 })!)).toBe(capped);
        } finally {
            resetGameplayRng();
        }
    });
});
