vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { AppEvents, EventBus } from '../../../shared/events';
import { AttackTimeline } from '../../../shared/lib/dungeon/turn-system/attack-timeline';
import { ItemUseHandler, type LocalThrowCue } from '../../../shared/lib/dungeon/turn-system/item-use-handler';
import { resolvePartyThrow } from '../../../shared/lib/dungeon/turn-system/party-strike-resolver';
import { RemotePeerEntity } from '../../../shared/lib/dungeon/turn-system/remote-peer-entity';
import { StatusEngine } from '../../../shared/lib/dungeon/turn-system/status-engine';
import { toLogLine, type LogLine, type LogParams } from '../../../shared/lib/dungeon/turn-system/log-line';
import type { DungeonEntity, GridPosition, TurnEngineContext } from '../../../shared/lib/dungeon/turn-system/entity-types';
import type { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { ITEM_THROW_LAUNCH_MS, itemThrowFlightMs, type ItemThrowVisual } from '../../../shared/lib/dungeon/item-throw-animation';
import type { FloorSyncService } from '../../../features/multiplayer/services/floor-sync.service';
import type { HostThrowOutcome } from '../../../features/multiplayer/lib/floor-host';
import { FakeNet, type LinkedSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/**
 * Owner playtest 2026-10-06: a teammate's throw showed on the other screens
 * as an item appearing on the floor — no wind-up, no flight. Its thrower saw
 * it fine.
 *
 * The cause was the throw that met nothing the floor host owns (the floor, a
 * wall): its cue went on the wire at the turn's COMMIT, after the thrower's
 * whole local flight and after the drop it ends in, which the thrower reports
 * at its landing. Every other screen got the ground item first.
 *
 * Two real `FloorSyncService`s on one fake wire, the floor host and a guest,
 * each under a `DungeonScene` wired the way `create()` wires it. The thrower
 * throws through the real `ItemUseHandler`, which decides host-resolved or
 * not; the floor host resolves on its own board. Every visual the OTHER
 * screen draws is stamped with its clock, and the assertion is their order:
 * the throw on the ghost, the flight when it lets go, the landing (the hit
 * or the line), and only then — never before the flight ends — the item on
 * the floor.
 */

class SceneClock {
    now = 0;
    private timers: { at: number; seq: number; run: () => void }[] = [];
    private seq = 0;
    delayedCall = (delayMs: number, run: () => void) => {
        this.timers.push({ at: this.now + Math.max(0, delayMs), seq: this.seq++, run });
    };
    advanceTo(time: number): void {
        for (;;) {
            this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
            const next = this.timers[0];
            if (!next || next.at > time) break;
            this.timers.shift();
            this.now = next.at;
            next.run();
        }
        this.now = time;
    }
}

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const THROWER_AT = { x: 2, y: 5 };
const WATCHER_AT = { x: 2, y: 8 };
/** On the thrower's line, facing right. */
const ON_THE_LINE = { x: 4, y: 5 };
/** Where the host's board has it when the thrower's is stale: not ahead of the throw. */
const OFF_THE_LINE = { x: 2, y: 1 };
/** The watcher's ghost is still gliding its last step when the throw arrives. */
const GHOST_WALK_LEFT_MS = 150;

// FakeNet creates standalone injectors, which TestBed never destroys. Register
// before setup so afterEach also stops clients when setup or an assertion fails.
const clients = new Set<FloorSyncService>();
afterEach(() => {
    for (const sync of clients) sync.stopFloor();
    clients.clear();
});

/** One board: a 20×10 room with a Wingull on it, or none. */
function board(enemyAt: GridPosition | null) {
    const wingull = {
        id: 'enemy-1', speciesName: 'Wingull', position: { ...(enemyAt ?? { x: 0, y: 0 }) }, direction: 'left',
        statuses: [],
        stats: {
            hp: enemyAt ? 30 : 0, maxHp: 30, level: 7, atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, types: ['Water'],
            statStages: { atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, accuracy: 10, evasion: 10 },
            travelSpeed: 1,
        },
        moves: [], isPlayer: false, isAlly: false,
    } as unknown as DungeonEntity;
    const lines: LogLine[] = [];
    const context = {
        isWalkable: (pos: GridPosition) => pos.x >= 0 && pos.x < 20 && pos.y >= 0 && pos.y < 10,
        getEntityAt: (pos: GridPosition) =>
            wingull.stats.hp > 0 && wingull.position.x === pos.x && wingull.position.y === pos.y ? wingull : undefined,
        getAllEnemies: () => (wingull.stats.hp > 0 ? [wingull] : []),
        addMessage: (key: string | LogLine, params?: LogParams) => void lines.push(toLogLine(key, params)),
    } as unknown as TurnEngineContext;
    return { context, wingull, lines };
}

interface Screen {
    id: string;
    session: LinkedSession;
    sync: FloorSyncService;
    scene: DungeonScene;
    clock: SceneClock;
    /** Every visual this screen drew, `<ms> <what>`, in the order drawn. */
    seen: string[];
    /** The thrower's own floor items (the bag's drop, or the host's rest tile). */
    floor: Map<string, string>;
    board: ReturnType<typeof board>;
}

/**
 * One client: a real FloorSync on `net`, and a DungeonScene on a fake clock
 * whose throw tween, ghost pose and floor writes are stamped into `seen`.
 */
function client(net: FakeNet, id: string, partner: string, spawns: { peerId: string; pos: GridPosition; roomIndex: number }[], enemyAt: GridPosition | null): Screen {
    const { session, sync } = net.client(id);
    clients.add(sync);
    session.presence = [dungeonPresence(partner, 1)];
    sync.startFloor(1);
    sync.seedExpectedPeers(spawns);
    sync.seedFloorEnemies([{ enemyId: 'enemy-1', pos: { ...ON_THE_LINE }, dir: 'left', species: 'Wingull', level: 7, shiny: false }]);

    const clock = new SceneClock();
    const seen: string[] = [];
    const floor = new Map<string, string>();
    const stamp = (what: string, at = clock.now) => void seen.push(`${at} ${what}`);
    const mine = board(enemyAt);
    const enemy = {
        id: 'enemy-1', speciesName: 'Wingull', position: { ...mine.wingull.position },
        stats: { hp: 30, maxHp: 30, level: 7 }, statuses: [],
        playDamageFlash: () => Promise.resolve(),
        updateStatusIndicator: () => undefined,
    };
    const ghost = { direction: 'down', steps: { drainsInMs: () => GHOST_WALK_LEFT_MS } };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline: new AttackTimeline({ now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) }, 2000),
        partyPresenceController: { ghosts: new Map([[partner, ghost]]) },
        strikeFaints: new Map<string, number>(),
        ownThrows: new Map(),
        dropsInFlight: new Map(),
        lastEnemyHpSync: new Map<string, number>(),
        turnEngine: {
            findEnemyBody: (enemyId: string) => (enemyId === enemy.id ? enemy : undefined),
            setReplicatedEnemyHp: (_id: string, hp: number, delayMs: number, label?: number) => {
                const damage = label ?? enemy.stats.hp - hp;
                enemy.stats.hp = hp;
                if (damage > 0) stamp(`-${damage} on Wingull`, clock.now + delayMs);
            },
            applyReplicatedEnemyChange: () => false,
            applyReplicatedEnemyEffect: () => undefined,
            displaceReplicatedEnemy: () => undefined,
            setReplicatedEscortHp: () => undefined,
            applyOwnStrikeSelf: () => undefined,
            catchThrownItem: () => undefined,
        },
        player: { face: () => undefined },
        playerAdapter: { speciesName: 'Groudon', direction: 'right', stats: { travelSpeed: 1 } },
        playThrowTween: (data: ItemThrowVisual, opts: { whirl?: boolean } = {}) => {
            const launch = opts.whirl === false ? 0 : ITEM_THROW_LAUNCH_MS;
            const flight = Math.round(itemThrowFlightMs(data.from, data.to));
            const route = `${data.from.x},${data.from.y}→${data.to.x},${data.to.y}`;
            stamp(`flight ${route}`, clock.now + launch);
            return new Promise<void>(resolve => clock.delayedCall(launch + flight, () => {
                stamp(`landed ${route}`);
                resolve();
            }));
        },
        playGhostPose: (peerId: string, pose: string) => stamp(`${peerId} ${pose}`),
        run: { floorSeed: () => 99 },
        dungeonState: {
            setItemAt: (x: number, y: number, key: string) => {
                floor.set(`${x},${y}`, key);
                stamp(`${key} on the floor at ${x},${y}`);
            },
        },
        session: {
            selfId: id, isActive: () => true,
            peers: () => [{ peerId: partner, name: 'Groudon' }],
            peersOnFloor: () => [{ peerId: partner, x: THROWER_AT.x, y: THROWER_AT.y }],
        },
        floorSync: sync,
        dungeonTurnStore: {
            addMessage: (line: string | LogLine, params?: LogParams) => stamp(toLogLine(line, params).key),
            floorNumber: () => 1,
        },
    }) as DungeonScene;

    // The floor host draws a number from its own copy's ENTITY_DAMAGED.
    if (id === HOST) {
        EventBus.on(AppEvents.ENTITY_DAMAGED, data => {
            if (data.replicated) stamp(`-${data.damage} on Wingull`, clock.now + (data.visualDelayMs ?? 0));
        });
    }

    // ── DungeonScene.create()'s party wiring, for the throw ──
    sync.onItemUsed = (item, hosting) => void call(scene, 'renderUsedItem', item, hosting);
    sync.onPeerThrew = thrown => call(scene, 'renderPeerThrow', thrown);
    sync.onPeerItemDropped = (at, itemKey, count, catchIt, byPeerId) =>
        call(scene, 'landPeerDrop', at, itemKey, count, catchIt, byPeerId);
    // The floor host resolves a thrown item on ITS board (`resolveThrow`).
    sync.onThrowIntent = (from, seq, intent): HostThrowOutcome => {
        const at = sync.peerSharedPos(from)!;
        const mirror = new RemotePeerEntity(from, 'Groudon', 5, { ...at });
        mirror.direction = 'right';
        const handler = new ItemUseHandler({} as DungeonTurnStore, undefined, new StatusEngine(), {
            getTileStateAt: () => undefined,
            setItemAt: () => undefined,
        });
        const resolution = resolvePartyThrow(handler, mine.context, mirror, intent.itemKey, { floorSeed: 99, seq });
        return { direction: intent.direction, at: { ...at }, ...resolution };
    };
    return { id, session, sync, scene, clock, seen, floor, board: mine };
}

/**
 * The floor host and a guest, `thrower` on `THROWER_AT`, the other on
 * `WATCHER_AT`. `enemies` says where each board has the Wingull.
 */
function party(thrower: 'host' | 'guest', enemies: { thrower: GridPosition | null; host: GridPosition | null }) {
    const net = new FakeNet();
    const throwerId = thrower === 'host' ? HOST : GUEST;
    const spawns = [HOST, GUEST].map(peerId => ({
        peerId, pos: { ...(peerId === throwerId ? THROWER_AT : WATCHER_AT) }, roomIndex: 0,
    }));
    const host = client(net, HOST, GUEST, spawns, thrower === 'host' ? enemies.thrower : enemies.host);
    const guest = client(net, GUEST, HOST, spawns, thrower === 'guest' ? enemies.thrower : null);
    net.flush();
    expect(host.sync.isHosting()).toBe(true);
    const [throwing, watching] = thrower === 'host' ? [host, guest] : [guest, host];
    return { net, throwing, watching };
}

/**
 * The thrower throws `itemKey` right through the real handler, wired the way
 * `TurnEngine` wires it on a party floor: a throw at anything the host owns
 * goes to it (`sendOwnThrow`), anything else is announced as it starts
 * (`announceOwnThrow`). Its own drop is reported the way the scene's
 * ITEM_DROPPED handler reports it.
 */
function throwItem(thrower: Screen, itemKey: string): Promise<boolean> {
    const handler = new ItemUseHandler(
        {
            inventory: () => [{ itemKey, count: 3 }],
            removeFromInventory: () => undefined,
            addToInventory: () => undefined,
            downedTeammates: () => [],
        } as unknown as DungeonTurnStore,
        undefined,
        new StatusEngine(),
        {
            getTileStateAt: (x: number, y: number) =>
                thrower.floor.has(`${x},${y}`) ? { hasItem: { itemKey: thrower.floor.get(`${x},${y}`), pickedUp: false } } : undefined,
            setItemAt: (x: number, y: number, key: string) => {
                thrower.floor.set(`${x},${y}`, key);
                thrower.seen.push(`${thrower.clock.now} ${key} on the floor at ${x},${y}`);
            },
        } as never,
    );
    handler.partyItemsEnabled = () => true;
    handler.sendThrow = request => call(thrower.scene, 'sendOwnThrow', request) as never;
    handler.announceThrow = (cue: LocalThrowCue) => void call(thrower.scene, 'announceOwnThrow', cue);
    // The scene's own handler: the leader's whirl and flight (its stub here).
    const tween = (thrower.scene as unknown as { playThrowTween: (data: ItemThrowVisual) => Promise<void> }).playThrowTween;
    EventBus.on(AppEvents.ITEM_THROWN, data => data.animate?.(tween(data)));
    EventBus.on(AppEvents.ITEM_DROPPED, data => {
        if (!data.replicated) thrower.sync.reportItemDropped({ x: data.x, y: data.y }, data.itemKey, data.count ?? 1);
    });
    const body = new RemotePeerEntity(thrower.id, 'Groudon', 5, { ...THROWER_AT });
    body.direction = 'right';
    return handler.throwItem(itemKey, body, thrower.board.context);
}

/** Run both screens and the wire for `ms`, delivering every 10ms. */
async function play(net: FakeNet, screens: Screen[], ms: number): Promise<void> {
    const start = screens[0].clock.now;
    for (let t = start; t <= start + ms; t += 10) {
        net.flush();
        for (const s of screens) s.clock.advanceTo(t);
        await Promise.resolve();
        await Promise.resolve();
    }
    net.flush();
}

/** A beat drawn in the same ms as another is drawn in this order. */
const RANK: [(what: string) => boolean, number][] = [
    [what => what.endsWith(' Throw'), 0],
    [what => what.startsWith('flight '), 1],
    [what => what.startsWith('landed '), 2],
    [what => what.startsWith('-'), 3],
    [what => what.startsWith('dungeon.log.'), 4],
    [what => what.includes(' on the floor '), 5],
];
const rank = (what: string) => RANK.find(([is]) => is(what))?.[1];

/**
 * What `s` drew of the throw — the thrower's pose, the flight, the landing,
 * the number, the log, the item on the floor — in the order a player sees
 * it, each `+<ms after the throw pose>`.
 */
function beats(s: Screen, thrower: string): string[] {
    const t0 = at(s, `${thrower} Throw`);
    return s.seen
        .map(line => ({ ms: Number(line.split(' ')[0]), what: line.replace(/^\d+ /, '') }))
        .filter(beat => rank(beat.what) !== undefined)
        .sort((a, b) => a.ms - b.ms || rank(a.what)! - rank(b.what)!)
        .map(beat => `+${beat.ms - t0} ${beat.what}`);
}

/** When `what` was first drawn on `s`, in its own ms. */
function at(s: Screen, what: string): number {
    const line = s.seen.find(entry => entry.replace(/^\d+ /, '').startsWith(what));
    if (!line) throw new Error(`${s.id} never drew "${what}": ${JSON.stringify(s.seen)}`);
    return Number(line.split(' ')[0]);
}

const LAUNCH = ITEM_THROW_LAUNCH_MS;
/** Launch → landing, as every screen measures it. */
const flightMs = (to: GridPosition) => Math.round(itemThrowFlightMs(THROWER_AT, to));

describe('a thrown item on the screen that did NOT throw it (owner playtest 2026-10-06)', () => {
    describe.each(['host', 'guest'] as const)('thrown by the %s', thrower => {
        const throwerId = thrower === 'host' ? HOST : GUEST;

        it('hits an enemy: the throw, the flight, then the hit at the landing', async () => {
            const { net, throwing, watching } = party(thrower, { thrower: ON_THE_LINE, host: ON_THE_LINE });
            const thrown = throwItem(throwing, 'gravelerock');
            await play(net, [throwing, watching], 2000);
            await expect(thrown).resolves.toBe(true);

            const land = LAUNCH + flightMs(ON_THE_LINE);
            expect(beats(watching, throwerId)).toEqual([
                `+0 ${throwerId} Throw`,
                `+${LAUNCH} flight 2,5→4,5`,
                `+${land} landed 2,5→4,5`,
                `+${land} -10 on Wingull`,
                `+${land} dungeon.log.item.threw`,
                `+${land} dungeon.log.combat.took-damage-plain`,
            ]);
            expect(watching.floor.size).toBe(0);
        });

        it('lands on empty floor: the throw, the flight, the landing, then the item', async () => {
            const { net, throwing, watching } = party(thrower, { thrower: null, host: null });
            const thrown = throwItem(throwing, 'gravelerock');
            await play(net, [throwing, watching], 2000);
            await expect(thrown).resolves.toBe(true);

            // It flew its full range (a Gravelerock's 5) and came to rest there.
            expect(throwing.floor.get('7,5')).toBe('gravelerock');
            const land = LAUNCH + flightMs({ x: 7, y: 5 });
            expect(beats(watching, throwerId)).toEqual([
                `+0 ${throwerId} Throw`,
                `+${LAUNCH} flight 2,5→7,5`,
                `+${land} landed 2,5→7,5`,
                // Reported at the THROWER's landing, which came first (our
                // ghost was still walking): held until ours.
                `+${land} gravelerock on the floor at 7,5`,
            ]);
            expect(at(throwing, 'gravelerock on the floor')).toBeLessThan(at(watching, 'landed'));
        });
    });

    it('misses — the host’s board had the enemy elsewhere: the throw, the flight, the landing, then the item', async () => {
        // Only a guest's board can be stale; the host's own throw is
        // resolved on the board it aimed with.
        const { net, throwing, watching } = party('guest', { thrower: ON_THE_LINE, host: OFF_THE_LINE });
        const thrown = throwItem(throwing, 'gravelerock');
        await play(net, [throwing, watching], 2000);
        await expect(thrown).resolves.toBe(true);

        expect(throwing.floor.get('7,5')).toBe('gravelerock');
        const land = LAUNCH + flightMs({ x: 7, y: 5 });
        expect(beats(watching, GUEST)).toEqual([
            `+0 ${GUEST} Throw`,
            `+${LAUNCH} flight 2,5→7,5`,
            `+${land} landed 2,5→7,5`,
            `+${land} dungeon.log.item.threw`,
            `+${land} dungeon.log.item.throw-landed`,
            `+${land} gravelerock on the floor at 7,5`,
        ]);
        expect(at(throwing, 'gravelerock on the floor')).toBeLessThan(at(watching, 'landed'));
    });

    it('sends a throw that met nothing as its whirl starts, not after its flight', async () => {
        const { net, throwing } = party('guest', { thrower: null, host: null });
        void throwItem(throwing, 'gravelerock');
        net.flush();
        // On the wire before a single ms of our own flight has played.
        const sent = throwing.session.intentsSent.map(envelope => envelope.intent);
        expect(sent).toEqual([expect.objectContaining({
            kind: 'throwItem',
            itemKey: 'gravelerock',
            hitDelayMs: ITEM_THROW_LAUNCH_MS,
            flight: expect.objectContaining({ from: THROWER_AT, to: { x: 7, y: 5 } }),
        })]);
        expect(throwing.floor.size).toBe(0);
    });
});
