import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * The moves Explorers of Sky never had that make no accuracy check in the
 * main series and do reach this game's accuracy roll (doc 83 §4.6). They were
 * stored as 100%, which still rolls against evasion and accuracy stages, so
 * each could miss. The other such moves (Quiver Dance, the terrains, the
 * guards) act with no roll at all.
 */
const AT_A_FOE = [
    'Clear Smog', 'Confide', 'Disarming Voice', 'Fairy Lock', 'False Surrender',
    'Flower Trick', 'Hyperspace Fury', 'Hyperspace Hole', 'Kowtow Cleave', 'Play Nice',
    'Smart Strike', 'Spicy Extract', 'Tachyon Cutter', 'Tearful Look', 'Topsy-Turvy',
];
const AT_THE_TEAM = [
    'Aromatic Mist', 'Aurora Veil', 'Coaching', 'Decorate', 'Floral Healing',
    'Flower Shield', 'Gear Up', 'Heal Pulse', 'Jungle Healing', 'Life Dew',
    'Lunar Blessing', 'Magnetic Flux', 'Purify', 'Rototiller',
];

/** A body with the worst accuracy and the best evasion the stages allow. */
function body(id: string, x: number, extra: Partial<DungeonEntity>): DungeonEntity {
    const stats = createEntityStats('Mew', 30);
    stats.statStages = { ...stats.statStages!, accuracy: 0, evasion: 20 };
    return {
        id,
        pokemonId: '0000',
        speciesName: 'Mew',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...extra,
    };
}

/** How many targets `moveName` missed, used on the body in front with the highest roll there is. */
function misses(moveName: string, isAlly: boolean): number {
    const user = body('player', 1, { isPlayer: true });
    const other = body('other', 2, { isAlly });
    const bodies = [user, other];
    const statuses = new StatusEngine(() => 0.5);
    const missed: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => bodies.find(b => b.position.x === pos.x && b.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: line => {
            const key = typeof line === 'string' ? line : line.key;
            if (key === 'dungeon.log.combat.missed') missed.push(key);
        },
        removeEntity: () => undefined,
        getEntitiesById: id => bodies.find(b => b.id === id),
        getAllEnemies: () => bodies.filter(b => !b.isPlayer && !b.isAlly),
        getAllAllies: () => bodies.filter(b => b.isAlly),
        getTeamLeader: () => user,
        getAllCombatants: () => bodies,
        applyStatusToEntity: (target, status, source, data) =>
            statuses.apply(target, status, () => undefined, source, data),
    };
    setGameplayRng(() => 0.999);
    CombatResolver.resolve(user, { type: 'attack', moveName, direction: 'right' }, context);
    return missed.length;
}

afterEach(() => resetGameplayRng());

describe('a move that never misses in the main series never misses here', () => {
    it('the board can make a 100% move miss', () => {
        expect(getPMDMove('Tackle').accuracy).toBeGreaterThan(0);
        expect(misses('Tackle', false)).toBe(1);
        // Explorers' own sure hit, the one these now play like.
        expect(misses('Aerial Ace', false)).toBe(0);
    });

    it.each(AT_A_FOE)('%s lands on a foe at full evasion', name => {
        expect(misses(name, false)).toBe(0);
    });

    it.each(AT_THE_TEAM)('%s reaches the team at full evasion', name => {
        expect(misses(name, true)).toBe(0);
    });
});
