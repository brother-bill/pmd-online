vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Injector } from '@angular/core';
import { DungeonScene } from '../../dungeon/scenes/dungeon.scene';
import { AppEvents, EventBus } from '../../../shared/events';
import { TurnEngine } from '../../dungeon/lib/turn-system/turn-engine';
import type { PlayerStrike } from '../../dungeon/lib/turn-system/turn-engine';
import { EntityGrid } from '../../dungeon/lib/turn-system/entity-grid';
import { createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityAction } from '../../dungeon/lib/turn-system/entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import type { FloorEvent, FloorEventBody, IntentEnvelope } from '../lib/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import { SILENT_MP_EVENT_LOG } from '../../../../testing/mp-event-log.fake';

/**
 * Doc 51 §1: "when I use a move, it seems to lag behind about half a second"
 * — a non-host's dead time after its own swing. Three causes, one spec each:
 *
 *  1. the engine POLLED its closed turn gate every 250ms, so the host's
 *     reply waited for the next quarter second before input reopened;
 *  2. the attack intent left only after the WHOLE swing, so the round trip
 *     started when the animation ended instead of running under it;
 *  3. the damage and KO reported from inside the strike went out BEFORE the
 *     attack they belong to (lower seqs), and the host's own damage reached
 *     its peers only in the round-end HP diff.
 *
 * The real run loop, the real FloorSyncService and the scene's real
 * `mirrorStrikeToParty`; only sprites, the transport and the clock are fake.
 */

const HOST = 'aaa-host';
const GUEST = 'mmm-guest';
/** When the swing reaches its hit frame, and when its animation settles. */
const HIT_MS = 20;
const SWING_MS = 600;

class FakeSession {
    constructor(readonly selfId: string, public presence: { peerId: string; floor: number;
        location: 'dungeon'; hp: number; maxHp: number }[]) {}
    /** Events this client broadcast (host), in order. */
    sent: FloorEvent[] = [];
    /** Intents this client sent (guest), in order. */
    intentsSent: IntentEnvelope[] = [];
    peers = () => this.presence;
    peersOnFloor = (floor: number) => this.presence.filter(p => p.floor === floor);
    broadcastFloorEvents = (events: FloorEvent[]) => void this.sent.push(...events);
    sendFloorIntent = (envelope: IntentEnvelope) => {
        this.intentsSent.push(envelope);
        return true;
    };
    requestSnapshot = vi.fn();
    sendSnapshot = vi.fn();
    requestFloorHistory = vi.fn();
    sendFloorHistoryPage = vi.fn();
    onSparArenaState = vi.fn();
    onFloorIntent?: unknown;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
}

function floorClient(selfId: string) {
    const other = selfId === HOST ? GUEST : HOST;
    const session = new FakeSession(selfId, [
        { peerId: other, floor: 1, location: 'dungeon', hp: 20, maxHp: 20 },
    ]);
    const sync = Injector.create({
        providers: [FloorSyncService, SILENT_MP_EVENT_LOG, { provide: PartySessionService, useValue: session }],
    }).get(FloorSyncService);
    sync.startFloor(1);
    sync.seedExpectedPeers([
        { peerId: HOST, pos: { x: 1, y: 1 }, roomIndex: 0 },
        { peerId: GUEST, pos: { x: 1, y: 2 }, roomIndex: 0 },
    ]);
    let seq = 0;
    /** One ordered event from the host, as the guest receives it. */
    const fromHost = (body: FloorEventBody) =>
        session.onFloorEvent!({ seq: ++seq, floor: 1, body }, HOST);
    return { session, sync, fromHost };
}

function entity(id: string, isPlayer: boolean): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName: 'Spearow', pokemonId: '0021',
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: { ...createEntityStats('Spearow', 10), hp: 1000, maxHp: 1000 },
        moves: ['Tackle'],
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    };
}

/**
 * The run loop on a co-op floor, wired to `sync` exactly as
 * `DungeonScene` wires it. `actions` are the prompts' answers, in order;
 * once they run out the prompt stays open until `tickIdleWait` closes it.
 */
function engineOn(sync: FloorSyncService, actions: EntityAction[]) {
    const player = entity('player', true);
    const enemy = entity('enemy-1', false);
    let prompt: ((action: EntityAction) => void) | undefined;
    const prompts = vi.fn(() => {
        const next = actions.shift();
        if (next) return Promise.resolve(next);
        return new Promise<EntityAction>(resolve => { prompt = resolve; });
    });
    let swingSettled = false;
    Object.assign(player, {
        setConfusionRedirect: vi.fn(),
        waitForAction: prompts,
        getAttackHitDelayMs: () => HIT_MS,
        getAttackAnimMs: () => SWING_MS,
        executeAction: (action: EntityAction) => {
            if (action.type !== 'attack') return Promise.resolve();
            swingSettled = false;
            return new Promise<void>(resolve => setTimeout(() => {
                swingSettled = true;
                resolve();
            }, SWING_MS));
        },
        tickIdleWait: () => {
            if (!prompt) return false;
            prompt({ type: 'wait', synthetic: true });
            prompt = undefined;
            return true;
        },
        lockInput: () => {
            prompt?.({ type: 'wait', synthetic: true });
            prompt = undefined;
        },
    });
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        dungeonActive: () => true,
        turnNumber: () => 0,
        advanceTurn: vi.fn(),
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        phase: () => 'player',
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => null } as never, player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    // A KO's faint, EXP and removal are not this spec's subject.
    vi.spyOn(engine as unknown as { defeatEntity(): Promise<void> }, 'defeatEntity').mockResolvedValue();
    engine.setEnemies([enemy]);
    engine.localPeerId = () => sync.isHosting() ? HOST : GUEST;
    engine.mpRoundMode = () => true;
    engine.mpSelfEngaged = () => true;
    engine.puppetEnemyPhase = () => !sync.isHosting();

    // ─── DungeonScene's wiring (see its co-op setup) ───
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        session: { isActive: () => true },
        playerAdapter: player,
        floorSync: sync,
        enemies: [enemy],
        lastEnemyHpSync: new Map<string, number>(),
    }) as DungeonScene;
    const sceneMethods = DungeonScene.prototype as unknown as {
        mirrorStrikeToParty(strike: PlayerStrike): void;
        mirrorActionToParty(action: EntityAction): void;
    };
    engine.externalTurnGate = () => sync.myTurn();
    engine.externalTurnGateOpened = () => sync.whenMyTurn();
    engine.onPlayerActionCommitted = action => {
        // The rest of mirrorActionToParty reads scene state this spec does
        // not build; an attack is the case under test.
        if (action.type === 'attack') sceneMethods.mirrorActionToParty.call(scene, action);
        else sync.submitIntent({ kind: 'wait' });
    };
    engine.onPlayerStrikeResolving = () => sync.holdStrikeReports();
    engine.onPlayerStrikeHit = strike => sceneMethods.mirrorStrikeToParty.call(scene, strike);
    sync.onReplayPending = () => void (player as unknown as { tickIdleWait(): boolean }).tickIdleWait();
    // The scene's ENTITY_DAMAGED / ENTITY_DEFEATED handlers, guest side.
    EventBus.on(AppEvents.ENTITY_DAMAGED, data => {
        if (!sync.isHosting() && !data.replicated && data.damage > 0 && data.entityId === enemy.id) {
            sync.reportEnemyDamage(data.entityId, data.damage);
        }
    });
    EventBus.on(AppEvents.ENTITY_DEFEATED, data => {
        if (data.entityId === enemy.id) sync.reportEnemyDefeated(data.entityId, true);
    });

    const run = engine.run();
    return {
        engine, player, enemy, scene, prompts,
        swingSettled: () => swingSettled,
        stop: async () => {
            engine.halt();
            // Let a swing still in flight finish, so the loop can see the halt.
            await vi.advanceTimersByTimeAsync(SWING_MS);
            await run.catch(() => undefined);
            sync.stopFloor();
        },
    };
}

/** Let every promise already resolved run, without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('co-op turn gate and strike wire order (doc 51 §1)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('wakes the engine the moment the host reopens the gate, not on a 250ms poll', async () => {
        const { sync, fromHost } = floorClient(GUEST);
        const fx = engineOn(sync, [{ type: 'wait' }]);
        await settle();
        // Our wait is in flight: the gate is shut and the loop parked on it.
        expect(sync.myTurn()).toBe(false);
        expect(fx.prompts).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(400);
        expect(fx.prompts).toHaveBeenCalledTimes(1);

        fromHost({ kind: 'peerWaited', peerId: GUEST });
        fromHost({ kind: 'roundAdvanced', round: 1 });
        expect(sync.myTurn()).toBe(true);
        await settle();
        // Zero fake milliseconds later: the next prompt is open.
        expect(fx.prompts).toHaveBeenCalledTimes(2);
        await fx.stop();
    });

    it('reopens input on the same wakeup when a replay that closed it finishes', async () => {
        const { sync, fromHost } = floorClient(GUEST);
        const fx = engineOn(sync, []);
        await settle();
        expect(fx.prompts).toHaveBeenCalledTimes(1);

        let finishReplay!: () => void;
        sync.onEnemyActed = () => new Promise<void>(resolve => { finishReplay = resolve; });
        fromHost({ kind: 'enemyActed', enemyId: 'enemy-1', action: 'attack', direction: 'left' });
        // The replay closed the open prompt, and the loop parked on the gate.
        expect(sync.myTurn()).toBe(false);
        await vi.advanceTimersByTimeAsync(400);
        expect(fx.prompts).toHaveBeenCalledTimes(1);
        finishReplay();
        await settle();
        expect(sync.myTurn()).toBe(true);
        expect(fx.prompts).toHaveBeenCalledTimes(2);
        await fx.stop();
    });

    it('sends the attack at its hit frame, then its damage and KO, and reopens before the swing ends', async () => {
        const { session, sync, fromHost } = floorClient(GUEST);
        const fx = engineOn(sync, [{ type: 'attack', direction: 'right' }]);
        fx.enemy.stats.hp = 1;
        await settle();
        expect(session.intentsSent).toEqual([]);

        await vi.advanceTimersByTimeAsync(HIT_MS);
        // The swing is still playing, and the whole strike is already out.
        expect(fx.swingSettled()).toBe(false);
        expect(session.intentsSent.map(sent => sent.intent.kind))
            .toEqual(['attack', 'damageEnemy', 'defeatEnemy']);
        const [attack, damage, ko] = session.intentsSent.map(sent => sent.seq!);
        expect(attack).toBeLessThan(damage);
        expect(damage).toBeLessThan(ko);
        // …carrying the swing's shape, so every observer replays it on the
        // same timeline (doc 51 §2)
        expect(session.intentsSent[0].intent).toMatchObject({
            kind: 'attack', direction: 'right', moveName: 'Tackle', hitDelayMs: HIT_MS, animMs: SWING_MS,
        });
        expect((session.intentsSent[0].intent as { followUp?: boolean }).followUp).toBeUndefined();
        expect(sync.myTurn()).toBe(false);

        // The host's reply lands mid-swing — the round trip ran under it.
        fromHost({ kind: 'peerActed', peerId: GUEST, direction: 'right', moveName: 'Tackle' });
        fromHost({ kind: 'roundAdvanced', round: 1 });
        expect(sync.myTurn()).toBe(true);
        expect(fx.prompts).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(SWING_MS - HIT_MS);
        expect(fx.swingSettled()).toBe(true);
        await settle();
        // No dead time after the swing, and the commit sent no second attack.
        expect(fx.prompts).toHaveBeenCalledTimes(2);
        expect(session.intentsSent.filter(sent => sent.intent.kind === 'attack')).toHaveLength(1);
        await fx.stop();
    });

    it('still spends a turn whose attack was refused before any strike resolved', async () => {
        const { session, sync } = floorClient(GUEST);
        const fx = engineOn(sync, [{ type: 'attack', moveName: 'Tackle', direction: 'right' }]);
        // Sealed: the swing plays, nothing resolves, the turn is still gone.
        fx.player.stats.sealedMoves = ['Tackle'];
        await vi.advanceTimersByTimeAsync(SWING_MS);
        await settle();
        expect(session.intentsSent.map(sent => sent.intent.kind)).toEqual(['attack']);
        expect((session.intentsSent[0].intent as { vfx?: unknown }).vfx).toBeUndefined();
        // The swing still played on our screen, so it plays on theirs
        expect(session.intentsSent[0].intent).toMatchObject({ hitDelayMs: 0, animMs: SWING_MS });
        await fx.stop();
    });

    it('puts the host’s own damage on the wire at its hit frame, not at round end', async () => {
        const { session, sync } = floorClient(HOST);
        expect(sync.isHosting()).toBe(true);
        const fx = engineOn(sync, [{ type: 'attack', direction: 'right' }]);
        const roundCompleted = vi.fn();
        fx.engine.onRoundCompleted = roundCompleted;
        await settle();
        session.sent = [];

        await vi.advanceTimersByTimeAsync(HIT_MS);
        expect(fx.swingSettled()).toBe(false);
        expect(roundCompleted).not.toHaveBeenCalled();
        // A host-combat floor (doc 55 ticket 6): ONE ordered outcome, the
        // hit's HP after it riding the hit, in place of `peerActed` + HP.
        const kinds = session.sent.map(event => event.body.kind);
        expect(kinds).toContain('strikeResolved');
        expect(kinds).not.toContain('peerActed');
        expect(kinds).not.toContain('enemyHpSet');
        expect(fx.enemy.stats.hp).toBeLessThan(1000);
        const resolved = session.sent.find(event => event.body.kind === 'strikeResolved')?.body;
        expect(resolved).toMatchObject({
            kind: 'strikeResolved',
            peerId: HOST,
            moveName: 'Tackle',
            direction: 'right',
            hitDelayMs: HIT_MS,
            animMs: SWING_MS,
            strikes: [{ hits: [{ targetEnemyId: 'enemy-1', hpAfter: fx.enemy.stats.hp }] }],
        });
        await fx.stop();
    });
});
