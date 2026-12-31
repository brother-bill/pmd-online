import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { FloorWaitService, type FloorWait } from '../services/floor-wait/floor-wait.service';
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
 *
 * Whoever leaves before the team has the waiting screen meanwhile
 * (`FloorWaitWatch`, owner 2026-12-31).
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
    leaveFloorByStairs(fell?: boolean): Promise<void>;
    clearStairsVote(): void;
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
    /** What this player's waiting screen says, and everything it ever said. */
    screen: FloorWaitService;
    shown: (FloorWait | null)[];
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
        const stopped = Promise.all(players.map(({ client }) => client.stop()));
        // An engine off the board sleeps between its idle turns: let it wake.
        await vi.advanceTimersByTimeAsync(1_000);
        await stopped;
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    function join(id: string, ids: string[]): Player {
        const screen = new FloorWaitService();
        const player = { screen, shown: [], advances: 0, upTo: 3, next: null } as unknown as Player;
        const show = screen.show.bind(screen);
        vi.spyOn(screen, 'show').mockImplementation(wait => {
            player.shown.push(wait);
            show(wait);
        });
        const client = coopClient(net, id, ids.find(other => other !== id)!, round => {
            const { next } = player;
            player.next = null;
            return next ?? (round < player.upTo ? { type: 'wait' } : null);
        }, { spawns: ALL_SPAWNS.filter(spawn => ids.includes(spawn.peerId)), fight: FIGHT });
        client.session.presence = ids.filter(other => other !== id).map(other => Object.assign(dungeonPresence(other, 1), { name: other }));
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
            floorWaitScreen: screen,
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            inBossArena: () => false,
            unfinishedFloorMissions: () => [],
            // The advance as far as this floor sees it: it fades out, still
            // up and in sync, and then `cleanupTurnSystem` takes it down.
            performFloorAdvance: async () => {
                player.advances++;
                await new Promise(resolve => setTimeout(resolve, BALANCE.floorEntryFadeOutMs));
                scene.clearStairsVote();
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
            void scene.leaveFloorByStairs(true);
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

    describe('the waiting screen', () => {
        const FELL = 'pitfall';
        const nameOf = (player: Player) => player.client.session.selfId;

        describe.each([[2], [3]])('%i players', size => {
            it.each([
                ['the floor host falls', 0, PITFALL, FELL],
                ['a guest falls', 1, PITFALL, FELL],
                ['the floor host takes the stairs', 0, STAIRS, 'stairs'],
                ['a guest takes the stairs', 1, STAIRS, 'stairs'],
            ])('%s first: up for them alone until the next floor, with who is left and the vote\'s clock', async (_, at, tile, way) => {
                await party(size);
                const first = players[at];
                const others = players.filter(player => player !== first);
                stepOnto(first, tile);
                await pass(200);
                expect(first.screen.wait()).toEqual({ way, names: others.map(nameOf), choosing: [], seconds: 10 });
                await pass(3_000);
                expect(first.screen.wait()?.seconds).toBe(7);

                // Through the fade too: the old floor never shows again.
                await pass(BALANCE.stairsVoteMs - 3_200);
                expect(first.advances).toBe(1);
                expect(first.screen.wait()).not.toBeNull();
                await pass(BALANCE.floorEntryFadeOutMs + 100);
                expect(first.screen.wait()).toBeNull();
                expect(others.flatMap(({ shown }) => shown)).toEqual([]);
            });

            it.each([['the floor host', 0], ['a guest', 1]])('%s falls last: never up for them', async (_, at) => {
                await party(size);
                const last = players[at];
                for (const player of players) if (player !== last) stepOnto(player, PITFALL);
                await pass(200);
                stepOnto(last, PITFALL);
                await pass(1_000);
                expect(last.advances).toBe(1);
                expect(last.shown).toEqual([]);
                expect(players.map(({ screen }) => screen.wait())).toEqual(players.map(() => null));
            });
        });

        it('names only who is still up there', async () => {
            await party(3);
            const [host, guest, third] = players;
            stepOnto(host, PITFALL);
            await pass(200);
            stepOnto(guest, PITFALL);
            await pass(400);
            expect(host.screen.wait()?.names).toEqual([nameOf(third)]);
            expect(guest.screen.wait()?.names).toEqual([nameOf(third)]);
        });

        it('goes when the last teammate leaves, and comes back with one who returns', async () => {
            await party(2);
            const [host] = players;
            stepOnto(host, PITFALL);
            await pass(200);
            const { session } = host.client;
            const there = session.presence;
            session.presence = [];
            await pass(400);
            expect(host.screen.wait()).toBeNull();
            session.presence = there;
            await pass(400);
            expect(host.screen.wait()).not.toBeNull();
        });

        it('goes when the player is put back on the floor', async () => {
            await party(2);
            const [host] = players;
            stepOnto(host, PITFALL);
            await pass(200);
            host.scene.clearStairsVote();
            expect(host.screen.wait()).toBeNull();
            await pass(1_000);
            expect(host.screen.wait()).toBeNull();
        });

        it('is never up with nobody else on the floor', async () => {
            await party(2);
            const [host] = players;
            host.client.session.presence = [];
            stepOnto(host, PITFALL);
            await pass(1_000);
            expect(host.advances).toBe(1);
            expect(host.shown).toEqual([]);
        });

        it('does not wait for a teammate who fainted: they come along at once', async () => {
            await party(3);
            const [host, guest, third] = players;
            const { session } = host.client;
            session.presence = session.presence.map(peer => (peer.peerId === nameOf(guest) ? { ...peer, hp: 0 } : peer));
            stepOnto(host, PITFALL);
            await pass(200);
            expect(host.screen.wait()?.names).toEqual([nameOf(third)]);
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
