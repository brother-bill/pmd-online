vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { MockInstance } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { TurnEngine } from '../../dungeon/lib/turn-system/turn-engine';
import { EntityGrid } from '../../dungeon/lib/turn-system/entity-grid';
import { PlayerEntityAdapter } from '../../dungeon/lib/turn-system/player-entity-adapter';
import type { EntityAction, EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import { DungeonActionService } from '../../dungeon/services/dungeon-action.service';
import type { FloorSyncService } from './floor-sync.service';
import { FakeNet, type LinkedSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { runUnstuck, type UnstuckReport } from '../../dungeon/lib/turn-system/unstuck';

/**
 * The buffered action in co-op (owner, 2026-10-06, after ticket #1568).
 *
 * The owner's softlock "looked tied to an action buffered for the next
 * round, with menus still usable and every action outside the menu dead".
 * #673's harness (coop-round-desync.spec.ts) answered every prompt through a
 * fake player and never touched the buffer. This one puts the REAL
 * `PlayerEntityAdapter` and `DungeonActionService` on both clients, so a menu
 * pick made while the round resolves is parked exactly where the game parks
 * it, and drives the six cases the ticket named:
 *
 *  (a) the round arrives                 (d) the turn timer expires
 *  (b) the item is used up / target down (e) the host changes
 *  (c) a status skip eats the turn       (f) a resync lands
 *
 * Every case ends on the invariant the owner lost: the buffered action
 * either ran or was dropped with a combat-log line, never both and never
 * neither, and the player whose gate is open is standing at an open prompt
 * with input unlocked.
 *
 * Only the WALKER is faked (`DungeonPlayer`, which needs Phaser): it plays a
 * swing as one fake animation that completes on the next timer tick, and
 * keeps the two locks the real one does — `turnLocked` and the swing lock.
 */

/**
 * A turn loop that spins without yielding to a timer exhausts the worker's
 * heap long before any assertion runs (it did, once, in this file's
 * making). Each engine counts its own loop iterations and stops itself past
 * a bound no case comes near, so a spin fails here, by name.
 */
const runaway: string[] = [];
const LOOP_BOUND = 20_000;
const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
];
/** In combat range of both spawns, so the round gates on both players. */
const FIGHT = { enemyId: 'enemy-0', pos: { x: 7, y: 5 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };

/** `DungeonPlayer`'s surface the adapter touches, with its two input locks. */
function fakeWalker() {
    const walker = {
        turnLocked: true,
        /** The swing lock (`DungeonPlayer.isAttacking`). */
        swinging: false,
        currentGridPosition: { x: 1, y: 1 },
        direction: 'down' as const,
        isRunHeld: false,
        defaultMoveName: 'Tackle',
        sprite: undefined,
        onTurnActionDecided: undefined as ((action: EntityAction) => void) | undefined,
        onTurnActionComplete: undefined as ((action: EntityAction) => void) | undefined,
        /** The sleep pose (`updateStatusIndicator` sets it on every status change). */
        setAsleep: vi.fn(),
        useMove: vi.fn(() => {
            walker.swinging = true;
            // The swing's animation ends on the next tick, like a real one.
            setTimeout(() => {
                if (!walker.swinging) return;
                walker.swinging = false;
                walker.onTurnActionComplete?.({ type: 'attack' });
            }, 0);
        }),
        releaseStaleActionLock: vi.fn(() => {
            const was = walker.swinging;
            walker.swinging = false;
            return was;
        }),
        face: vi.fn(),
        remainingStepDurationMs: () => 0,
        getAttackHitDelayMs: () => 0,
        getAttackAnimMs: () => 0,
        /**
         * A key press at the prompt, the way the walker reports one: decided,
         * then complete at once — nothing here animates (`spendTurnHolding`
         * fires the pair the same way).
         */
        press(action: EntityAction): boolean {
            if (walker.turnLocked || walker.swinging || !walker.onTurnActionDecided) return false;
            walker.onTurnActionDecided(action);
            walker.onTurnActionComplete?.(action);
            return true;
        },
    };
    return walker;
}

interface BufferClient {
    id: string;
    session: LinkedSession;
    sync: FloorSyncService;
    engine: TurnEngine;
    adapter: PlayerEntityAdapter;
    actions: DungeonActionService;
    walker: ReturnType<typeof fakeWalker>;
    bag: { itemKey: string; count: number }[];
    log: LogLine[];
    /** Actions this client's engine committed (the turn spent on them). */
    committed: EntityAction[];
    tickErrors: unknown[];
    desyncs: string[];
    resyncs: boolean[];
    /** A local hold on the gate, the way `bossReadersActive` holds one. */
    hold: (held: boolean) => void;
    ticks: () => number;
    /** Open prompt, input unlocked, no swing lock: the player can act. */
    canAct: () => boolean;
    stop: () => Promise<void>;
}

function bufferClient(net: FakeNet, id: string, partner: string): BufferClient {
    const { session, sync } = net.client(id);
    session.presence = [dungeonPresence(partner, 1)];
    sync.startFloor(1);
    sync.seedExpectedPeers(SPAWNS);
    sync.seedFloorEnemies([FIGHT]);

    let active = true;
    let turns = 0;
    let phases = 0;
    const bag: { itemKey: string; count: number }[] = [];
    const log: LogLine[] = [];
    const store = {
        dungeonActive: () => active,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => bag,
        removeFromInventory: vi.fn((itemKey: string) => {
            const slot = bag.find(item => item.itemKey === itemKey);
            if (slot) slot.count -= 1;
        }),
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: () => undefined,
        setPhase: () => {
            if (++phases > LOOP_BOUND) {
                phases = -1e9;
                runaway.push(`${id}: ${JSON.stringify(log.slice(-3))} committed=${committed.length} prompt=${adapter.promptOpen} buffered=${JSON.stringify(actions.buffered())} gate=${sync.myTurn()}`);
                active = false;
            }
        },
        addMessage: vi.fn((key: string | LogLine, params?: LogLine['params']) =>
            void log.push(typeof key === 'string' ? { key, ...(params ? { params } : {}) } : key)),
    };
    const actions = new DungeonActionService();
    const walker = fakeWalker();
    const adapter = new PlayerEntityAdapter(walker as never, 'Pikachu', '0025', 10, actions);
    adapter.statuses = [];
    const engine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never,
        adapter,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    // The item effect itself is not under test: the harness only needs to
    // know the turn was spent on it.
    vi.spyOn(engine['itemHandler'], 'useItem').mockResolvedValue(true);

    // ── DungeonScene's wiring (dungeon.scene.ts, the `session.isActive()` block) ──
    const committed: EntityAction[] = [];
    const tickErrors: unknown[] = [];
    // The hold parks the gate's wake as well as the gate, exactly as the
    // scene's `externalTurnGateOpened` awaits `waitForBossReaders` — a gate
    // that is closed while its wake has already resolved is a hot loop.
    let held = false;
    let release: (() => void) | undefined;
    engine.externalTurnGate = () => sync.myTurn() && !held;
    engine.externalTurnGateOpened = async () => {
        await sync.whenMyTurn();
        if (held) await new Promise<void>(resolve => { release = resolve; });
    };
    engine.onPlayerActionCommitted = action => {
        committed.push(action);
        // The host only counts spends; every kind spends one (the scene
        // mirrors items as a wait, attacks as a strike).
        sync.submitIntent({ kind: 'wait', spd: adapter.stats.travelSpeed ?? 1 });
    };
    engine.puppetEnemyPhase = () => !sync.isHosting();
    engine.mpRoundMode = () => true;
    engine.mpStepAges = to => sync.ownStepAges(to, adapter.stats.travelSpeed ?? 1);
    sync.onReplayPending = () => { adapter.tickIdleWait(); };
    sync.onRoundAdvanced = (round, ages) =>
        engine.requestExternalTick(round, ages).catch(error => {
            if (active) {
                tickErrors.push(error);
                throw error;
            }
        });
    sync.onRoundRebased = round => engine.rebaseExternalRound(round);
    engine.rebaseExternalRound(sync.round());
    sync.engineDiagnostics = () => engine.roundDiagnostics();
    const desyncs: string[] = [];
    const resyncs: boolean[] = [];
    // `DungeonScene.recoverFromDesync`: the first desync on a floor resyncs,
    // any later one offers the rejoin instead (and leaves the floor paused).
    sync.onDesync = reason => {
        desyncs.push(reason);
        adapter.tickIdleWait();
        if (engine.isHalted() || desyncs.length > 1) return;
        void sync.resync().then(healed => void resyncs.push(healed));
    };

    const run = engine.run();
    return {
        id, session, sync, engine, adapter, actions, walker, bag, log, committed, tickErrors, desyncs, resyncs,
        hold: next => {
            held = next;
            if (!next) {
                release?.();
                release = undefined;
            }
        },
        ticks: () => turns,
        canAct: () => adapter.promptOpen && !walker.turnLocked && !walker.swinging,
        stop: async () => {
            active = false;
            sync.stopFloor();
            engine.halt();
            await run;
        },
    };
}

describe('a buffered action in co-op either runs or is dropped, and never locks input (ticket 2026-10-06)', () => {
    let net: FakeNet;
    let clients: BufferClient[];
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
        vi.useFakeTimers();
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        net = new FakeNet();
        clients = [];
        runaway.length = 0;
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
        consoleError.mockRestore();
        expect(runaway).toEqual([]);
    });

    async function settle(passes = 4): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    /** Both clients standing at their first prompt, the host hosting. */
    async function pair() {
        const host = bufferClient(net, HOST, GUEST);
        const guest = bufferClient(net, GUEST, HOST);
        clients.push(host, guest);
        await settle();
        expect(host.sync.isHosting()).toBe(true);
        expect(host.canAct()).toBe(true);
        expect(guest.canAct()).toBe(true);
        return { host, guest };
    }

    /**
     * The guest acts, so its allowance for the round is spent and its prompt
     * closes on the gate; THEN it picks `pick` from a menu. That is the
     * buffer: the pick parks for the next round's prompt.
     */
    async function guestBuffers(guest: BufferClient, pick: EntityAction): Promise<void> {
        expect(guest.walker.press({ type: 'wait' })).toBe(true);
        await settle(1);
        expect(guest.sync.myTurn()).toBe(false);
        expect(guest.adapter.promptOpen).toBe(false);
        guest.actions.submitAction(pick);
        expect(guest.actions.buffered()).toEqual(pick);
    }

    /** The two things the owner lost, asserted after every case. */
    function expectHealthy(host: BufferClient, guest: BufferClient): void {
        expect(host.tickErrors).toEqual([]);
        expect(guest.tickErrors).toEqual([]);
        expect(guest.sync.round()).toBe(host.sync.round());
        expect(host.ticks()).toBe(host.sync.round());
        expect(guest.ticks()).toBe(guest.sync.round());
        expect(guest.actions.buffered()).toBeNull();
        for (const client of [host, guest]) {
            if (client.sync.myTurn()) expect(client.canAct()).toBe(true);
        }
    }

    const dropped = (client: BufferClient) => client.log.filter(line => line.key.startsWith('dungeon.log.buffer.'));

    it('(a) the round arrives: the buffered move runs as the next round’s action, once', async () => {
        const { host, guest } = await pair();
        await guestBuffers(guest, { type: 'attack', moveName: 'Tackle' });
        expect(guest.walker.turnLocked).toBe(true);

        // The host acts, the round completes, the guest's next prompt opens
        // and takes the buffered move.
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(guest.walker.useMove).toHaveBeenCalledWith('Tackle');
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expect(dropped(guest)).toEqual([]);

        // …and it spent the guest's turn for round 2, so round 2 completes
        // as soon as the host acts too, and the guest is at a prompt again.
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(host.sync.round()).toBe(2);
        expectHealthy(host, guest);
    });

    it('(b) the buffered item is gone by its prompt: dropped with a line, turn NOT spent', async () => {
        const { host, guest } = await pair();
        guest.bag.push({ itemKey: 'apple', count: 1 });
        await guestBuffers(guest, { type: 'useItem', itemKey: 'apple' });
        // Eaten some other way before the round opened (a thief, a throw).
        guest.bag[0].count = 0;

        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(guest.committed.filter(action => action.type === 'useItem')).toEqual([]);
        expect(dropped(guest)).toEqual([
            expect.objectContaining({ key: 'dungeon.log.buffer.dropped-item' }),
        ]);
        // The turn was not spent: the guest is at an open prompt for round 2.
        expect(guest.canAct()).toBe(true);
        expectHealthy(host, guest);
    });

    it('(b) …and an attack whose target died first still swings: a move is aimed at a tile', async () => {
        const { host, guest } = await pair();
        await guestBuffers(guest, { type: 'attack', moveName: 'Tackle' });
        // The only enemy falls before the round completes. Nobody is engaged
        // any more, so the guest's gate opens at once — free roam — and the
        // buffered move runs there and then, into an empty tile.
        host.sync.reportEnemyDefeated('enemy-0');
        await settle();
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expect(dropped(guest)).toEqual([]);
        expect(guest.actions.buffered()).toBeNull();
        expect(guest.canAct()).toBe(true);
        expect(host.canAct()).toBe(true);
    });

    it('(c) a status skip eats the round it was buffered for: it runs at the first prompt after', async () => {
        const { host, guest } = await pair();
        await guestBuffers(guest, { type: 'attack', moveName: 'Tackle' });
        guest.adapter.statuses!.push({ type: 'sleep', turnsLeft: 2 } as EntityStatus);

        for (let round = 0; round < 4; round++) {
            host.walker.press({ type: 'wait' });
            await settle();
        }
        expect(guest.adapter.statuses).toEqual([]);
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expect(dropped(guest)).toEqual([]);
        expectHealthy(host, guest);
    });

    it('(d) the turn timer runs out with it still buffered: the round moves on, then it runs', async () => {
        const { host, guest } = await pair();
        // Round 1: the guest acts, then is held off its next prompt (a
        // cutscene reader, the way `bossReadersActive` holds it).
        expect(guest.walker.press({ type: 'wait' })).toBe(true);
        guest.hold(true);
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(host.sync.round()).toBe(1);
        // Round 2 waits on the guest, whose gate is open on the floor but
        // held here — so it picks from the menu, and the pick is buffered.
        expect(guest.sync.myTurn()).toBe(true);
        expect(guest.adapter.promptOpen).toBe(false);
        guest.actions.submitAction({ type: 'attack', moveName: 'Tackle' });
        expect(guest.actions.buffered()).not.toBeNull();
        expect(host.walker.press({ type: 'wait' })).toBe(true);

        // The host's turn clock runs out on the guest and waits it.
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs + 1_000);
        await settle();
        expect(host.sync.round()).toBe(2);
        // Still buffered: the auto-wait spent round 2, not the guest's pick.
        expect(guest.actions.buffered()).not.toBeNull();
        expect(guest.committed.filter(action => action.type === 'attack')).toEqual([]);

        // Released: round 3's prompt takes it.
        guest.hold(false);
        await settle();
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(host.sync.round()).toBe(3);
        expectHealthy(host, guest);
    });

    it('(e) the host changes: the buffered move runs on the new host’s floor', async () => {
        const { host, guest } = await pair();
        await guestBuffers(guest, { type: 'attack', moveName: 'Tackle' });

        // The host leaves; the guest claims the floor from its own stream.
        await host.stop();
        clients.splice(clients.indexOf(host), 1);
        guest.session.presence = [];
        guest.sync.reevaluateHost();
        await settle();
        expect(guest.sync.isHosting()).toBe(true);
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expect(guest.actions.buffered()).toBeNull();
        expect(guest.canAct()).toBe(true);
    });

    it('(f) a resync lands while it is buffered: it survives the heal and runs', async () => {
        const { host, guest } = await pair();
        await guestBuffers(guest, { type: 'attack', moveName: 'Tackle' });

        guest.sync['failDesync']('scene-replay', 'forged for the spec');
        await settle();
        expect(guest.resyncs).toEqual([true]);
        expect(guest.actions.buffered()).not.toBeNull();

        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(guest.committed.filter(action => action.type === 'attack')).toHaveLength(1);
        expectHealthy(host, guest);
    });
});

/**
 * Unstuck against the same two real clients (co-op ticket 2026-10-06), wired
 * the way `DungeonScene.runUnstuck` wires it. Every case also checks what it
 * must never do: spend a turn (nothing committed), skip an enemy turn (one
 * world tick per round, the round unchanged unless the floor moved on by
 * itself), or move the character.
 */
describe('Unstuck on a live co-op floor (ticket 2026-10-06)', () => {
    let net: FakeNet;
    let clients: BufferClient[];
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
        vi.useFakeTimers();
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        net = new FakeNet();
        clients = [];
        runaway.length = 0;
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
        consoleError.mockRestore();
        expect(runaway).toEqual([]);
    });

    async function settle(passes = 4): Promise<void> {
        for (let pass = 0; pass < passes; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.turnGateWakeBoundMs + 400);
        }
        net.flush();
    }

    async function pair() {
        const host = bufferClient(net, HOST, GUEST);
        const guest = bufferClient(net, GUEST, HOST);
        clients.push(host, guest);
        await settle();
        return { host, guest };
    }

    /** `DungeonScene.runUnstuck`, against a harness client. */
    async function unstuck(client: BufferClient): Promise<UnstuckReport> {
        const run = runUnstuck({
            leader: {
                dropBufferedAction: () => client.actions.clearBuffered(),
                releaseInputLocks: () => client.adapter.releaseInputLocks(),
                get promptOpen() {
                    return client.adapter.promptOpen;
                },
                buffered: () => client.actions.buffered(),
            },
            engine: client.engine,
            floor: {
                selfId: client.id,
                roundDiagnostics: () => client.sync.roundDiagnostics(),
                reopenTurnGate: () => client.sync.reopenTurnGate(),
                resync: () => client.sync.resync(),
                names: ids => ids.join(', '),
            },
            shore: { way: () => ({ kind: 'unasked' }), come: () => false },
            settle: () => new Promise(resolve => setTimeout(resolve, BALANCE.unstuckSettleMs)),
        });
        for (let pass = 0; pass < 6; pass++) {
            net.flush();
            await vi.advanceTimersByTimeAsync(BALANCE.unstuckSettleMs);
        }
        return run;
    }

    /** What Unstuck may never change on its own. */
    function snapshot(client: BufferClient) {
        return {
            round: client.sync.round(),
            ticks: client.ticks(),
            committed: client.committed.length,
            position: client.adapter.position,
        };
    }

    it('a pick buffered while the round waits on a teammate: cleared, and nothing else moves', async () => {
        const { host, guest } = await pair();
        expect(guest.walker.press({ type: 'wait' })).toBe(true);
        await settle(1);
        guest.actions.submitAction({ type: 'attack', moveName: 'Tackle' });
        const before = snapshot(guest);

        const report = await unstuck(guest);
        expect(report.outcome).toBe('waiting');
        expect(report.line!.key).toBe('dungeon.log.unstuck.with-cleared');
        expect(report.detail).toContain('buf=attack:Tackle');
        expect(report.detail).toContain('gate=closed');
        expect(guest.actions.buffered()).toBeNull();
        expect(guest.resyncs).toEqual([]);
        expect(snapshot(guest)).toEqual(before);

        // The round still completes the ordinary way, with one tick each.
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(guest.sync.round()).toBe(before.round + 1);
        expect(guest.ticks()).toBe(guest.sync.round());
        expect(guest.committed).toHaveLength(before.committed);
        expect(guest.canAct()).toBe(true);
    });

    it('step 1: a prompt something else locked is unlocked, and the turn is not spent', async () => {
        const { guest } = await pair();
        // A cutscene outro (a teammate's kill) locks the walker mid-prompt.
        guest.walker.turnLocked = true;
        expect(guest.canAct()).toBe(false);
        const before = snapshot(guest);
        const report = await unstuck(guest);
        expect(report.outcome).toBe('released');
        expect(guest.canAct()).toBe(true);
        expect(snapshot(guest)).toEqual(before);
    });

    it('step 2: an action the host already ordered no longer holds the gate shut', async () => {
        const { host, guest } = await pair();
        expect(guest.walker.press({ type: 'wait' })).toBe(true);
        expect(host.walker.press({ type: 'wait' })).toBe(true);
        await settle();
        expect(guest.canAct()).toBe(true);
        // The stale copy of an ordered spend the #1568 report suspected: the
        // host's watermark is past it, yet the guest still counts it.
        const seen = guest.sync.roundDiagnostics()!;
        const watermark = guest.sync['state']!.intentSeen![GUEST];
        expect(watermark).toBeGreaterThan(0);
        guest.sync['pendingSpends'].push(watermark);
        guest.sync['refreshRoundSignals']();
        guest.adapter.tickIdleWait();
        await settle(1);
        expect(guest.sync.myTurn()).toBe(false);
        expect(guest.adapter.promptOpen).toBe(false);
        const before = snapshot(guest);

        const report = await unstuck(guest);
        expect(report.outcome).toBe('gate');
        expect(report.line).toEqual({ key: 'dungeon.log.unstuck.gate', params: { round: seen.round + 1 } });
        expect(guest.canAct()).toBe(true);
        expect(guest.resyncs).toEqual([]);
        expect(snapshot(guest)).toEqual(before);
    });

    it('step 3: a floor left desynced (its own resync failed) is healed by the resync', async () => {
        const { host, guest } = await pair();
        const answer = host.session.onSnapshotRequest;
        host.session.onSnapshotRequest = undefined;
        guest.sync['failDesync']('scene-replay', 'forged for the spec');
        await vi.advanceTimersByTimeAsync(BALANCE.floorResyncTimeoutMs + 100);
        net.flush();
        expect(guest.resyncs).toEqual([false]);
        expect(guest.sync.desync()).toContain('did not arrive in time');
        host.session.onSnapshotRequest = answer;

        const report = await unstuck(guest);
        expect(report.outcome).toBe('resynced');
        expect(report.detail).toContain('desync');
        expect(guest.sync.desync()).toBeNull();
        await settle();
        expect(guest.canAct()).toBe(true);
        expect(guest.sync.roundDiagnostics()?.lastUnstuck ?? null).toBeNull(); // the scene records it, not FloorSync
    });

    it('step 3 refuses while a round is still playing out: no resync can drop a hit on us', async () => {
        const { host, guest } = await pair();
        expect(guest.walker.press({ type: 'wait' })).toBe(true);
        await settle(1);
        // Hold the guest's next world tick back: the round's scene effect
        // has not finished, so FloorSync holds its events behind it.
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const tick = guest.sync.onRoundAdvanced!;
        guest.sync.onRoundAdvanced = (round, ages) => held.then(() => tick(round, ages));
        try {
            expect(host.walker.press({ type: 'wait' })).toBe(true);
            await settle(1);
            expect(guest.sync.round()).toBe(1);
            expect(guest.engine.roundDiagnostics().lastProcessedRound).toBe(0);
            const before = snapshot(guest);
            const report = await unstuck(guest);
            expect(report.outcome).toBe('playing-out');
            expect(report.line).toEqual({ key: 'dungeon.log.unstuck.playing-out', params: { round: 2 } });
            expect(guest.resyncs).toEqual([]);
            expect(guest.sync.desync()).toBeNull();
            expect(snapshot(guest)).toEqual(before);
        } finally {
            release();
            guest.sync.onRoundAdvanced = tick;
        }

        // The round finishes the ordinary way, its tick intact.
        await settle();
        expect(guest.ticks()).toBe(guest.sync.round());
        expect(guest.canAct()).toBe(true);
    });
});

