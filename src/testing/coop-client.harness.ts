import { vi } from 'vitest';
import { TurnEngine } from '../app/features/dungeon/lib/turn-system/turn-engine';
import { EntityGrid } from '../app/features/dungeon/lib/turn-system/entity-grid';
import { createEntityStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { PlayerEntityAdapter } from '../app/features/dungeon/lib/turn-system/player-entity-adapter';
import type { DungeonEntity, EntityAction, EntityStatus } from '../app/features/dungeon/lib/turn-system/entity-types';
import type { FloorSyncService } from '../app/features/multiplayer/services/floor-sync.service';
import { type FakeNet, type LinkedSession, dungeonPresence } from './floor-sync-net.harness';

/**
 * Two real co-op clients on one fake wire, each a FloorSync with a real turn
 * engine wired to it the way `DungeonScene` wires them (turn gate, mirror of
 * committed actions, world ticks, rebase, desync recovery). Shared by
 * coop-round-desync.spec.ts and coop-rejoin-desync.spec.ts; a spec that
 * imports this also mocks 'phaser' (the turn engine reaches it).
 */

export const HOST = 'aaa-host';
export const GUEST = 'bbb-guest';
export const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
];
/** In combat range of both spawns, so the round gates on both players. */
export const FIGHT = { enemyId: 'enemy-0', pos: { x: 7, y: 5 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };

export interface CoopClient {
    id: string;
    session: LinkedSession;
    sync: FloorSyncService;
    engine: TurnEngine;
    player: { statuses: EntityStatus[]; stats: ReturnType<typeof createEntityStats> };
    /** World ticks this client's engine finished. */
    ticks: () => number;
    prompting: () => boolean;
    /** Answer the stand-in leader's open prompt, as a key press does. False when none is open. */
    press: (action: EntityAction) => boolean;
    /** Actions this client's engine committed onto the wire. */
    committed: EntityAction[];
    /** Unhandled tick rejections, the way the scene's `.catch` rethrows them. */
    tickErrors: unknown[];
    /** Every desync reason this client's FloorSync raised, in order. */
    desyncs: string[];
    /** What each automatic resync settled with. */
    resyncs: boolean[];
    /** Has the scene opened the Rejoin dialog (one at a time, `desyncRejoinOpen`)? */
    rejoinOffered: () => boolean;
    /** This client's copy of the FIGHT enemy, when the client was built with one. */
    enemy: DungeonEntity | undefined;
    /** Its copies of `opts.others`, in order. */
    others: DungeonEntity[];
    /** Every ordered `enemyDefeated` FloorSync handed this client to settle, as it was handed over. */
    defeats: { enemyId: string; byPeerId: string; participants: readonly string[] }[];
    /** The engine's store stand-in, for a spec that sets the weather. */
    store: {
        tickWeather: ReturnType<typeof vi.fn>;
        currentWeather: () => string | null;
        depleteBelly: ReturnType<typeof vi.fn>;
        turnNumber: () => number;
    };
    /** The combat log, as the engine wrote it. */
    log: ReturnType<typeof vi.fn>;
    stop: () => Promise<void>;
}

/** This client's copy of the FIGHT enemy: a body the host's AI can drive, rooted by the tileless board. */
export function enemyCopy(fight: typeof FIGHT): DungeonEntity {
    return {
        id: fight.enemyId, speciesName: fight.species, pokemonId: '0019',
        position: { ...fight.pos }, direction: 'down',
        stats: createEntityStats(fight.species, fight.level), moves: ['Tackle'],
        isPlayer: false, isAlly: false, statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        updateStatusIndicator: vi.fn(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

/** What a client's prompt answers with, given the round it is in; null leaves it open. */
export type Policy = (round: number) => EntityAction | null;

/** Wait at every prompt until the floor reaches `round`, then stop answering. */
export const waitUntilRound = (round: number): Policy => now => (now < round ? { type: 'wait' } : null);

/**
 * One client: a FloorSync on `net` and a real engine whose prompt answers with
 * `policy`. With `opts.leader` the engine drives that real adapter instead and
 * `policy` is not asked: the spec presses the keys. `opts.moves` is what the
 * stand-in leader knows; `opts.arena` makes the floor a spar.
 */
export function coopClient(
    net: FakeNet,
    id: string,
    partner: string,
    policy: Policy,
    floor: { spawns: typeof SPAWNS; fight: typeof FIGHT } = { spawns: SPAWNS, fight: FIGHT },
    opts: { enemy?: boolean; others?: (typeof FIGHT)[]; leader?: PlayerEntityAdapter; moves?: string[]; arena?: Parameters<FloorSyncService['startFloor']>[1] } = {},
): CoopClient {
    const { session, sync } = net.client(id);
    session.presence = [dungeonPresence(partner, 1)];
    sync.startFloor(1, opts.arena);
    sync.seedExpectedPeers(floor.spawns);
    sync.seedFloorEnemies([floor.fight, ...(opts.others ?? [])]);

    let active = true;
    let turns = 0;
    let prompt: ((action: EntityAction) => void) | undefined;
    const store = {
        dungeonActive: () => active,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: (): string | null => null,
        tickWeather: vi.fn(() => null),
        floorNumber: () => 1,
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        addMessage: vi.fn(),
    };
    const stand = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10), moves: opts.moves ?? ['Tackle'],
        isPlayer: true, isAlly: false, statuses: [] as EntityStatus[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            const next = policy(sync.round());
            if (next) return Promise.resolve(next);
            return new Promise<EntityAction>(resolve => { prompt = resolve; });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => {
            if (!prompt) return false;
            prompt({ type: 'wait', synthetic: true });
            prompt = undefined;
            return true;
        },
        beginChainedAttack: () => undefined,
        lockInput: () => {
            prompt?.({ type: 'wait', synthetic: true });
            prompt = undefined;
        },
    };
    const player = opts.leader ?? stand;
    const grid = new EntityGrid();
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [], getTileStateAt: () => undefined, monsterHouseArmed: () => false, isShopTileAt: () => false } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    const enemy = opts.enemy ? enemyCopy(floor.fight) : undefined;
    const others = opts.enemy ? (opts.others ?? []).map(enemyCopy) : [];
    if (enemy) {
        for (const body of [enemy, ...others]) grid.add(body);
        engine.setEnemies([enemy, ...others]);
    }

    // ── DungeonScene's wiring (dungeon.scene.ts, the `session.isActive()` block) ──
    const committed: EntityAction[] = [];
    const tickErrors: unknown[] = [];
    engine.externalTurnGate = () => sync.myTurn();
    engine.externalTurnGateOpened = () => sync.whenMyTurn();
    engine.onPlayerActionCommitted = action => {
        committed.push(action);
        const spd = player.stats.travelSpeed ?? 1;
        if (action.type === 'wait') sync.submitIntent({ kind: 'wait', spd });
        else if (action.type === 'move' && action.targetPosition) sync.reportMove({ ...action.targetPosition }, 0, spd);
    };
    engine.puppetEnemyPhase = () => !sync.isHosting();
    engine.replayFarBehind = () => sync.isFarBehind();
    engine.mpRoundMode = () => true;
    engine.mpStepAges = to => sync.ownStepAges(to, player.stats.travelSpeed ?? 1);
    sync.onReplayPending = () => { player.tickIdleWait(); };
    sync.onRoundAdvanced = (round, ages) =>
        engine.requestExternalTick(round, ages).catch(error => {
            if (active) {
                tickErrors.push(error);
                throw error;
            }
        });
    sync.onRoundRebased = round => engine.rebaseExternalRound(round);
    engine.rebaseExternalRound(sync.round());
    sync.onEnemyEffect = e => {
        engine.applyReplicatedEnemyEffect(e.enemyId, e.status ?? [], e.boosts ?? {});
        if (e.ended) engine.endReplicatedEnemyStatuses(e.enemyId, e.ended);
    };
    engine.onEnemyStatusesEnded = (enemyId, statuses) => sync.hostEndEnemyStatuses(enemyId, statuses);
    // `DungeonScene.takeTeammateKill` → `removeReplicatedEnemy`, without the
    // EXP (`defeats` keeps the roster it would have paid) or the delayed faint.
    const defeats: CoopClient['defeats'] = [];
    sync.onEnemyDefeated = (enemyId, byPeerId, participants) => {
        defeats.push({ enemyId, byPeerId, participants: [...participants] });
        const body = engine.findEnemyBody(enemyId);
        if (!body) return;
        body.stats.hp = 0;
        engine.removeEntity(body);
    };
    sync.engineDiagnostics = () => engine.roundDiagnostics();
    // `DungeonScene.recoverFromDesync`: the prompt closes, the first desync
    // on a floor resyncs, anything after that offers the rejoin.
    const desyncs: string[] = [];
    const resyncs: boolean[] = [];
    let rejoinOffered = false;
    sync.onDesync = reason => {
        desyncs.push(reason);
        player.tickIdleWait();
        if (engine.isHalted()) return;
        if (desyncs.length > 1) {
            rejoinOffered = true;
            return;
        }
        void sync.resync().then(healed => {
            resyncs.push(healed);
            if (!healed) rejoinOffered = true;
        });
    };

    const run = engine.run();
    return {
        id, session, sync, engine, player: player as CoopClient['player'], committed, tickErrors, desyncs, resyncs, enemy, others, defeats,
        store,
        log: store.addMessage,
        rejoinOffered: () => rejoinOffered,
        ticks: () => turns,
        prompting: () => opts.leader?.promptOpen ?? prompt !== undefined,
        press: action => {
            const open = prompt;
            prompt = undefined;
            open?.(action);
            return open !== undefined;
        },
        stop: async () => {
            active = false;
            sync.stopFloor();
            engine.halt();
            await run;
        },
    };
}

