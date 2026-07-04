import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; stub the package for jsdom.
vi.mock('phaser', () => ({
    Events: {
        EventEmitter: class {
            emit(): boolean {
                return true;
            }
            on(): this {
                return this;
            }
            off(): this {
                return this;
            }
        },
    },
}));

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, StatusType, TurnEngineContext } from './entity-types';
import { resetGameplayRng, seedGameplayRng } from '../rng';

/**
 * Combat replay golden (doc 11 §3.2): a scripted, seeded encounter whose
 * full outcome log is pinned. Any change to damage math, status procs, or
 * accuracy shows up here as a reviewable diff — bump the fixture hash
 * deliberately when a balance change is intended.
 */

function makeEntity(
    id: string,
    speciesName: string,
    x: number,
    isPlayer: boolean,
): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats(speciesName, 10),
        moves: ['Tackle'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function hashLog(lines: string[]): number {
    let h = 2166136261;
    for (const line of lines) {
        for (let i = 0; i < line.length; i++) {
            h = Math.imul(h ^ line.charCodeAt(i), 16777619);
        }
    }
    return h >>> 0;
}

/** Pinned fixture hash for seed 0xc0ffee — see the golden test below. */
const GOLDEN_LOG_HASH = 1053043427;

describe('combat replay golden (doc 11 §3)', () => {
    afterEach(() => resetGameplayRng());

    function runEncounter(): string[] {
        seedGameplayRng(0xc0ffee);
        const statusEngine = new StatusEngine();
        const player = makeEntity('player', 'Pikachu', 1, true);
        const enemy = makeEntity('enemy-0', 'Rattata', 2, false);
        const log: string[] = [];

        const context: TurnEngineContext = {
            getEntityAt: pos =>
                [player, enemy].find(
                    e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y,
                ),
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => log.length,
            getPhase: () => 'player',
            addMessage: msg => void log.push(msg),
            removeEntity: () => undefined,
            applyStatusToEntity: (target, status: StatusType) =>
                statusEngine.apply(target, status, m => void log.push(m)),
            notifyEntityDamaged: (target, moveType) =>
                statusEngine.onDamaged(target, m => void log.push(m), moveType),
        };

        // 30 alternating rounds (or until someone drops)
        for (let round = 0; round < 30; round++) {
            const attacker = round % 2 === 0 ? player : enemy;
            const defender = round % 2 === 0 ? enemy : player;
            if (attacker.stats.hp <= 0 || defender.stats.hp <= 0) break;
            const results = CombatResolver.resolve(
                attacker,
                { type: 'attack', moveName: 'Tackle' },
                context,
            );
            log.push(`round=${round} damage=${results[0]?.damage ?? -1}`);
            statusEngine.tick(player, m => void log.push(m));
            statusEngine.tick(enemy, m => void log.push(m));
        }
        log.push(`final player=${player.stats.hp} enemy=${enemy.stats.hp}`);
        return log;
    }

    it('replays the identical encounter from the same seed', () => {
        const a = runEncounter();
        const b = runEncounter();
        expect(a).toEqual(b);
        expect(a.length).toBeGreaterThan(10);
        expect(a[a.length - 1]).toMatch(/^final /);
    });

    it('pins the golden outcome (bump deliberately on balance changes)', () => {
        const log = runEncounter();
        // If this fails after an intended damage/status/accuracy change,
        // review the log diff and update the constant — that IS the review.
        expect(hashLog(log)).toBe(GOLDEN_LOG_HASH);
    });
});
