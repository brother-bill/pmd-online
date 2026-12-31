import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { BALANCE } from '../../../shared/config/balance.config';
import type { GridPosition } from '../../../shared/types/grid';
import type { EntityAction } from '../lib/turn-system/entity-types';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { FakeNet, type LinkedSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, SPAWNS, coopClient } from '../../../../testing/coop-client.harness';

/**
 * One player of a party falls down a Pitfall (in-game report of build
 * 2026.12.27: "it says multiplayer desync"). Real clients on one fake wire,
 * FloorSync and a turn engine each, leaving the floor through the REAL
 * scene's vote (`leaveFloorByStairs`, `leaveWithParty`, `doneWithFloor`).
 *
 * The floor stays up until the party has gone and its picture has faded, so
 * the engine of whoever left it still owes every round that lands until then:
 * - the first to fall waits for the others, who may fight on for ten seconds
 *   (their engine stopped until 2026-12-29);
 * - the last one the vote waits for ends it inside their own step, which also
 *   closes the round (their engine stopped until 2026-12-31, by the stairs
 *   as well as down a Pitfall).
 */

const THIRD = 'ccc-third';
const ALL_SPAWNS = [...SPAWNS, { peerId: THIRD, pos: { x: 7, y: 6 }, roomIndex: 0 }];
const PITFALL: GridPosition = { x: 4, y: 5 };
const STAIRS: GridPosition = { x: 4, y: 6 };
const WIRE_MS = 20;

interface VoteSession {
    onStairsVote?: (payload: { floor: number; secret: number }, from: string) => void;
    onStairsReady?: (payload: { floor: number }, from: string) => void;
}

/** The scene's own methods this spec drives. */
interface SceneUnderTest {
    waitingAtStairs: boolean;
    turnEngine: TurnEngine;
    wireStairsVote(): void;
    leaveFloorByStairs(): Promise<void>;
    doneWithFloor(engine: TurnEngine): boolean;
}

interface EngineInternals {
    tileHandler: { checkTile(entity: unknown, at: GridPosition): unknown; leaveByStairs(): void };
    trapHandler: { applyTrapEffect(): unknown };
    applyPitfall(): boolean;
}

interface Player {
    client: CoopClient;
    scene: SceneUnderTest;
    /** Times this player's floor advanced. */
    advances: number;
    /** The round this player waits up to at every prompt. */
    upTo: number;
    /** What the next prompt answers with, before `upTo` is asked. */
    next: EntityAction | null;
}

describe('a party whose players fall down a Pitfall one by one', () => {
    let net: FakeNet;
    let players: Player[];

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        net = new FakeNet();
        players = [];
    });

    afterEach(async () => {
        for (const { client } of players) await client.stop();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    function join(id: string, ids: string[]): Player {
        const player = { advances: 0, upTo: 3, next: null } as unknown as Player;
        const client = coopClient(net, id, ids.find(other => other !== id)!, round => {
            const { next } = player;
            player.next = null;
            return next ?? (round < player.upTo ? { type: 'wait' } : null);
        }, { spawns: ALL_SPAWNS.filter(spawn => ids.includes(spawn.peerId)), fight: FIGHT });
        client.session.presence = ids.filter(other => other !== id).map(other => dungeonPresence(other, 1));
        const toOthers = (deliver: (session: VoteSession) => void) =>
            net.post(null, id, session => deliver(session as LinkedSession & VoteSession));
        const session = Object.assign(client.session, {
            isActive: () => true,
            updateLocalStatus: vi.fn(),
            proposeStairsVote: (floor: number, secret: number) => toOthers(to => to.onStairsVote?.({ floor, secret }, id)),
            signalStairsReady: (floor: number) => toOthers(to => to.onStairsReady?.({ floor }, id)),
        });
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            scene: { isActive: () => true },
            session,
            floorSync: client.sync,
            turnEngine: client.engine,
            partyVote: {},
            dungeonTurnStore: { floorNumber: () => 1, addMessage: vi.fn() },
            run: { isActive: () => true, isPit: () => false },
            playerAdapter: client.player,
            entityGrid: { remove: vi.fn() },
            stairsVote: null,
            waitingAtStairs: false,
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            inBossArena: () => false,
            unfinishedFloorMissions: () => [],
            // The advance as far as this floor sees it: it fades out, still
            // up and in sync, and then `cleanupTurnSystem` takes it down.
            performFloorAdvance: async () => {
                player.advances++;
                await new Promise(resolve => setTimeout(resolve, BALANCE.floorEntryFadeOutMs));
                client.sync.stopFloor();
                client.engine.halt();
            },
        }) as unknown as SceneUnderTest;
        scene.wireStairsVote();

        const engine = client.engine as unknown as EngineInternals;
        client.engine.mpFloorDone = () => scene.doneWithFloor(client.engine);
        const isAt = (at: GridPosition, tile: GridPosition) => at.x === tile.x && at.y === tile.y;
        vi.spyOn(engine.tileHandler, 'checkTile').mockImplementation((_entity, at) =>
            isAt(at, PITFALL) ? { type: 'trap', trapType: 'pitfall' }
                : isAt(at, STAIRS) ? { type: 'none', stairs: { kind: 'plain', at: { ...STAIRS } } }
                    : { type: 'none' });
        vi.spyOn(engine.trapHandler, 'applyTrapEffect').mockReturnValue({ pitfall: true });
        // FLOOR_ADVANCED, which the scene hears as `leaveFloorByStairs`. The
        // bus is one for the whole process, so each client hears only its own.
        vi.spyOn(engine, 'applyPitfall').mockImplementation(() => {
            void scene.leaveFloorByStairs();
            return true;
        });
        vi.spyOn(engine.tileHandler, 'leaveByStairs').mockImplementation(() => void scene.leaveFloorByStairs());
        return Object.assign(player, { client, scene });
    }

    async function pass(ms: number): Promise<void> {
        for (let passed = 0; passed < ms; passed += WIRE_MS) {
            net.flush();
            await vi.advanceTimersByTimeAsync(WIRE_MS);
        }
    }

    /** A party in a fight, everybody at an open prompt of the fourth round. */
    async function party(size: number): Promise<void> {
        const ids = [HOST, GUEST, THIRD].slice(0, size);
        for (const id of ids) players.push(join(id, ids));
        await pass(2_000);
        expect(players.map(({ client }) => client.sync.round())).toEqual(ids.map(() => 3));
    }

    function wake({ client }: Player): void {
        client.engine['playerAdapter'].tickIdleWait();
    }

    function stepOnto(player: Player, tile: GridPosition): void {
        player.next = { type: 'move', direction: 'left', targetPosition: { ...tile } };
        wake(player);
    }

    const desyncs = () => players.map(({ client }) => client.desyncs);
    const none = () => players.map(() => []);

    describe.each([[2], [3]])('%i players', size => {
        it.each([['the floor host', 0], ['a guest', 1]])('%s falls first: the others fight on, and nobody loses step', async (_, at) => {
            await party(size);
            const faller = players[at];
            stepOnto(faller, PITFALL);
            await pass(200);
            expect(faller.scene.waitingAtStairs).toBe(true);

            for (const player of players) {
                if (player === faller) continue;
                player.upTo = 6;
                wake(player);
            }
            await pass(2_000);
            expect(desyncs()).toEqual(none());
            // The rounds went on without the faller, on every screen.
            expect(players.map(({ client }) => client.sync.round())).toEqual(players.map(() => 6));
            expect(players.map(({ client }) => client.ticks())).toEqual(players.map(() => 6));

            await pass(BALANCE.stairsVoteMs);
            expect(desyncs()).toEqual(none());
            expect(players.map(({ advances }) => advances)).toEqual(players.map(() => 1));
        });

        it.each([
            ['the floor host falls', 0, PITFALL],
            ['a guest falls', 1, PITFALL],
            ['the floor host takes the stairs', 0, STAIRS],
            ['a guest takes the stairs', 1, STAIRS],
        ])('%s last: the round that step closes is played, not refused', async (_, at, tile) => {
            await party(size);
            const last = players[at];
            for (const player of players) if (player !== last) stepOnto(player, PITFALL);
            await pass(200);
            expect(last.advances).toBe(0);

            stepOnto(last, tile);
            await pass(1_000);
            expect(desyncs()).toEqual(none());
            expect(players.map(({ advances }) => advances)).toEqual(players.map(() => 1));
        });
    });

    it('being done with a floor ends with it: the next floor\'s engine takes turns', async () => {
        await party(2);
        const [host, guest] = players;
        stepOnto(host, PITFALL);
        await pass(200);
        stepOnto(guest, PITFALL);
        await pass(60);
        expect(guest.scene.waitingAtStairs).toBe(false);
        expect(guest.scene.doneWithFloor(guest.client.engine), 'still fading out').toBe(true);
        expect(guest.scene.doneWithFloor({} as TurnEngine), 'the floor below').toBe(false);
        await pass(500);
        expect(guest.scene.doneWithFloor(guest.client.engine)).toBe(false);
    });
});
