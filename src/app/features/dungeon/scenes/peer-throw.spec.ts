import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { AppEvents, EventBus } from '../../../shared/events';
import { ItemUseHandler, type HostThrowRequest, type HostThrowSettlement } from '../lib/turn-system/item-use-handler';
import { resolvePartyThrow } from '../lib/turn-system/party-strike-resolver';
import { RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import { StatusEngine } from '../lib/turn-system/status-engine';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { toLogLine, type LogLine, type LogParams } from '../../../shared/lib/log-line/log-line';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../lib/turn-system/entity-types';
import type { GridPosition } from '../../../shared/types/grid';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { randInt } from '../../../shared/lib/util/rng';
import { ITEM_THROW_LAUNCH_MS } from '../lib/item-throw-animation';
import { FloorHost } from '../../multiplayer/lib/floor-host';
import { initialFloorState, upsertPeer } from '../../multiplayer/lib/floor-state';
import { parseFloorEvent } from '../../multiplayer/lib/parse';
import type { FloorEventBody, ReplicatedHit } from '../../multiplayer/lib/protocol';

/**
 * Doc 55 ticket 8 at the scene seam: a thrown item the floor host resolved
 * reaches every screen as ONE `itemUsed`, and every screen — the thrower's,
 * the host's, an observer's — draws the same number, on the same landing
 * beat, and puts a warped enemy on the same tile. The thrower predicts only
 * the throw itself. And a hand-off (`give`) says who got what.
 *
 * The outcome here is the real one: resolved on a host board, ordered by
 * `FloorHost.throwItem`, round-tripped through `parseFloorEvent`.
 */

class SceneClock {
    now = 0;
    private timers: { at: number; seq: number; run: () => void }[] = [];
    private seq = 0;
    delayedCall = (delayMs: number, run: () => void) => {
        this.timers.push({ at: this.now + delayMs, seq: this.seq++, run });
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

type UsedItem = Extract<FloorEventBody, { kind: 'itemUsed' }>;

const THROWER = 'thrower';
const HOST = 'host';
const OBSERVER = 'observer';
const SEQ = 5;
const ENEMY_AT = { x: 4, y: 5 };

/** A host board with one Wingull on (4,5), and a warp that draws from the stream. */
function hostBoard(hp: number, statuses: EntityStatus[] = []) {
    const lines: LogLine[] = [];
    const wingull = {
        id: 'enemy-1', speciesName: 'Wingull', position: { ...ENEMY_AT }, direction: 'left',
        statuses: statuses.map(status => ({ ...status })),
        stats: {
            hp, maxHp: 30, level: 7, atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, types: ['Water'],
            statStages: { atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, accuracy: 10, evasion: 10 },
            travelSpeed: 1,
        },
        moves: [], isPlayer: false, isAlly: false,
    } as unknown as DungeonEntity;
    const board = {
        isWalkable: (pos: GridPosition) => pos.x >= 0 && pos.x < 20 && pos.y >= 0 && pos.y < 10,
        getEntityAt: (pos: GridPosition) =>
            wingull.position.x === pos.x && wingull.position.y === pos.y && wingull.stats.hp > 0 ? wingull : undefined,
        getAllEnemies: () => (wingull.stats.hp > 0 ? [wingull] : []),
        addMessage: (key: string | LogLine, params?: LogParams) => void lines.push(toLogLine(key, params)),
        warpEntity: (entity: DungeonEntity) => {
            entity.position = { x: 10 + randInt(8), y: 1 + randInt(8) };
            return true;
        },
    } as unknown as TurnEngineContext;
    return { board, wingull };
}

/** The floor host's one ordered outcome for THROWER's throw of `itemKey`. */
function orderedThrow(itemKey: string, hp = 30, statuses: EntityStatus[] = []) {
    const { board, wingull } = hostBoard(hp, statuses);
    const handler = new ItemUseHandler({} as DungeonTurnStore, undefined, new StatusEngine());
    const mirror = new RemotePeerEntity(THROWER, 'Groudon', 5, { x: 2, y: 5 });
    mirror.direction = 'right';
    const resolution = resolvePartyThrow(handler, board, mirror, itemKey, { floorSeed: 99, seq: SEQ });
    const floor = upsertPeer(upsertPeer(initialFloorState(1, HOST), HOST, { x: 0, y: 0 }, 0), THROWER, { x: 2, y: 5 }, 0);
    const events = new FloorHost(1).throwItem(
        { ...floor, combat: 'host' },
        THROWER,
        SEQ,
        { kind: 'throwItem', direction: 'right', itemKey, spd: 1, hitDelayMs: ITEM_THROW_LAUNCH_MS, animMs: ITEM_THROW_LAUNCH_MS },
        () => ({ direction: 'right', at: { x: 2, y: 5 }, ...resolution }),
    );
    const used = parseFloorEvent(events[0])!.body as UsedItem;
    return { used, hostEnemy: wingull };
}

interface Seen {
    numbers: string[];
    lines: string[];
    flights: string[];
    warps: string[];
    drops: string[];
    rows: string[];
    /** Every log line, as the store would hold it. */
    logged: LogLine[];
}

/**
 * One screen: our copy of the Wingull, an attack timeline on a fake clock,
 * and an engine whose replicated-HP write draws its number the way
 * `TurnEngine.setReplicatedEnemyHp` does. Every number, line, flight and
 * warp is stamped with the screen's clock.
 */
function screen(
    selfId: string,
    opts: { hosting?: boolean; enemyAt?: GridPosition; enemyHp?: number; enemyStatuses?: EntityStatus[]; enemyLevel?: number } = {},
) {
    const clock = new SceneClock();
    const seen: Seen = { numbers: [], lines: [], flights: [], warps: [], drops: [], rows: [], logged: [] };
    const face = vi.fn();
    const stamp = (what: string) => `${clock.now} ${what}`;
    const enemy = {
        id: 'enemy-1',
        speciesName: 'Wingull',
        position: { ...(opts.enemyAt ?? ENEMY_AT) },
        stats: { hp: opts.enemyHp ?? 30, maxHp: 30, level: opts.enemyLevel ?? 7 },
        statuses: (opts.enemyStatuses ?? []).map(status => ({ ...status })),
        playDamageFlash: vi.fn(() => Promise.resolve()),
        /** The status row, as drawn: each redraw stamped with what it showed. */
        updateStatusIndicator: vi.fn((statuses: EntityStatus[]) =>
            seen.rows.push(stamp(statuses.map(status => status.type).join(',')))),
        warpTo: vi.fn((pos: GridPosition) => {
            enemy.position = { ...pos };
            seen.warps.push(stamp(`${pos.x},${pos.y}`));
        }),
    };
    const turnEngine = {
        actionSpeed: () => 1,
        findEnemyBody: (id: string) => (id === enemy.id ? enemy : undefined),
        setReplicatedEnemyHp: vi.fn((id: string, hp: number, delayMs: number, label?: number) => {
            const damage = label ?? enemy.stats.hp - hp;
            enemy.stats.hp = hp;
            if (damage > 0) {
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: id, damage, remainingHp: hp, visualDelayMs: delayMs, replicated: true,
                });
            }
        }),
        applyReplicatedEnemyEffect: vi.fn(),
        // The real write, on this screen's one enemy.
        enemies: [enemy],
        statusEngine: new StatusEngine(),
        store: { syncEntities: vi.fn() },
        snapshotEntities: () => [],
        applyReplicatedEnemyChange: vi.fn(TurnEngine.prototype.applyReplicatedEnemyChange),
        displaceReplicatedEnemy: vi.fn((id: string, to: GridPosition) => {
            enemy.position = { ...to };
            return enemy;
        }),
        setReplicatedEscortHp: vi.fn(),
        applyOwnStrikeSelf: vi.fn(),
    };
    const ghost = { direction: 'down', steps: { drainsInMs: () => 0 } };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline: new AttackTimeline(
            { now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) },
            2000,
        ),
        partyPresenceController: { ghosts: new Map(selfId === THROWER ? [] : [[THROWER, ghost]]) },
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        ownThrows: new Map(),
        lastEnemyHpSync: new Map<string, number>(),
        turnEngine,
        player: { face },
        playerAdapter: { speciesName: 'Groudon', direction: 'right', stats: { travelSpeed: 1 } },
        playThrowTween: vi.fn((data: { from: GridPosition; to: GridPosition }) => {
            seen.flights.push(stamp(`${data.from.x},${data.from.y}→${data.to.x},${data.to.y}`));
            return Promise.resolve();
        }),
        playGhostPose: vi.fn((peerId: string, pose: string) => seen.lines.push(stamp(`${peerId} ${pose}`))),
        run: { floorSeed: () => 99 },
        dungeonState: { setItemAt: vi.fn((x: number, y: number, key: string) => seen.drops.push(stamp(`${key}@${x},${y}`))) },
        session: { selfId, isActive: () => true, peers: () => [{ peerId: THROWER, name: 'Groudon' }] },
        floorSync: {
            submitThrow: vi.fn((_intent: unknown, numbered: (seq: number) => void) => {
                numbered(SEQ);
                return SEQ;
            }),
            abandonStrike: vi.fn(),
        },
        dungeonTurnStore: {
            addMessage: (line: string | LogLine, params?: LogParams) => {
                seen.logged.push(toLogLine(line, params));
                seen.lines.push(stamp(toLogLine(line, params).key));
            },
            floorNumber: () => 1,
        },
    }) as DungeonScene;
    const onDamaged = (data: { entityId: string; damage: number; visualDelayMs?: number }) => {
        seen.numbers.push(`${clock.now + (data.visualDelayMs ?? 0)} ${data.damage}`);
    };
    return { scene, clock, seen, enemy, turnEngine, face, onDamaged, hosting: opts.hosting ?? false };
}

type Screen = ReturnType<typeof screen>;

/** Draw `used` on `s` at its clock's now, collecting the numbers it draws. */
function draw(s: Screen, used: UsedItem): void {
    EventBus.on(AppEvents.ENTITY_DAMAGED, s.onDamaged);
    try {
        call(s.scene, 'renderThrownItem', used, s.hosting);
    } finally {
        EventBus.off(AppEvents.ENTITY_DAMAGED, s.onDamaged);
    }
}

/** The thrower sends at 0; the host's answer reaches it `rttMs` later. */
function throwFrom(s: Screen, itemKey: string) {
    let settled: HostThrowSettlement | undefined;
    const request: HostThrowRequest = {
        itemKey,
        thrower: { speciesName: 'Groudon', stats: { level: 5, hp: 40, maxHp: 40, statStages: {} }, moves: [] } as unknown as DungeonEntity,
        direction: 'right',
        hitDelayMs: ITEM_THROW_LAUNCH_MS,
    };
    const ticket = call(s.scene, 'sendOwnThrow', request) as { settled: Promise<HostThrowSettlement> };
    void ticket.settled.then(answer => (settled = answer));
    return { settledWith: () => settled };
}

afterEach(() => vi.restoreAllMocks());

describe('a host-resolved throw on every screen (doc 55 ticket 8)', () => {
    it('draws the one number the host resolved, on the landing beat, on thrower, host and observer', async () => {
        const { used, hostEnemy } = orderedThrow('gravelerock');
        const [hit] = used.hits as ReplicatedHit[];
        expect(hit).toMatchObject({ targetEnemyId: 'enemy-1', damage: 10, hpAfter: 20 });
        const landing = ITEM_THROW_LAUNCH_MS + used.flight!.impactMs!;
        expect(used.impactMs).toBe(landing);

        const thrower = screen(THROWER);
        const host = screen(HOST, { hosting: true, enemyHp: hostEnemy.stats.hp });
        const observer = screen(OBSERVER);

        // The thrower whirls at once and draws nothing else until the host answers.
        const sent = throwFrom(thrower, 'gravelerock');
        expect(thrower.scene['floorSync'].submitThrow).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'throwItem', itemKey: 'gravelerock', direction: 'right', sheet: expect.any(Object) }),
            expect.any(Function),
        );
        thrower.clock.advanceTo(100);
        expect(thrower.seen.flights).toEqual([]);
        draw(thrower, used);
        draw(host, used);
        draw(observer, used);

        // One number everywhere — the hit's damage, never an HP delta — at
        // the landing: the throw lets go at the whirl's end, then the flight.
        expect(thrower.seen.numbers).toEqual([`${landing} 10`]);
        expect(host.seen.numbers).toEqual([`${landing} 10`]);
        expect(observer.seen.numbers).toEqual([`${landing} 10`]);
        expect(observer.enemy.stats.hp).toBe(20);

        for (const s of [thrower, host, observer]) s.clock.advanceTo(landing + 1);
        const flight = `${ITEM_THROW_LAUNCH_MS} 2,5→4,5`;
        for (const s of [thrower, host, observer]) {
            expect(s.seen.flights).toEqual([flight]);
            expect(s.seen.lines.filter(line => line.startsWith(`${landing} dungeon.log`))).toEqual([
                `${landing} dungeon.log.item.threw`,
                `${landing} dungeon.log.combat.took-damage-plain`,
            ]);
        }
        // A teammate's ghost turns and throws; our own leader whirled.
        expect(observer.seen.lines).toContain(`0 ${THROWER} Throw`);
        expect(thrower.face).toHaveBeenCalled();
        await Promise.resolve();
        expect(sent.settledWith()).toBe('drawn');
    });

    it('lands a warped enemy on the same tile on all three, when the seed does', () => {
        const { used, hostEnemy } = orderedThrow('warp_seed');
        const to = used.hits![0].displacement!.to;
        expect(used.hits![0].displacement!.from).toEqual(ENEMY_AT);
        const landing = used.impactMs!;

        const thrower = screen(THROWER);
        // The host's own copy moved when it resolved.
        const host = screen(HOST, { hosting: true, enemyAt: hostEnemy.position });
        const observer = screen(OBSERVER);
        throwFrom(thrower, 'warp_seed');
        for (const s of [thrower, host, observer]) draw(s, used);
        // Off the host the grid takes it on arrival; the body is drawn there at the landing.
        expect(observer.turnEngine.displaceReplicatedEnemy).toHaveBeenCalledWith('enemy-1', to);
        expect(host.turnEngine.displaceReplicatedEnemy).not.toHaveBeenCalled();
        for (const s of [thrower, host, observer]) {
            s.clock.advanceTo(landing);
            expect(s.enemy.position).toEqual(to);
            expect(s.seen.warps).toEqual([`${landing} ${to.x},${to.y}`]);
        }
    });

    it('puts down, on the thrower’s screen only, a throw the host saw land on nothing', () => {
        const { board } = hostBoard(0);
        const handler = new ItemUseHandler({} as DungeonTurnStore, undefined, new StatusEngine(), {
            getTileStateAt: () => undefined,
            setItemAt: vi.fn(),
        });
        const mirror = new RemotePeerEntity(THROWER, 'Groudon', 5, { x: 2, y: 5 });
        mirror.direction = 'right';
        const resolution = resolvePartyThrow(handler, board, mirror, 'gravelerock', { floorSeed: 99, seq: SEQ });
        const used: UsedItem = {
            kind: 'itemUsed', peerId: THROWER, seq: SEQ, itemKey: 'gravelerock', action: 'throw',
            direction: 'right', at: { x: 2, y: 5 }, flight: resolution.flight, hits: [], log: resolution.log,
            hitDelayMs: ITEM_THROW_LAUNCH_MS, impactMs: ITEM_THROW_LAUNCH_MS + resolution.flight.impactMs!,
        };
        const thrower = screen(THROWER);
        const observer = screen(OBSERVER);
        throwFrom(thrower, 'gravelerock');
        draw(thrower, used);
        draw(observer, used);
        thrower.clock.advanceTo(used.impactMs!);
        observer.clock.advanceTo(used.impactMs!);
        expect(thrower.seen.drops).toEqual([`${used.impactMs} gravelerock@7,5`]);
        expect(observer.seen.drops).toEqual([]);
    });

    it('ends the throw’s turn, item back, when the host refuses it', async () => {
        const thrower = screen(THROWER);
        const sent = throwFrom(thrower, 'gravelerock');
        call(thrower.scene, 'loseOwnThrow', SEQ, 'allowance');
        await Promise.resolve();
        expect(sent.settledWith()).toBe('refused');
    });
});

describe('a host-resolved cure and level drop on every screen (doc 55 ticket 8)', () => {
    const typesOf = (body: { statuses?: EntityStatus[] }) => (body.statuses ?? []).map(status => status.type);
    const ASLEEP: EntityStatus[] = [{ type: 'sleep', turnsLeft: 3 }, { type: 'poison', turnsLeft: -1 }];

    it('takes a thrown Lum Berry’s cure off the enemy on thrower, host and observer, shown at the landing', () => {
        const { used, hostEnemy } = orderedThrow('lum_berry', 30, ASLEEP);
        expect(used.hits![0].cured).toEqual(['sleep', 'poison']);
        const landing = used.impactMs!;
        const thrower = screen(THROWER, { enemyStatuses: ASLEEP });
        // The host's own copy is the body its board cured.
        const host = screen(HOST, { hosting: true, enemyStatuses: hostEnemy.statuses });
        const observer = screen(OBSERVER, { enemyStatuses: ASLEEP });
        throwFrom(thrower, 'lum_berry');
        for (const s of [thrower, host, observer]) draw(s, used);

        // Applied on arrival, so the ordered events behind it find it…
        for (const s of [thrower, observer]) {
            expect(typesOf(s.enemy)).toEqual([]);
            // …with the guard the berry left on it (doc 07 §6)…
            expect(s.turnEngine.applyReplicatedEnemyEffect).toHaveBeenCalledWith(expect.any(String), ['lumGuard'], {}, { quiet: true, showInMs: landing });
        }
        expect(host.turnEngine.applyReplicatedEnemyChange).not.toHaveBeenCalled();
        // …and the row shows it with the throw's landing, as the log does.
        for (const s of [thrower, observer]) {
            expect(s.seen.rows).toEqual([]);
            s.clock.advanceTo(landing);
            expect(s.seen.rows).toEqual([`${landing} `]);
        }
        host.clock.advanceTo(landing);
        for (const s of [thrower, host, observer]) {
            expect(typesOf(s.enemy).filter(type => type !== 'lumGuard')).toEqual([]);
            expect(s.seen.lines).toContain(`${landing} dungeon.log.item.threw`);
        }
        expect(typesOf(hostEnemy)).toEqual(['lumGuard']);
    });

    it('drops the enemy’s level to the host’s on thrower, host and observer', () => {
        const { used, hostEnemy } = orderedThrow('doom_seed');
        expect(hostEnemy.stats.level).toBe(6);
        expect(used.hits![0].levelAfter).toBe(6);
        const thrower = screen(THROWER);
        const host = screen(HOST, { hosting: true, enemyLevel: hostEnemy.stats.level });
        const observer = screen(OBSERVER);
        throwFrom(thrower, 'doom_seed');
        for (const s of [thrower, host, observer]) draw(s, used);
        for (const s of [thrower, host, observer]) {
            s.clock.advanceTo(used.impactMs!);
            expect(s.enemy.stats.level).toBe(hostEnemy.stats.level);
            expect(s.seen.lines).toContain(`${used.impactMs!} dungeon.log.item.level-down`);
            // A level drop deals nothing: no number on any screen.
            expect(s.seen.numbers).toEqual([]);
        }
    });

    it('leaves the enemy as it was under an older host, whose hit carries neither', () => {
        const { used } = orderedThrow('lum_berry', 30, ASLEEP);
        const { cured: _cured, ...legacyHit } = used.hits![0];
        const observer = screen(OBSERVER, { enemyStatuses: ASLEEP });
        draw(observer, { ...used, hits: [legacyHit] });
        observer.clock.advanceTo(used.impactMs!);
        expect(typesOf(observer.enemy)).toEqual(['sleep', 'poison']);
        expect(observer.enemy.stats.level).toBe(7);
        expect(observer.seen.rows).toEqual([]);
    });
});

describe('a hand-off cue (doc 55 §4.8)', () => {
    it('says who passed what to whom, and who now holds what', () => {
        const observer = screen(OBSERVER);
        call(observer.scene, 'renderPeerCue', {
            kind: 'peerCue', peerId: THROWER, cue: 'give', itemKey: 'oran_berry', targetPeerId: OBSERVER,
        });
        call(observer.scene, 'renderPeerCue', { kind: 'peerCue', peerId: THROWER, cue: 'give', itemKey: 'pierce_band' });
        expect(observer.seen.logged).toEqual([
            toLogLine('dungeon.log.party.peer-gave', { name: 'Groudon', item: 'Oran Berry', target: 'Groudon' }),
            toLogLine('dungeon.log.party.peer-holds', { name: 'Groudon', item: 'Pierce Band' }),
        ]);
        // A pass already threw on the ghost; an equip poses.
        expect(observer.scene['playGhostPose']).toHaveBeenCalledTimes(1);
    });
});
