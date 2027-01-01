import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../lib/turn-system/attack-timeline';
import { AppEvents, EventBus } from '../../../shared/events';
import { BALANCE } from '../../../shared/config/balance.config';
import type { HostStrikeRequest, HostStrikeTicket } from '../lib/turn-system';
import type { ReplicatedHit } from '../../multiplayer/lib/protocol';

/**
 * Doc 55 §4.4–§4.6 (ticket 7), at the scene seam. A non-host attacker on a
 * host-combat floor sends its strike at decision time and predicts only the
 * swing; the number, the sound, the log and its own self effects land at
 * `max(hit frame, arrival of strikeResolved)`. A refusal or a silence ends the
 * turn with "the move didn't go through". Every screen — host, observer,
 * attacker — draws the same numbers and lines for one event, and the
 * reconcile tick takes the host's word on an enemy's life.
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

const SELF = 'me';
const HIT_MS = 300;
const ANIM_MS = 700;
const SEQ = 7;
const VFX = [{ particleKey: 'Tackle', animationType: 'melee', attacker: { x: 1, y: 1 }, target: { x: 1, y: 2 } }];

interface Seen {
    labels: string[];
    lines: string[];
    sounds: string[];
}

/**
 * One screen: a scene with an enemy under the leader, an attack timeline on
 * a fake clock, and an engine whose replicated-HP write emits its number the
 * way `TurnEngine.setReplicatedEnemyHp` does (the label when given, else the
 * HP delta). Every number, line and sound is stamped with the clock's time.
 */
function screen(opts: { strikesViaHost?: boolean; catchingUp?: boolean; confused?: boolean } = {}) {
    const clock = new SceneClock();
    const seen: Seen = { labels: [], lines: [], sounds: [] };
    const stamp = (what: string) => `${clock.now} ${what}`;
    const enemy = {
        id: 'enemy-1',
        speciesName: 'Wingull',
        position: { x: 1, y: 2 },
        stats: { hp: 23, maxHp: 23 },
        playDamageFlash: vi.fn(() => Promise.resolve()),
        playFaint: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    };
    let live = [enemy];
    const turnEngine = {
        actionSpeed: () => 1,
        applyWeatherMove: vi.fn(),
        getAllEnemies: () => live.filter(e => e.stats.hp > 0),
        getEntitiesById: (id: string) => live.find(e => e.id === id),
        findEnemyBody: (id: string) => live.find(e => e.id === id),
        removeEntity: vi.fn((entity: typeof enemy) => {
            live = live.filter(e => e !== entity);
        }),
        setReplicatedEnemyHp: vi.fn((id: string, hp: number, delayMs: number, label?: number) => {
            const body = live.find(e => e.id === id);
            if (!body || body.stats.hp <= 0) return;
            const damage = label ?? body.stats.hp - hp;
            body.stats.hp = hp;
            if (damage > 0) {
                EventBus.emit(AppEvents.ENTITY_DAMAGED, {
                    entityId: id, damage, remainingHp: hp, visualDelayMs: delayMs, replicated: true,
                });
            }
        }),
        applyReplicatedEnemyEffect: vi.fn(),
        applyPeerAttackOnSelf: vi.fn(() => Promise.resolve()),
        applyOwnStrikeSelf: vi.fn(),
        earnHostStrikeRanks: vi.fn(),
        setReplicatedEscortHp: vi.fn(),
    };
    const floorSync = {
        submitStrike: vi.fn(() => SEQ),
        abandonStrike: vi.fn(),
        strikesViaHost: () => opts.strikesViaHost ?? true,
        dropsActions: () => false,
        isCatchingUp: () => opts.catchingUp ?? false,
        isHosting: () => false,
        hostResolvesCombat: () => false,
        submitIntent: vi.fn(),
        releaseStrikeReports: vi.fn(),
    };
    const playerAdapter = {
        speciesName: 'Groudon',
        direction: 'down',
        statuses: opts.confused ? [{ type: 'confusion', turnsLeft: 3 }] : [],
        stats: { travelSpeed: 1 } as { travelSpeed: number; charging?: { moveName: string; direction: string } },
        playResolvedSwing: vi.fn(() => seen.sounds.push(stamp('leader swings'))),
        getAttackAnimMs: () => ANIM_MS,
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline: new AttackTimeline(
            { now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) },
            2000,
        ),
        partyPresenceController: { ghosts: new Map() },
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        ownStrikes: new Map(),
        lastEnemyHpSync: new Map<string, number>(),
        creditedDefeats: new Set<string>(),
        enemies: live,
        turnEngine,
        floorSync,
        playerAdapter,
        session: { selfId: SELF, isActive: () => true },
        dungeonTurnStore: {
            addMessage: (line: string | { key: string }) =>
                void seen.lines.push(stamp(typeof line === 'string' ? line : line.key)),
        },
    }) as DungeonScene;

    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: { kind?: string; damage?: number; visualDelayMs?: number }) => {
        if (event === AppEvents.PLAY_BATTLE_SFX) seen.sounds.push(stamp(`sfx:${data.kind}`));
        if (event === AppEvents.PLAY_PARTICLE) seen.sounds.push(stamp('particle'));
        if (event === AppEvents.ENTITY_DAMAGED) {
            seen.labels.push(`${clock.now + (data.visualDelayMs ?? 0)} ${data.damage}`);
        }
        return true;
    }) as never);

    const request: HostStrikeRequest = {
        action: { type: 'attack', moveName: 'Tackle', direction: 'down' },
        sheet: { species: 'Groudon', level: 5 },
        hitDelayMs: HIT_MS,
        animMs: ANIM_MS,
        vfx: VFX,
        deferred: opts.confused ?? false,
    };
    const send = (over: Partial<HostStrikeRequest> = {}) =>
        call(scene, 'sendOwnStrike', { ...request, ...over }) as HostStrikeTicket | null;
    return { clock, seen, enemy, turnEngine, floorSync, playerAdapter, scene, send };
}

/** One `strikeResolved`: Groudon's Tackle, the hits given, its log. */
function resolved(peerId: string, swings: ReplicatedHit[][], extra: object = {}) {
    return {
        kind: 'strikeResolved' as const,
        peerId,
        seq: SEQ,
        moveName: 'Tackle',
        direction: 'down',
        at: { x: 1, y: 1 },
        strikes: swings.map(hits => ({ vfx: VFX, sfx: { outcome: 'hit' as const }, hits })),
        log: [{ key: 'dungeon.log.combat.used-move-on' }, { key: 'dungeon.log.combat.took-damage' }],
        hitDelayMs: HIT_MS,
        animMs: ANIM_MS,
        ...extra,
    };
}

/** Track a ticket's settlement on the fake clock. */
function watch(ticket: HostStrikeTicket | null, clock: SceneClock) {
    const result: { landed?: boolean; at?: number } = {};
    void ticket?.settled.then(landed => {
        result.landed = landed;
        result.at = clock.now;
    });
    return result;
}

const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** Walk the clock to `to` a step at a time, letting promises settle between. */
async function run(clock: SceneClock, to: number, step = 10): Promise<void> {
    while (clock.now < to) {
        clock.advanceTo(Math.min(to, clock.now + step));
        await flush();
    }
}

describe("the attacker's own strike on a host-combat floor (doc 55 §4.4)", () => {
    afterEach(() => vi.restoreAllMocks());

    it('sends the strike at decision and shows nothing until the event; the outcome lands at the hit frame', async () => {
        const { clock, seen, floorSync, scene, send } = screen();
        const ticket = send();
        expect(floorSync.submitStrike).toHaveBeenCalledWith({
            kind: 'strike',
            moveName: 'Tackle',
            direction: 'down',
            spd: 1,
            sheet: { species: 'Groudon', level: 5 },
            hitDelayMs: HIT_MS,
            animMs: ANIM_MS,
        });
        const settled = watch(ticket, clock);

        // The host answers at 100ms: before our swing reaches its hit.
        clock.advanceTo(100);
        expect(seen).toEqual({ labels: [], lines: [], sounds: [] });
        call(scene, 'landOwnStrike', resolved(SELF, [[{ targetEnemyId: 'enemy-1', damage: 6, hpAfter: 17 }]]));
        // The number is scheduled for the hit, not drawn on arrival.
        expect(seen.labels).toEqual(['300 6']);
        expect(seen.lines).toEqual([]);
        await run(clock, 2000);
        expect(seen.lines).toEqual(['300 dungeon.log.combat.used-move-on', '300 dungeon.log.combat.took-damage']);
        expect(seen.sounds).toEqual(['300 sfx:use', '300 sfx:hit']);
        // The turn is over when the swing is.
        expect(settled).toEqual({ landed: true, at: ANIM_MS });
    });

    it('a late event shows at arrival, all of it at once', async () => {
        const { clock, seen, scene, send } = screen();
        const settled = watch(send(), clock);
        clock.advanceTo(1200);
        call(scene, 'landOwnStrike', resolved(SELF, [[{ targetEnemyId: 'enemy-1', damage: 6, hpAfter: 17 }]]));
        expect(seen.labels).toEqual(['1200 6']);
        expect(seen.lines).toEqual(['1200 dungeon.log.combat.used-move-on', '1200 dungeon.log.combat.took-damage']);
        expect(seen.sounds).toEqual(['1200 sfx:use', '1200 sfx:hit']);
        await flush();
        expect(settled).toEqual({ landed: true, at: 1200 });
    });

    it('applies our self effects with the log, and plays swings 2…n on the leader', async () => {
        const { clock, seen, turnEngine, playerAdapter, scene, send } = screen();
        const settled = watch(send(), clock);
        const event = resolved(
            SELF,
            [
                [{ targetEnemyId: 'enemy-1', damage: 4, hpAfter: 19 }],
                [{ targetEnemyId: 'enemy-1', damage: 5, hpAfter: 14 }],
            ],
            { self: { damage: 2 } },
        );
        call(scene, 'landOwnStrike', event);
        expect(seen.labels).toEqual(['300 4', `${ANIM_MS + HIT_MS} 5`]);
        await run(clock, 5000);
        // Swing 2 follows our predicted swing on the leader, the way a
        // teammate's ghost plays a multi-hit.
        expect(playerAdapter.playResolvedSwing).toHaveBeenCalledWith('down', 'Tackle');
        expect(seen.sounds).toEqual([
            '300 sfx:use', '300 sfx:hit', `${ANIM_MS} leader swings`,
            `${ANIM_MS + HIT_MS} sfx:use`, `${ANIM_MS + HIT_MS} sfx:hit`, `${ANIM_MS + HIT_MS} particle`,
        ]);
        expect(turnEngine.applyOwnStrikeSelf).toHaveBeenCalledWith({ damage: 2 });
        expect(settled).toEqual({ landed: true, at: 2 * ANIM_MS });
    });

    it('earns our own rank points with the log, from the action we sent and the host’s list (doc 87 §6)', async () => {
        const { clock, turnEngine, scene, send } = screen();
        send();
        call(scene, 'landOwnStrike', resolved(SELF, [[{ targetEnemyId: 'enemy-1', damage: 6, hpAfter: 17 }]], {
            foeHurtBy: ['Tackle'],
        }));
        expect(turnEngine.earnHostStrikeRanks).not.toHaveBeenCalled();
        await run(clock, 2000);
        expect(turnEngine.earnHostStrikeRanks).toHaveBeenCalledExactlyOnceWith(
            { type: 'attack', moveName: 'Tackle', direction: 'down' },
            ['Tackle'],
        );
    });

    it('a confused leader swings only when the event says where', async () => {
        const { clock, seen, playerAdapter, scene, send } = screen({ confused: true });
        const ticket = send({ vfx: [] });
        const settled = watch(ticket, clock);
        clock.advanceTo(500);
        expect(ticket?.swungTo()).toBeUndefined();
        expect(playerAdapter.playResolvedSwing).not.toHaveBeenCalled();
        call(scene, 'landOwnStrike', resolved(SELF, [[{ targetEnemyId: 'enemy-1', damage: 6, hpAfter: 17 }]], {
            direction: 'left',
        }));
        expect(playerAdapter.playResolvedSwing).toHaveBeenCalledWith('left', 'Tackle');
        await run(clock, 5000);
        expect(seen.labels).toEqual([`${500 + HIT_MS} 6`]);
        expect(settled).toEqual({ landed: true, at: 500 + ANIM_MS });
        // Where the engine looks for a trap the attack found.
        expect(ticket?.swungTo()).toBe('left');
    });

    it('a confused attack the host held (Nontraitor) swung nowhere', async () => {
        const { clock, scene, send } = screen({ confused: true });
        const ticket = send({ vfx: [] });
        call(scene, 'landOwnStrike', resolved(SELF, []));
        await run(clock, 2000);
        await expect(ticket?.settled).resolves.toBe(true);
        expect(ticket?.swungTo()).toBeUndefined();
    });

    it('remembers the charge a two-turn move left us holding', () => {
        const { clock, scene, playerAdapter, send } = screen();
        send({ action: { type: 'attack', moveName: 'Solar Beam', direction: 'down' } });
        call(scene, 'landOwnStrike', {
            ...resolved(SELF, [[]]),
            moveName: 'Solar Beam',
            log: [{ key: 'dungeon.log.combat.charging' }],
        });
        clock.advanceTo(1000);
        expect(playerAdapter.stats.charging).toEqual({ moveName: 'Solar Beam', direction: 'down' });
    });

    it('no answer in time: no number, the move did not go through, the gate opens', async () => {
        const { clock, seen, floorSync, turnEngine, scene, send } = screen();
        const settled = watch(send(), clock);
        await run(clock, BALANCE.strikeOutcomeTimeoutMs - 1);
        expect(settled).toEqual({});
        await run(clock, BALANCE.strikeOutcomeTimeoutMs);
        expect(settled).toEqual({ landed: false, at: BALANCE.strikeOutcomeTimeoutMs });
        expect(floorSync.abandonStrike).toHaveBeenCalledWith(SEQ);
        expect(seen.labels).toEqual([]);
        expect(seen.lines).toEqual([`${BALANCE.strikeOutcomeTimeoutMs} dungeon.log.party.strike-lost`]);

        // A late answer is still the floor's outcome: every copy takes it.
        call(scene, 'landOwnStrike', resolved(SELF, [[{ targetEnemyId: 'enemy-1', damage: 6, hpAfter: 17 }]]));
        expect(turnEngine.setReplicatedEnemyHp).toHaveBeenCalledWith('enemy-1', 17, HIT_MS, 6);
        expect(turnEngine.applyOwnStrikeSelf).not.toHaveBeenCalled();
        expect(turnEngine.earnHostStrikeRanks).not.toHaveBeenCalled();
    });

    it('a refusal ends the swing at once, with no number, and the timeout after it says nothing more', async () => {
        const { clock, seen, floorSync, scene, send } = screen();
        const settled = watch(send(), clock);
        clock.advanceTo(50);
        call(scene, 'loseOwnStrike', SEQ, 'allowance');
        await flush();
        expect(settled).toEqual({ landed: false, at: 50 });
        // The refusal released the spend itself; nothing to abandon.
        expect(floorSync.abandonStrike).not.toHaveBeenCalled();
        clock.advanceTo(BALANCE.strikeOutcomeTimeoutMs * 2);
        expect(seen.lines).toEqual(['50 dungeon.log.party.strike-lost']);
        expect(seen.labels).toEqual([]);
    });

    it('sends the moves a linked chain paid for', () => {
        const { floorSync, send } = screen();
        send({ paidMoves: ['Tackle', 'Growl'] });
        expect(floorSync.submitStrike).toHaveBeenCalledWith(
            expect.objectContaining({ moveName: 'Tackle', paidMoves: ['Tackle', 'Growl'] }),
        );
    });

    it('a strike that could not be sent has no ticket', () => {
        const { floorSync, send } = screen();
        floorSync.submitStrike.mockReturnValue(null as never);
        expect(send()).toBeNull();
    });

    it('a floor torn down under an unanswered strike ends its turn', async () => {
        const { clock, scene, send } = screen();
        const settled = watch(send(), clock);
        call(scene, 'dropOwnStrikes');
        await flush();
        expect(settled.landed).toBe(false);
    });
});

/**
 * §4.5: one event, three screens. The host renders a teammate's strike with
 * its engine already applied; an observer applies it to its copies; the
 * attacker draws it onto its own predicted swing. The numbers and lines must
 * be the same on all three — the owner's "112 on one screen, 23 on the
 * other" is exactly this failing.
 */
describe('one strike, every screen (doc 55 §4.5)', () => {
    afterEach(() => vi.restoreAllMocks());

    const hits: ReplicatedHit[][] = [
        [{ targetEnemyId: 'enemy-1', damage: 12, hpAfter: 11, status: ['burn'] }],
        [{ targetEnemyId: 'enemy-1', damage: 0, miss: true }],
        [{ targetEnemyId: 'enemy-1', damage: 112, hpAfter: 0, fainted: true }],
    ];
    const outcome = (seen: Seen) => ({
        numbers: seen.labels.map(label => label.split(' ')[1]),
        lines: seen.lines.map(line => line.split(' ')[1]),
    });

    it('host, observer and attacker draw identical numbers and lines', async () => {
        const host = screen();
        // The host's engine resolved it: its copy is already at the outcome.
        host.enemy.stats.hp = 0;
        call(host.scene, 'renderResolvedStrike', resolved('peer-a', hits), true);
        host.clock.advanceTo(10_000);

        const observer = screen();
        call(observer.scene, 'renderResolvedStrike', resolved('peer-a', hits), false);
        observer.clock.advanceTo(10_000);

        const attacker = screen();
        attacker.send();
        attacker.clock.advanceTo(40);
        call(attacker.scene, 'landOwnStrike', resolved(SELF, hits));
        await run(attacker.clock, 10_000);

        const expected = {
            numbers: ['12', '112'],
            lines: ['dungeon.log.combat.used-move-on', 'dungeon.log.combat.took-damage'],
        };
        expect(outcome(host.seen)).toEqual(expected);
        expect(outcome(observer.seen)).toEqual(expected);
        expect(outcome(attacker.seen)).toEqual(expected);
        // Off the host the effect lands on the copy quietly: its line is the
        // event's, which every screen printed once above. Its icon is drawn
        // when the hit lands on that screen, as its number is.
        for (const s of [observer, attacker]) {
            expect(s.turnEngine.applyReplicatedEnemyEffect)
                .toHaveBeenCalledWith('enemy-1', ['burn'], {}, { quiet: true, showInMs: expect.any(Number) });
        }
        expect(host.turnEngine.applyReplicatedEnemyEffect).not.toHaveBeenCalled();
    });

    it('blinks the target at the hit on every screen', () => {
        for (const hosting of [true, false]) {
            const s = screen();
            call(s.scene, 'renderResolvedStrike', resolved('peer-a', [hits[0]]), hosting);
            s.clock.advanceTo(HIT_MS - 1);
            expect(s.enemy.playDamageFlash).not.toHaveBeenCalled();
            s.clock.advanceTo(HIT_MS);
            expect(s.enemy.playDamageFlash).toHaveBeenCalledOnce();
        }
    });
});

describe('the host is the truth about every enemy (doc 55 §4.6)', () => {
    afterEach(() => vi.restoreAllMocks());

    const roster = (hp: number, defeated: string[] = []) => ({
        hosting: false,
        enemies: {
            'enemy-1': { pos: { x: 1, y: 2 }, dir: 'up', hp, species: 'Wingull', level: 7, shiny: false },
        },
        defeated,
    });

    it('resync revives a copy that died here while the host still has it standing', () => {
        const { enemy, scene } = screen();
        enemy.stats.hp = 0;
        call(scene, 'takeHostEnemyVitals', roster(9));
        expect(enemy.stats.hp).toBe(9);
        expect((scene as unknown as { enemies: unknown[] }).enemies).toContain(enemy);
    });

    it("takes the host's HP over a living copy, and leaves what the defeat path owns alone", () => {
        const living = screen();
        call(living.scene, 'takeHostEnemyVitals', roster(5));
        expect(living.enemy.stats.hp).toBe(5);

        // At 0 on the host but not yet defeated: its defeat is on its way.
        const dying = screen();
        call(dying.scene, 'takeHostEnemyVitals', roster(0));
        expect(dying.enemy.stats.hp).toBe(23);

        const defeated = screen();
        defeated.enemy.stats.hp = 0;
        call(defeated.scene, 'takeHostEnemyVitals', roster(9, ['enemy-1']));
        expect(defeated.enemy.stats.hp).toBe(0);
    });

    it("rebuilds a body we lost even when we thought we killed it", async () => {
        const s = screen();
        const place = vi.fn(() => Promise.resolve(null));
        Object.assign(s.scene, {
            entityGrid: {},
            placeSharedEnemy: place,
            creditedDefeats: new Set(['enemy-1']),
        });
        s.enemy.stats.hp = 0;
        Object.assign(s.turnEngine, { getAllEnemies: () => [] });
        await call(s.scene, 'repairEnemyRoster', roster(9));
        expect(place).toHaveBeenCalledOnce();
    });
});

describe('the swing gate, and a strike this screen resolves (doc 55 §4.6, doc 25)', () => {
    afterEach(() => vi.restoreAllMocks());

    // A spar: its seats resolve their own strikes, which go out as `attack`.
    it('on a spar the leader swings as ever, confused or not, and the strike goes out as the attack', () => {
        const spar = screen({ strikesViaHost: false, confused: true });
        expect(call(spar.scene, 'swingGate')).toBe('swing');
        call(spar.scene, 'mirrorStrikeToParty', {
            action: { type: 'attack', moveName: 'Tackle', direction: 'down' },
            vfx: VFX,
            sfx: { outcome: 'hit' },
            hitDelayMs: HIT_MS,
            animMs: ANIM_MS,
            followUp: false,
            hits: [],
            log: [],
        });
        expect(spar.floorSync.submitIntent).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'attack', moveName: 'Tackle', direction: 'down' }),
        );
        expect(spar.floorSync.submitStrike).not.toHaveBeenCalled();
    });

    // The floor host's own strike goes out as its `strikeResolved`. A
    // Struggle carries the regular attack's name, so no screen sets the
    // weather of the move it picked (a refused Hail), and is still a move for
    // EXP (owner 2026-12-07), as a guest's `strike.struggle` is.
    for (const [name, strike, regular] of [
        ['our Struggle: the regular attack\'s name, not regular', { struggle: true }, false],
        ['the regular attack: regular (the control)', {}, true],
    ] as const) {
        it(`as the floor host, ${name}`, () => {
            const s = screen({ strikesViaHost: false });
            const submitHostStrike = vi.fn();
            Object.assign(s.floorSync, { hostResolvesCombat: () => true, submitHostStrike });
            Object.assign(s.playerAdapter, { position: { x: 1, y: 1 } });
            call(s.scene, 'mirrorStrikeToParty', {
                action: { type: 'attack', direction: 'down' },
                vfx: VFX,
                sfx: { outcome: 'hit' },
                hitDelayMs: HIT_MS,
                animMs: ANIM_MS,
                followUp: false,
                hits: [],
                log: [],
                ...strike,
            });
            expect(submitHostStrike).toHaveBeenCalledWith(
                expect.objectContaining({ moveName: 'Tackle', regular }),
            );
        });
    }

    it('on a host-combat floor the gate defers a confused swing, and refuses one while catching up', () => {
        expect(call(screen({ confused: true }).scene, 'swingGate')).toBe('defer');
        expect(call(screen({ catchingUp: true }).scene, 'swingGate')).toBe('refuse');
        expect(call(screen().scene, 'swingGate')).toBe('swing');
    });
});
