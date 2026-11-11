import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AttackTimeline } from '../../../shared/lib/dungeon/turn-system/attack-timeline';
import { AppEvents, EventBus } from '../../../shared/events';
import { GhostStepQueue, ghostStepMs } from '../../../shared/lib/dungeon/ghost-step-queue';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * Doc 51 §2 (ticket 7), at the scene seam: a teammate's strike reaches us at
 * THEIR hit frame, and we replay it on their timeline from the moment our
 * copy of the swing starts. The order and offsets are `AttackTimeline`'s
 * (attack-timeline.spec.ts); these pin that the scene actually routes the
 * swing, the particles and sound, the idle, the damage number and the
 * faint through it — the four things that used to happen on arrival.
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

function harness() {
    const clock = new SceneClock();
    const beats: string[] = [];
    const log = (beat: string) => beats.push(`${clock.now} ${beat}`);
    const driver = {
        resolveAttackAnim: () => 'Attack',
        playAttack: vi.fn(() => log('swing')),
        playNamed: vi.fn(() => log('swing')),
        setIdle: vi.fn(() => log('idle')),
    };
    const ghost = {
        driver,
        direction: 'down',
        walking: false,
        steps: new GhostStepQueue({ now: () => clock.now }, { x: 1, y: 1 }),
    } as {
        driver: typeof driver; direction: string; walking: boolean; steps: GhostStepQueue; swinging?: boolean;
    };
    const enemy = {
        id: 'enemy-1',
        speciesName: 'Rattata',
        position: { x: 2, y: 1 },
        stats: { hp: 5, maxHp: 20 },
        playFaint: vi.fn(() => {
            log('faint');
            return Promise.resolve();
        }),
        destroy: vi.fn(),
    };
    let live = [enemy];
    const turnEngine = {
        applyWeatherMove: vi.fn(),
        getAllEnemies: () => live,
        getEntitiesById: (id: string) => live.find(e => e.id === id),
        findEnemyBody: (id: string) => live.find(e => e.id === id),
        removeEntity: vi.fn((entity: typeof enemy, opts?: { keepBody?: boolean }) => {
            live = live.filter(e => e !== entity);
            if (!opts?.keepBody) entity.destroy();
        }),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        time: { get now() { return clock.now; }, delayedCall: clock.delayedCall },
        attackTimeline: new AttackTimeline(
            { now: () => clock.now, after: (ms, run) => clock.delayedCall(ms, run) },
            2000,
        ),
        partyPresenceController: { ghosts: new Map([['peer-a', ghost]]) },
        faintingEnemies: new Map(),
        strikeFaints: new Map<string, number>(),
        enemies: live,
        turnEngine,
        dungeonTurnStore: { addMessage: () => undefined },
    }) as DungeonScene;

    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: { kind?: string }) => {
        if (event === AppEvents.PLAY_PARTICLE) log('particle');
        if (event === AppEvents.PLAY_BATTLE_SFX) log(`sfx:${data.kind}`);
        return true;
    }) as never);

    const strike = {
        peerId: 'peer-a',
        direction: 'right',
        moveName: 'Tackle',
        vfx: [{ particleKey: 'Tackle', animationType: 'melee', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } }],
        hitDelayMs: 300,
        animMs: 700,
        sfx: { outcome: 'hit' as const },
    };
    return { clock, beats, ghost, enemy, turnEngine, scene, strike };
}

describe("a teammate's strike on the observer's screen (doc 51 §2)", () => {
    afterEach(() => vi.restoreAllMocks());

    it('swings now, plays particles and sound at the hit, idles at the end', () => {
        const { clock, beats, scene, strike } = harness();
        call(scene, 'renderPeerAttack', strike);
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 swing', '300 sfx:use', '300 sfx:hit', '300 particle', '700 idle']);
    });

    it('a ghost still walking its queued steps swings when the queue drains, instead of never', () => {
        const { clock, beats, ghost, scene, strike } = harness();
        // Two steps from the ordered stream, then the strike that followed them
        ghost.walking = true;
        ghost.steps.push({ x: 2, y: 1 });
        ghost.steps.push({ x: 3, y: 1 });
        const lands = 2 * ghostStepMs({ x: 1, y: 1 }, { x: 2, y: 1 });
        expect(lands).toBe(500);
        call(scene, 'renderPeerAttack', strike);
        clock.advanceTo(3000);
        expect(beats).toEqual(['500 swing', '800 sfx:use', '800 sfx:hit', '800 particle', '1200 idle']);
        expect(ghost.walking).toBe(false);
        expect(ghost.swinging).toBe(false);
    });

    it('a KO leaves the board on arrival, and faints only when the strike lands', async () => {
        const { clock, beats, enemy, turnEngine, scene, strike } = harness();
        call(scene, 'renderPeerAttack', strike);
        clock.advanceTo(10);
        call(scene, 'removeReplicatedEnemy', 'enemy-1', 'peer-a');
        // Off the board at once — nothing may target or wait on it…
        expect(turnEngine.removeEntity).toHaveBeenCalledWith(enemy, { keepBody: true });
        expect(turnEngine.getAllEnemies()).toEqual([]);
        // …but the body is still up, and nothing fainted before the swing hit
        expect(enemy.destroy).not.toHaveBeenCalled();
        expect(beats).toEqual(['0 swing']);
        clock.advanceTo(2000);
        await Promise.resolve();
        await Promise.resolve();
        expect(beats).toEqual(['0 swing', '300 sfx:use', '300 sfx:hit', '300 particle', '300 faint', '700 idle']);
        expect(enemy.destroy).toHaveBeenCalledOnce();
    });

    it('a KO nobody is swinging for faints at once, not never', async () => {
        const { beats, enemy, scene } = harness();
        call(scene, 'removeReplicatedEnemy', 'enemy-1', undefined);
        await Promise.resolve();
        await Promise.resolve();
        expect(beats).toEqual(['0 faint']);
        expect(enemy.destroy).toHaveBeenCalledOnce();
    });
});

/**
 * Doc 55 §4.5 (ticket 6): a strike the floor host resolved arrives as ONE
 * `strikeResolved`, and every screen but the attacker's plays it on the same
 * timeline. The number is the HIT's damage (§5.5), never an HP delta; off the
 * host the outcome lands on our copies, on the host it already has.
 */
describe('a host-resolved strike on every other screen (doc 55 ticket 6)', () => {
    afterEach(() => vi.restoreAllMocks());

    function resolvedHarness() {
        const base = harness();
        const lines: string[] = [];
        const labels: { damage: number; at: number }[] = [];
        const turnEngine = Object.assign(base.turnEngine, {
            setReplicatedEnemyHp: vi.fn((id: string, hp: number, delay: number, label?: number) => {
                base.enemy.stats.hp = hp;
                if (label) labels.push({ damage: label, at: base.clock.now + delay });
            }),
            applyReplicatedEnemyEffect: vi.fn(),
            applyPeerAttackOnSelf: vi.fn(() => Promise.resolve()),
            setReplicatedEscortHp: vi.fn(),
        });
        Object.assign(base.scene, {
            session: { selfId: 'me' },
            lastEnemyHpSync: new Map<string, number>(),
            dungeonTurnStore: {
                addMessage: (line: string | { key: string }) => void lines.push(
                    `${base.clock.now} ${typeof line === 'string' ? line : line.key}`,
                ),
            },
        });
        const event = (hits: object[]) => ({
            kind: 'strikeResolved',
            peerId: 'peer-a',
            seq: 4,
            moveName: 'Tackle',
            direction: 'right',
            at: { x: 1, y: 1 },
            strikes: [{ vfx: base.strike.vfx, sfx: { outcome: 'hit' }, hits }],
            log: [{ key: 'dungeon.log.combat.attacked' }, { key: 'dungeon.log.combat.fainted' }],
            hitDelayMs: 300,
            animMs: 700,
        });
        return { ...base, turnEngine, lines, labels, event };
    }

    it("off the host: the hit's own damage at the hit, its HP and effects on our copy, the log with it", () => {
        const { clock, beats, scene, turnEngine, lines, labels, event } = resolvedHarness();
        call(scene, 'renderResolvedStrike', event([
            { targetEnemyId: 'enemy-1', damage: 112, hpAfter: 0, fainted: true, status: ['burn'] },
        ]), false);
        // Applied on arrival — the HP is shared state — but drawn at the hit.
        expect(turnEngine.setReplicatedEnemyHp).toHaveBeenCalledWith('enemy-1', 0, 300, 112);
        expect(labels).toEqual([{ damage: 112, at: 300 }]);
        // Quietly: the effect's line is in the event's log, printed once
        // below. Its icon waits for the hit like the number.
        expect(turnEngine.applyReplicatedEnemyEffect)
            .toHaveBeenCalledWith('enemy-1', ['burn'], {}, { quiet: true, showInMs: 300 });
        expect(lines).toEqual([]);
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 swing', '300 sfx:use', '300 sfx:hit', '300 particle', '700 idle']);
        expect(lines).toEqual(['300 dungeon.log.combat.attacked', '300 dungeon.log.combat.fainted']);
    });

    it('on the host: the number only — its engine already applied the outcome', () => {
        const { clock, scene, turnEngine, event } = resolvedHarness();
        const damaged: { damage: number; visualDelayMs?: number }[] = [];
        vi.mocked(EventBus.emit).mockImplementation(((name: string, data: { damage: number; visualDelayMs?: number }) => {
            if (name === AppEvents.ENTITY_DAMAGED) damaged.push(data);
            return true;
        }) as never);
        call(scene, 'renderResolvedStrike', event([
            { targetEnemyId: 'enemy-1', damage: 7, hpAfter: 0, fainted: true },
            { targetEnemyId: 'enemy-1', damage: 0, miss: true },
        ]), true);
        expect(turnEngine.setReplicatedEnemyHp).not.toHaveBeenCalled();
        expect(turnEngine.applyReplicatedEnemyEffect).not.toHaveBeenCalled();
        expect(damaged).toEqual([expect.objectContaining({ damage: 7, visualDelayMs: 300, replicated: true })]);
        clock.advanceTo(2000);
    });

    it('a KO the strike logged faints without a second line', async () => {
        const { clock, scene, enemy, lines, event } = resolvedHarness();
        call(scene, 'renderResolvedStrike', event([
            { targetEnemyId: 'enemy-1', damage: 9, hpAfter: 0, fainted: true },
        ]), false);
        call(scene, 'removeReplicatedEnemy', 'enemy-1', 'peer-a');
        clock.advanceTo(2000);
        await Promise.resolve();
        expect(enemy.playFaint).toHaveBeenCalledOnce();
        expect(lines.filter(line => line.endsWith('peer-defeated'))).toEqual([]);
    });

    it('a hit on our own leader is ours to take', () => {
        const { scene, turnEngine, event } = resolvedHarness();
        const hit = { targetPeerId: 'me', damage: 4, hpAfter: 11 };
        const done = call(scene, 'renderResolvedStrike', event([hit]), false);
        // Taken now; drawn once the swing reaches its hit frame here.
        expect(turnEngine.applyPeerAttackOnSelf).toHaveBeenCalledWith('peer-a', hit, 'Tackle', { index: 0, leadMs: 300 });
        expect(done).toBeInstanceOf(Promise);
    });
});

/**
 * #3268: an area move the floor host resolved lands its hits one at a time
 * on every other screen, as it does on the attacker's: hit `j` of a swing
 * `aoeHitStaggerMs(j)` after the first, with its own log lines
 * (`ReplicatedHit.logTo`). Only what is drawn waits; our copies take every
 * hit's outcome on arrival.
 */
describe('a host-resolved area strike on every other screen (#3268)', () => {
    afterEach(() => vi.restoreAllMocks());

    const STAGGER = BALANCE.aoeHitStaggerMs;
    const line = (key: string) => ({ key: `dungeon.log.combat.${key}` });

    function areaHarness() {
        const base = harness();
        const foes = [base.enemy, ...[2, 3].map(n => ({
            ...base.enemy,
            id: `enemy-${n}`,
            position: { x: 1 + n, y: 2 },
            stats: { hp: 20, maxHp: 20 },
            playFaint: vi.fn(() => {
                base.beats.push(`${base.clock.now} faint enemy-${n}`);
                return Promise.resolve();
            }),
            destroy: vi.fn(),
        }))];
        let live = [...foes];
        const lines: string[] = [];
        const numbers: string[] = [];
        const turnEngine = Object.assign(base.turnEngine, {
            getAllEnemies: () => live,
            getEntitiesById: (id: string) => live.find(e => e.id === id),
            findEnemyBody: (id: string) => live.find(e => e.id === id),
            removeEntity: vi.fn((entity: (typeof foes)[number]) => {
                live = live.filter(e => e !== entity);
            }),
            setReplicatedEnemyHp: vi.fn((id: string, hp: number, delay: number, label?: number) => {
                const foe = foes.find(e => e.id === id)!;
                foe.stats.hp = hp;
                numbers.push(`${base.clock.now + delay} ${id} -${label}`);
            }),
            applyReplicatedEnemyEffect: vi.fn(),
            applyPeerAttackOnSelf: vi.fn(() => Promise.resolve()),
            setReplicatedEscortHp: vi.fn(),
        });
        Object.assign(base.scene, {
            enemies: live,
            session: { selfId: 'me' },
            lastEnemyHpSync: new Map<string, number>(),
            dungeonTurnStore: {
                addMessage: (entry: { key: string }) => void lines.push(`${base.clock.now} ${entry.key.split('.').pop()}`),
            },
        });
        /** Surf from (1,1) onto three foes, each hit's lines its own. */
        const surf = (logTo: (number | undefined)[], hits?: object[]) => ({
            kind: 'strikeResolved',
            peerId: 'peer-a',
            seq: 9,
            moveName: 'Surf',
            direction: 'right',
            at: { x: 1, y: 1 },
            strikes: [{
                vfx: base.strike.vfx,
                sfx: { outcome: 'hit' },
                hits: (hits ?? [
                    { targetEnemyId: 'enemy-1', damage: 4, hpAfter: 1 },
                    { targetEnemyId: 'enemy-2', damage: 20, hpAfter: 0, fainted: true },
                    { targetEnemyId: 'enemy-3', damage: 6, hpAfter: 14 },
                ]).map((hit, i) => (logTo[i] === undefined ? hit : { ...hit, logTo: logTo[i] })),
            }],
            log: [line('used'), line('a'), line('b'), line('b-fainted'), line('c'), line('recoil')],
            hitDelayMs: 300,
            animMs: 700,
        });
        return { ...base, foes, turnEngine, lines, numbers, surf };
    }

    it("off the host: every hit's state on arrival, each number and its lines at its own stagger, the tail with the last", () => {
        const { clock, scene, foes, lines, numbers, surf } = areaHarness();
        call(scene, 'renderResolvedStrike', surf([2, 4, 5]), false);
        // The state is ours on arrival, the reducer's and the hash's.
        expect(foes.map(foe => foe.stats.hp)).toEqual([1, 0, 14]);
        expect(numbers).toEqual([`300 enemy-1 -4`, `${300 + STAGGER} enemy-2 -20`, `${300 + 2 * STAGGER} enemy-3 -6`]);
        expect(lines).toEqual([]);
        clock.advanceTo(2000);
        expect(lines).toEqual([
            '300 used', '300 a',
            `${300 + STAGGER} b`, `${300 + STAGGER} b-fainted`,
            `${300 + 2 * STAGGER} c`, `${300 + 2 * STAGGER} recoil`,
        ]);
    });

    it('an older host (no logTo): the hits still stagger, and the log prints as one block at the hit', () => {
        const { clock, scene, lines, numbers, surf } = areaHarness();
        call(scene, 'renderResolvedStrike', surf([]), false);
        expect(numbers.map(n => Number(n.split(' ')[0]))).toEqual([300, 300 + STAGGER, 300 + 2 * STAGGER]);
        clock.advanceTo(2000);
        expect(new Set(lines.map(l => l.split(' ')[0]))).toEqual(new Set(['300']));
        expect(lines).toHaveLength(6);
    });

    it("a hit without logTo has no lines of its own: they go with the next hit's", () => {
        const { clock, scene, lines, surf } = areaHarness();
        call(scene, 'renderResolvedStrike', surf([2, undefined, 5]), false);
        clock.advanceTo(2000);
        expect(lines).toEqual([
            '300 used', '300 a',
            `${300 + 2 * STAGGER} b`, `${300 + 2 * STAGGER} b-fainted`, `${300 + 2 * STAGGER} c`,
            `${300 + 2 * STAGGER} recoil`,
        ]);
    });

    it('a later target the strike knocked out faints after its own hit, not its swing’s first', async () => {
        const { clock, beats, scene, foes, surf } = areaHarness();
        call(scene, 'renderResolvedStrike', surf([2, 4, 5]), false);
        call(scene, 'removeReplicatedEnemy', 'enemy-2', 'peer-a');
        clock.advanceTo(2000);
        await Promise.resolve();
        expect(foes[1]!.playFaint).toHaveBeenCalledOnce();
        expect(beats.filter(beat => beat.includes('faint'))).toEqual([`${300 + STAGGER} faint enemy-2`]);
    });

    it('on the host: its engine already applied the hits, and the numbers still stagger', () => {
        const { clock, scene, turnEngine, surf } = areaHarness();
        const damaged: { entityId: string; visualDelayMs?: number }[] = [];
        vi.mocked(EventBus.emit).mockImplementation(((name: string, data: { entityId: string; visualDelayMs?: number }) => {
            if (name === AppEvents.ENTITY_DAMAGED) damaged.push(data);
            return true;
        }) as never);
        call(scene, 'renderResolvedStrike', surf([2, 4, 5]), true);
        expect(turnEngine.setReplicatedEnemyHp).not.toHaveBeenCalled();
        expect(damaged.map(d => [d.entityId, d.visualDelayMs])).toEqual([
            ['enemy-1', 300], ['enemy-2', 300 + STAGGER], ['enemy-3', 300 + 2 * STAGGER],
        ]);
        clock.advanceTo(2000);
    });

    it('an escort and our own leader wait their places too', () => {
        const { scene, turnEngine, surf } = areaHarness();
        const onUs = { targetPeerId: 'me', damage: 5, hpAfter: 9 };
        call(scene, 'renderResolvedStrike', surf([1, 2, 3], [
            { targetEnemyId: 'enemy-1', damage: 4, hpAfter: 1 },
            { targetEscortId: 'escort-m1', damage: 3, hpAfter: 7 },
            onUs,
        ]), false);
        expect(turnEngine.setReplicatedEscortHp).toHaveBeenCalledWith('escort-m1', 7, 300 + STAGGER);
        expect(turnEngine.applyPeerAttackOnSelf).toHaveBeenCalledWith('peer-a', { ...onUs, logTo: 3 }, 'Surf', {
            index: 2,
            leadMs: 300 + 2 * STAGGER,
        });
    });
});
