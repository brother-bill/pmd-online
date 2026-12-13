import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Combat replay golden (doc 11 §3.2): a scripted, seeded encounter whose
 * full outcome log is pinned as a committed JSON fixture
 * (src/testing/goldens/). Any change to damage math, status procs, or
 * accuracy shows up here as a reviewable data diff — regenerate with
 * `pnpm test:goldens:update` when a balance change is intended.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined> } }).process;
// From this file, not the working directory: a run started anywhere but the
// app root (an IDE's vitest, a script one level up) read — or under
// UPDATE_GOLDENS, wrote — a path that is not this golden.
const GOLDEN_PATH = join(import.meta.dirname, '../../../../../testing/goldens/combat-replay.golden.json');
// The same encounter with the leader's move at rank 5 (doc 87 §3, MR-3).
const RANK5_GOLDEN_PATH = join(import.meta.dirname, '../../../../../testing/goldens/combat-replay.rank5.golden.json');
const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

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

/** What a variant of the encounter changes. Absent: the original encounter, exactly. */
interface EncounterOptions {
    /** The leader's move; Tackle by default. */
    playerMove?: string;
    /** `DungeonEntity.moveRanks` for each side; none by default. */
    playerRanks?: Record<string, number>;
    enemyRanks?: Record<string, number>;
}

describe('combat replay golden (doc 11 §3)', () => {
    function runEncounter(options: EncounterOptions = {}): string[] {
        seedGameplayRng(0xc0ffee);
        const statusEngine = new StatusEngine();
        const player = makeEntity('player', 'Pikachu', 1, true);
        const enemy = makeEntity('enemy-0', 'Rattata', 2, false);
        const playerMove = options.playerMove ?? 'Tackle';
        player.moves = [playerMove];
        if (options.playerRanks) player.moveRanks = options.playerRanks;
        if (options.enemyRanks) enemy.moveRanks = options.enemyRanks;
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
            addMessage: pushLog(log),
            removeEntity: () => undefined,
            applyStatusToEntity: (target, status: StatusType) =>
                statusEngine.apply(target, status, pushLog(log)),
            notifyEntityDamaged: (target, moveType) =>
                statusEngine.onDamaged(target, pushLog(log), moveType),
        };

        // 30 alternating rounds (or until someone drops)
        for (let round = 0; round < 30; round++) {
            const attacker = round % 2 === 0 ? player : enemy;
            const defender = round % 2 === 0 ? enemy : player;
            if (attacker.stats.hp <= 0 || defender.stats.hp <= 0) break;
            const results = CombatResolver.resolve(
                attacker,
                { type: 'attack', moveName: attacker === player ? playerMove : 'Tackle' },
                context,
            );
            log.push(`round=${round} damage=${results[0]?.damage ?? -1}`);
            statusEngine.tick(player, pushLog(log));
            statusEngine.tick(enemy, pushLog(log));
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

    it('pins the golden outcome (regenerate via pnpm test:goldens:update)', () => {
        const log = runEncounter();
        if (UPDATE_GOLDENS) {
            writeFileSync(GOLDEN_PATH, JSON.stringify(log, null, 2) + '\n');
            return;
        }
        // If this fails after an intended damage/status/accuracy change,
        // review the fixture diff and commit it — that IS the review.
        const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as string[];
        expect(log).toEqual(golden);
    });

    /**
     * The leader's Stone Edge at rank 5 (doc 87 §3): 100 power → 110 and
     * accuracy 80 → 84. The wild Rattata carries a rank-5 record of its own,
     * which a wild body never reads (§4), so its Tackle is today's. A rank
     * makes no draw of its own, so a change here is a change in the numbers
     * a strike reads, never in the stream.
     */
    describe('at rank 5 (doc 87 §3)', () => {
        const RANK5: EncounterOptions = {
            playerMove: 'Stone Edge',
            playerRanks: { stoneedge: 5 },
            enemyRanks: { tackle: 5 },
        };

        it('differs from the same encounter at rank 1, so the rank is what it pins', () => {
            const ranked = runEncounter(RANK5);
            expect(ranked).toEqual(runEncounter(RANK5));
            expect(ranked).not.toEqual(runEncounter({ playerMove: 'Stone Edge' }));
            // The wild side's record is read as rank 1.
            expect(runEncounter({ enemyRanks: { tackle: 5 } })).toEqual(runEncounter());
        });

        it('pins the golden outcome (regenerate via pnpm test:goldens:update)', () => {
            const log = runEncounter(RANK5);
            if (UPDATE_GOLDENS) {
                writeFileSync(RANK5_GOLDEN_PATH, JSON.stringify(log, null, 2) + '\n');
                return;
            }
            const golden = JSON.parse(readFileSync(RANK5_GOLDEN_PATH, 'utf8')) as string[];
            expect(log).toEqual(golden);
        });
    });
});
