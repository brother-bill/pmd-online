import type Phaser from 'phaser';
import { vi } from 'vitest';
import { AppEvents, EventBus } from '../../../shared/events';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { impactDelayMs } from '../../dungeon/lib/turn-system/combat-resolver';
import { getPMDMove } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { LogWriter, logRoster, type ColosseumLogLine } from '../ui/colosseum-log.model';
import { LogPacer } from '../ui/colosseum-log-pacer';
import type { ShownEvent } from '../services/colosseum-shown';
import { ColosseumPresenter, planSource, type BoutStaging, type ColosseumSpeed } from './colosseum-presenter';
import { freezeSceneClock } from './colosseum-pause';
import { openBout } from '../services/colosseum-run.service';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import type { ColosseumFighterSpec } from '../lib/colosseum-types';
import { fallbackParticleKeyForType } from '../../../shared/config/type-particle-fallback';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';

/**
 * The presenter on a hand-cranked clock: the battle log's timing (owner
 * 2026-10-27, "should be animating in": a line lands when its hit plays, at
 * every speed) and a paused bout (playback waits and resumes exactly where
 * it stopped). The scene double is the slice the presenter touches: a
 * clock whose timers advance by frame delta, as Phaser's does, a tween
 * manager on the same frames, and display objects that answer every setter.
 * Fighters load no sheets (the loader refuses), so each strike times off the
 * wave's beat and no sprite animation is involved.
 */

const FRAME_MS = 10;

/**
 * A display object that answers every method (returning itself, so setters
 * chain) and every property (another such object), and keeps what is
 * assigned to it plus position, alpha and visibility.
 */
function stubObject(parent?: unknown): unknown {
    const state: Record<string, unknown> = { x: 0, y: 0, alpha: 1, visible: true };
    const proxy: unknown = new Proxy(function () {}, {
        apply: () => parent ?? proxy,
        set(_t, key, value) {
            state[String(key)] = value;
            return true;
        },
        get(_t, key) {
            if (typeof key === 'symbol' || key === 'then') return undefined;
            if (key in state) return state[key];
            if (key === 'setPosition') {
                return (x: number, y: number) => {
                    state['x'] = x;
                    state['y'] = y;
                    return proxy;
                };
            }
            if (key === 'setAlpha') {
                return (a: number) => {
                    state['alpha'] = a;
                    return proxy;
                };
            }
            if (key === 'setVisible') {
                return (v: boolean) => {
                    state['visible'] = v;
                    return proxy;
                };
            }
            const child = stubObject(proxy);
            state[key] = child;
            return child;
        },
    });
    return proxy;
}

interface Pending {
    left: number;
    run: () => void;
}

interface TweenConfig {
    targets: object | object[];
    duration?: number;
    delay?: number;
    onUpdate?: () => void;
    onComplete?: () => void;
    [prop: string]: unknown;
}

const TWEEN_KEYS = new Set(['targets', 'duration', 'delay', 'ease', 'onUpdate', 'onComplete', 'yoyo', 'repeat']);

function fakeScene() {
    let timers: Pending[] = [];
    let tweens: Pending[] = [];
    const time = {
        now: 0,
        paused: false,
        delayedCall(ms: number, run: () => void) {
            timers.push({ left: ms, run });
        },
    };
    const tweenManager = {
        paused: false,
        pauseAll() {
            tweenManager.paused = true;
        },
        resumeAll() {
            tweenManager.paused = false;
        },
        add(config: TweenConfig) {
            const entry: Pending = {
                left: (config.duration ?? 0) + (config.delay ?? 0),
                run: () => {
                    const targets = Array.isArray(config.targets) ? config.targets : [config.targets];
                    for (const t of targets) {
                        for (const [k, v] of Object.entries(config)) {
                            if (!TWEEN_KEYS.has(k) && typeof v === 'number') (t as Record<string, unknown>)[k] = v;
                        }
                    }
                    config.onUpdate?.();
                    config.onComplete?.();
                },
            };
            tweens.push(entry);
            return {
                stop: () => {
                    tweens = tweens.filter(e => e !== entry);
                },
            };
        },
    };
    const scene = {
        time,
        tweens: tweenManager,
        add: { graphics: () => stubObject(), image: () => stubObject(), text: () => stubObject(), sprite: () => stubObject() },
        make: { graphics: () => stubObject() },
        textures: { exists: () => true },
        cameras: { main: { zoom: 3 } },
        children: { list: [] as unknown[] },
        events: { on() {}, off() {}, once() {} },
    };
    /** One frame: the clock moves; unpaused timers and tweens advance by its delta. */
    const step = () => {
        time.now += FRAME_MS;
        const due: Pending[] = [];
        if (!time.paused) {
            for (const t of timers) t.left -= FRAME_MS;
            due.push(...timers.filter(t => t.left <= 0));
            timers = timers.filter(t => t.left > 0);
        }
        if (!tweenManager.paused) {
            for (const t of tweens) t.left -= FRAME_MS;
            due.push(...tweens.filter(t => t.left <= 0));
            tweens = tweens.filter(t => t.left > 0);
        }
        for (const d of due) d.run();
    };
    return { scene, time, step };
}

/** Let every promise continuation the last frame queued run. */
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

const fighter = (id: string, species: string, x: number, direction: 'left' | 'right', hp: number) => ({
    id,
    speciesName: species,
    position: { x, y: 2 },
    direction,
    moves: ['Ember', 'Tackle'],
    stats: { hp, maxHp: hp },
    statuses: [],
});

const STAGING: BoutStaging = {
    opening: [fighter('r0', 'Charmander', 1, 'right', 20), fighter('b0', 'Bulbasaur', 5, 'left', 20)] as unknown as BoutStaging['opening'],
    sides: new Map([
        ['r0', 'red'],
        ['b0', 'blue'],
    ]),
    backed: 'red',
};

/** Turn 1: Ember hits (a projectile, four tiles), Tackle misses. Turn 2: the knock-out. */
const TURNS: ShownEvent[][] = [
    [
        { k: 'turn', n: 1, hash: 0, hp: { r0: 20, b0: 14 } },
        { k: 'strike', id: 'r0', move: 'Ember', dir: 'right', hits: [{ id: 'b0', dmg: 6, hp: 14 }] },
        { k: 'strike', id: 'b0', move: 'Tackle', dir: 'left', hits: [{ id: 'r0', dmg: 0, miss: true }] },
    ],
    [
        { k: 'turn', n: 2, hash: 0, hp: { r0: 20 } },
        { k: 'strike', id: 'r0', move: 'Ember', dir: 'right', hits: [{ id: 'b0', dmg: 14, hp: 0 }] },
        { k: 'faint', id: 'b0', by: 'r0' },
        { k: 'end', winner: 'red', reason: 'ko' },
    ],
];

const FLIGHT_MS = impactDelayMs('projectile', { x: 1, y: 2 }, { x: 5, y: 2 });

interface Landed {
    kind: ColosseumLogLine['kind'];
    /** Playback ms since the bout began (the clock less any pause). */
    at: number;
}

/** A piece of a turn the presenter reported on screen (`PlayHooks.onShown`), and when. */
interface Shown {
    event: ShownEvent;
    hit?: number;
    at: number;
}

interface Frame {
    presenter: ColosseumPresenter;
    t: number;
    landed: Landed[];
}

/**
 * Stage the bout and play it to its end, frame by frame, with the scene's
 * own wiring (`ColosseumScene.playBout`): a LogPacer fed by the presenter's
 * turn and per-hit hooks. `onFrame` may pause; paused frames are not
 * counted in `at`.
 */
async function playBout(speed: ColosseumSpeed, onFrame?: (ctx: Frame) => void, bout: { staging: BoutStaging; turns: ShownEvent[][] } = { staging: STAGING, turns: TURNS }) {
    const { scene, time, step } = fakeScene();
    const loader = { loadPokemon: () => Promise.reject(new Error('no sheets in a spec')) } as unknown as PokemonLoaderService;
    const presenter = new ColosseumPresenter(scene as unknown as Phaser.Scene, { pokemonLoader: loader, isActive: () => true, freeLeftSheets: () => undefined }, {
        offset: { x: 0, y: 0 },
        speed,
        reducedMotion: true,
        gates: { westX: 0, eastX: 7, midY: 2 },
    });
    const staged = presenter.stage(bout.staging);
    while (await Promise.race([staged.then(() => true), settle().then(() => false)]) === false) step();

    const landed: Landed[] = [];
    const shown: Shown[] = [];
    const turnsPlayed: number[] = [];
    let pausedMs = 0;
    const start = time.now;
    const playback = () => time.now - start - pausedMs;
    const writer = new LogWriter(logRoster(bout.staging.opening, bout.staging.sides));
    const pacer = new LogPacer(lines => landed.push(...lines.map(l => ({ kind: l.kind, at: playback() }))));
    let done = false;
    const played = presenter
        .play(planSource({ turns: bout.turns }), {
            onTurn: (n, events) => pacer.begin(events, writer.turnCued(events, n)),
            onShown: (event, hit) => {
                shown.push({ event, hit, at: playback() });
                pacer.shown(event, hit);
            },
            onTurnPlayed: () => {
                turnsPlayed.push(playback());
                pacer.end();
            },
        })
        .then(end => {
            done = true;
            return end;
        });
    for (let frames = 0; !done && frames < 5000; frames++) {
        await settle();
        onFrame?.({ presenter, t: playback(), landed });
        // A frame stepped while paused is not playback time.
        const pausedFrame = presenter.paused;
        step();
        if (pausedFrame) pausedMs += FRAME_MS;
    }
    const end = await played;
    return { landed, shown, turnsPlayed, end, presenter, scene };
}

const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(2 * FRAME_MS);

describe('the battle log keeps pace with the field', () => {
    for (const speed of [1, 2, 3] as const) {
        it(`at ${speed}x, a hit's line lands with its blow, not when the turn ends`, async () => {
            const { landed, turnsPlayed, end } = await playBout(speed);
            expect(end?.winner).toBe('red');
            expect(landed.map(l => l.kind)).toEqual(['turn', 'hit', 'miss', 'turn', 'hit', 'ko', 'endWin']);
            const beats = BALANCE.colosseumPresenter.speeds[speed];
            // No sheet: the hit frame is 35% of the wave's beat, then the ember's flight.
            const hitFrame = beats.waveMs * 0.35;
            near(landed[0]!.at, 0);
            near(landed[1]!.at, hitFrame + FLIGHT_MS);
            // Long before the turn is over, and the miss with its own (second) wave.
            expect(landed[1]!.at).toBeLessThan(landed[2]!.at);
            expect(landed[2]!.at).toBeLessThanOrEqual(turnsPlayed[0]!);
            expect(landed[1]!.at).toBeLessThan(turnsPlayed[0]! - beats.waveMs / 2);
            // The knock-out (and the end with it) when the body falls, after the hit's flash.
            expect(landed[5]!.at).toBeGreaterThan(landed[4]!.at);
            expect(landed[6]!.at).toBe(landed[5]!.at);
            expect(landed[5]!.at).toBeLessThanOrEqual(turnsPlayed[1]!);
        });
    }

    it('lands lines sooner at 3x than at 1x, in the same order', async () => {
        const slow = await playBout(1);
        const fast = await playBout(3);
        expect(fast.landed.map(l => l.kind)).toEqual(slow.landed.map(l => l.kind));
        expect(fast.landed[1]!.at).toBeLessThan(slow.landed[1]!.at);
        expect(fast.turnsPlayed[1]!).toBeLessThan(slow.turnsPlayed[1]!);
    });
});

describe('a move whose type its user’s form changes (doc 109 §11)', () => {
    it.each(FORME_MOVES)('$move of a stored $forme draws the $type effect', async c => {
        const drawn: (string | undefined)[] = [];
        const listen = (data: { fallbackKey?: string }) => void drawn.push(data.fallbackKey);
        EventBus.on(AppEvents.PLAY_PARTICLE, listen);
        const cast = async (species: string) => {
            drawn.length = 0;
            await playBout(1, undefined, {
                staging: { ...STAGING, opening: [fighter('r0', species, 4, 'right', 20), fighter('b0', 'Bulbasaur', 5, 'left', 20)] as unknown as BoutStaging['opening'] },
                turns: [[
                    { k: 'turn', n: 1, hash: 0, hp: { b0: 14 } },
                    { k: 'strike', id: 'r0', move: c.move, dir: 'right', hits: [{ id: 'b0', dmg: 6, hp: 14 }] },
                ]],
            });
            return [...drawn];
        };
        expect(await cast(c.forme)).toEqual([fallbackParticleKeyForType(c.type)]);
        expect(await cast(c.species)).toEqual([fallbackParticleKeyForType(c.plain)]);
        EventBus.off(AppEvents.PLAY_PARTICLE, listen);
    });

    it('a strike with a type of its own draws that one', async () => {
        const drawn: (string | undefined)[] = [];
        const listen = (data: { fallbackKey?: string }) => void drawn.push(data.fallbackKey);
        EventBus.on(AppEvents.PLAY_PARTICLE, listen);
        await playBout(1, undefined, {
            staging: { ...STAGING, opening: [fighter('r0', 'Oricorio', 4, 'right', 20), fighter('b0', 'Bulbasaur', 5, 'left', 20)] as unknown as BoutStaging['opening'] },
            turns: [[
                { k: 'turn', n: 1, hash: 0, hp: { b0: 14 } },
                { k: 'strike', id: 'r0', move: 'Revelation Dance', dir: 'right', type: 'Ghost', hits: [{ id: 'b0', dmg: 6, hp: 14 }] },
            ]],
        });
        EventBus.off(AppEvents.PLAY_PARTICLE, listen);
        expect(drawn).toEqual([fallbackParticleKeyForType('Ghost')]);
    });
});

describe('an area move plays its targets one at a time (doc 64 §11.3, §11.4)', () => {
    /** Snorunt in the west; three Pikachu (Static) at different ranges to the east. */
    const at = (id: string, species: string, x: number, y: number, direction: 'left' | 'right') => ({ ...fighter(id, species, x, direction, 30), position: { x, y } });
    const SNOW_STAGING: BoutStaging = {
        opening: [at('r0', 'Snorunt', 1, 2, 'right'), at('b0', 'Pikachu', 4, 2, 'left'), at('b1', 'Pikachu', 5, 1, 'left'), at('b2', 'Pikachu', 6, 3, 'left')] as unknown as BoutStaging['opening'],
        sides: new Map([
            ['r0', 'red'],
            ['b0', 'blue'],
            ['b1', 'blue'],
            ['b2', 'blue'],
        ]),
        backed: 'red',
    };
    const TARGETS = ['b0', 'b1', 'b2'] as const;
    const flight = (id: string) => {
        const t = SNOW_STAGING.opening.find(e => e.id === id)!.position;
        return impactDelayMs(getPMDMove('Powder Snow').animationType, { x: 1, y: 2 }, t);
    };

    /** Powder Snow on all three; the second Pikachu's Static paralyses Snorunt. */
    const PARALYSED: ShownEvent[][] = [
        [
            { k: 'turn', n: 1, hash: 0, hp: { r0: 30, b0: 24, b1: 24, b2: 24 }, st: { r0: ['paralysis'] } },
            {
                k: 'strike',
                id: 'r0',
                move: 'Powder Snow',
                dir: 'right',
                hits: [
                    { id: 'b0', dmg: 6, hp: 24 },
                    { id: 'b1', dmg: 6, hp: 24, order: 1, selfStatus: ['paralysis'], selfAbility: 'Static' },
                    { id: 'b2', dmg: 6, hp: 24, order: 2 },
                ],
            },
        ],
    ];

    /** The same, into Rough Skin with Snorunt on 1 HP: the first hit knocks it out, and the sim hit no one after. */
    const ROUGH: ShownEvent[][] = [
        [
            { k: 'turn', n: 1, hash: 0, hp: { b0: 24, b1: 30, b2: 30 } },
            { k: 'strike', id: 'r0', move: 'Powder Snow', dir: 'right', hits: [{ id: 'b0', dmg: 6, hp: 24, selfHp: 0, selfDmg: 1, selfAbility: 'Rough Skin' }] },
            { k: 'faint', id: 'r0' },
            { k: 'end', winner: 'blue', reason: 'ko' },
        ],
    ];

    const fighters = (p: ColosseumPresenter) => (p as unknown as { fighters: Map<string, { statuses?: string[] }> }).fighters;

    for (const speed of [1, 3] as const) {
        it(`at ${speed}x, lands the hits in the sim's order, each its stagger after the last`, async () => {
            const beats = BALANCE.colosseumPresenter.speeds[speed];
            const { shown, landed } = await playBout(speed, undefined, { staging: SNOW_STAGING, turns: PARALYSED });
            const hits = shown.filter(s => s.event.k === 'strike' && s.hit !== undefined);
            expect(hits.map(s => s.hit)).toEqual([0, 1, 2]);
            const swing = shown.find(s => s.event.k === 'strike' && s.hit === undefined)!;
            // No sheet: the hit frame is 35% of the wave's beat.
            near(swing.at, beats.waveMs * 0.35);
            const stagger = BALANCE.aoeHitStaggerMs / beats.animScale;
            hits.forEach((s, j) => near(s.at - swing.at - flight(TARGETS[j]!), j * stagger));
            // Faster at 3x: 80 ms apart at 1x, 40 at 3x.
            expect(Math.round(stagger)).toBe(speed === 1 ? 80 : 40);
            // Each hit's line with its own blow.
            const hitLines = landed.filter(l => l.kind === 'hit');
            hitLines.forEach((l, j) => near(l.at, hits[j]!.at));
            const statusBy = landed.find(l => l.kind === 'statusBy')!;
            near(statusBy.at, hits[1]!.at);
        });
    }

    it('shows the attacker\'s paralysis badge at the hit that laid it, not before and not at the turn\'s end', async () => {
        const seen: { t: number; st: readonly string[] }[] = [];
        const { shown, turnsPlayed } = await playBout(1, ({ presenter, t }) => seen.push({ t, st: [...(fighters(presenter).get('r0')?.statuses ?? [])] }), {
            staging: SNOW_STAGING,
            turns: PARALYSED,
        });
        const hits = shown.filter(s => s.event.k === 'strike' && s.hit !== undefined);
        const first = seen.find(s => s.st.includes('paralysis'))!;
        expect(first).toBeDefined();
        expect(first.t).toBeGreaterThan(hits[0]!.at);
        near(first.t, hits[1]!.at);
        expect(first.t).toBeLessThan(hits[2]!.at);
        expect(first.t).toBeLessThan(turnsPlayed[0]!);
    });

    it('drops an attacker Rough Skin knocked out at that hit, and leaves the later targets untouched', async () => {
        const hp: Record<string, number | undefined>[] = [];
        /** Per frame: each body's live numbers. */
        const numbers: Map<string, number[]>[] = [];
        const { shown, end, presenter } = await playBout(
            1,
            ({ presenter: p }) => {
                hp.push(Object.fromEntries(['r0', 'b1', 'b2'].map(id => [id, p.fighterView(id)?.hp])));
                const frame = new Map<string, number[]>();
                for (const l of (p as unknown as { pool: { busy: boolean; owner?: string; value: number }[] }).pool) {
                    if (l.busy && l.owner) frame.set(l.owner, [...(frame.get(l.owner) ?? []), l.value]);
                }
                numbers.push(frame);
            },
            { staging: SNOW_STAGING, turns: ROUGH },
        );
        expect(end?.winner).toBe('blue');
        const hit = shown.find(s => s.event.k === 'strike' && s.hit === 0)!;
        const fall = shown.find(s => s.event.k === 'faint' && s.event.id === 'r0')!;
        // One hit, then the attacker falls after its own flash, in the strike, not at the wave's sweep.
        expect(shown.filter(s => s.event.k === 'strike' && s.hit !== undefined)).toHaveLength(1);
        expect(fall.at).toBeGreaterThan(hit.at);
        expect(presenter.fighterView('r0')?.alive).toBe(false);
        // Its own number, over its own body, beside the chip it dealt: the
        // medium tier reduced motion plays keeps every number (#1214), so
        // Pikachu's 6 floats too, and the Rough Skin's 1 is a second label on
        // a different body, never merged into the first.
        expect(numbers.some(f => f.get('b0')?.join() === '6' && f.get('r0')?.join() === '1')).toBe(true);
        expect(numbers.every(f => [...f.keys()].every(id => id === 'b0' || id === 'r0'))).toBe(true);
        expect(presenter.frameStats()).toMatchObject({ numbersPeak: 2, numbersShown: 2 });
        // Its bar took the Rough Skin at the hit, and the targets after it never moved.
        expect(hp.every(h => h['b1'] === 30 && h['b2'] === 30)).toBe(true);
        expect(presenter.fighterView('b1')).toMatchObject({ hp: 30, alive: true });
        expect(presenter.fighterView('b2')).toMatchObject({ hp: 30, alive: true });
    });
});

describe('a paused bout', () => {
    const PAUSE_MS = 4000;

    /** Pause at `when` (playback ms) for PAUSE_MS of frames, the scene's way: the gate and the freeze. */
    function pauseAt(when: (ctx: { t: number; landed: Landed[] }) => boolean) {
        let thaw: (() => void) | null = null;
        let pausedFor = 0;
        let used = false;
        const seen: { landed: number; hp: number | undefined }[] = [];
        return {
            seen,
            onFrame: (ctx: Frame) => {
                const p = ctx.presenter;
                if (!used && when(ctx)) {
                    used = true;
                    p.setPaused(true);
                    thaw = freezeSceneClock((p as unknown as { scene: Parameters<typeof freezeSceneClock>[0] }).scene);
                }
                if (p.paused) {
                    seen.push({ landed: ctx.landed.length, hp: p.fighterView('b0')?.hp });
                    pausedFor += FRAME_MS;
                    if (pausedFor >= PAUSE_MS) {
                        p.setPaused(false);
                        thaw?.();
                    }
                }
            },
        };
    }

    const beats = BALANCE.colosseumPresenter.speeds[1];
    const PAUSES = [
        // Mid-swing: the hit frame is still to come, and the flight after it.
        ['before the hit frame', beats.waveMs * 0.35 * 0.5],
        // Mid-flight: the ember has left, its number and line not yet landed.
        ['between the hit frame and the landing', beats.waveMs * 0.35 + FLIGHT_MS / 2],
    ] as const;
    for (const [moment, at] of PAUSES) {
        it(`holds the field ${moment}, and plays on from there on resume`, async () => {
            const plain = await playBout(1);
            const pause = pauseAt(({ t }) => t >= at);
            const paused = await playBout(1, pause.onFrame);
            expect(pause.seen.length).toBeGreaterThanOrEqual(PAUSE_MS / FRAME_MS);
            // Nothing new landed and no HP moved while paused.
            expect(new Set(pause.seen.map(s => s.landed))).toEqual(new Set([1]));
            expect(new Set(pause.seen.map(s => s.hp))).toEqual(new Set([20]));
            // And the bout plays out exactly as it would have, in playback
            // time: the ember still flies its flight after its hit frame.
            expect(paused.landed).toEqual(plain.landed);
            expect(paused.turnsPlayed).toEqual(plain.turnsPlayed);
            expect(paused.end).toEqual(plain.end);
        });
    }

    it('holds the rest of the turn and the next one until resumed, with the sim\'s result unchanged', async () => {
        const plain = await playBout(2);
        const pause = pauseAt(({ landed }) => landed.length === 3);
        const paused = await playBout(2, pause.onFrame);
        // The second turn's header waited out the pause.
        expect(new Set(pause.seen.map(s => s.landed))).toEqual(new Set([3]));
        expect(paused.landed).toEqual(plain.landed);
        expect(paused.end).toEqual(plain.end);
    });
});

describe('a hit in the Colosseum moves no camera', () => {
    /** The drawn top above each sheet's origin: the Hurt pose stands taller than Idle, as many sheets do. */
    const RISE = { Idle: 20, Hurt: 36 } as const;

    /**
     * A fighter sprite and its driver: the presenter's measure reads the head
     * from the sheet showing (`chatBubbleAnchor` falls back to the frame's
     * origin when a sheet has no atlas to read), and the driver swaps sheets.
     */
    function bodyFor(at: { x: number; y: number }) {
        const sprite = stubObject() as Record<string, unknown>;
        const sheets = { Idle: { key: 'Idle_0' }, Hurt: { key: 'Hurt_0' } };
        const show = (pose: keyof typeof RISE) => {
            sprite['texture'] = sheets[pose];
            sprite['displayOriginY'] = RISE[pose];
        };
        Object.assign(sprite, { x: at.x, y: at.y, height: 64, width: 64, displayOriginX: 32, scaleX: 1, scaleY: 1, frame: { name: '0' }, anims: { currentAnim: null, timeScale: 1 } });
        show('Idle');
        const poses: string[] = [];
        const driver = {
            resolveAttackAnim: () => undefined,
            getAttackHitDelayMs: () => 0,
            getAnimDurationMs: () => 0,
            hasAnimation: () => true,
            playNamed: (name: string) => {
                poses.push(name);
                if (name === 'Hurt') show('Hurt');
            },
            setIdle: () => show('Idle'),
            playWalk: () => {},
        };
        return { sprite, driver, poses };
    }

    it('lands a hit with its flash, Hurt pose and number, and the action camera\'s frame holds still', async () => {
        const { scene, time, step } = fakeScene();
        const cameraCalls: string[] = [];
        const camera: unknown = new Proxy(
            { zoom: 3 },
            {
                get(target, key) {
                    if (key in target) return (target as Record<string | symbol, unknown>)[key];
                    return () => {
                        cameraCalls.push(String(key));
                        return camera;
                    };
                },
            },
        );
        (scene.cameras as { main: unknown }).main = camera;
        const loader = { loadPokemon: () => Promise.reject(new Error('no sheets in a spec')) } as unknown as PokemonLoaderService;
        const presenter = new ColosseumPresenter(scene as unknown as Phaser.Scene, { pokemonLoader: loader, isActive: () => true, freeLeftSheets: () => undefined }, {
            offset: { x: 0, y: 0 },
            speed: 1,
            reducedMotion: false,
            gates: { westX: 0, eastX: 7, midY: 2 },
        });
        const staged = presenter.stage(STAGING);
        while (await Promise.race([staged.then(() => true), settle().then(() => false)]) === false) step();

        // Give both fighters a body standing on its mark.
        type Body = ReturnType<typeof bodyFor>;
        const fighters = (presenter as unknown as { fighters: Map<string, { ring: { x: number; y: number }; sprite: unknown; driver: unknown }> }).fighters;
        const bodies = new Map<string, Body>();
        for (const [id, f] of fighters) {
            const body = bodyFor({ x: f.ring.x, y: f.ring.y - 8 });
            f.sprite = body.sprite;
            f.driver = body.driver;
            bodies.set(id, body);
        }

        const frames: { bounds: ReturnType<ColosseumPresenter['aliveBounds']>; alpha: unknown; hp: number | undefined }[] = [];
        let done = false;
        const played = presenter.play(planSource({ turns: [TURNS[0]!] }), {}).then(() => (done = true));
        for (let n = 0; !done && n < 5000; n++) {
            await settle();
            presenter.update(time.now, FRAME_MS);
            frames.push({ bounds: presenter.aliveBounds(), alpha: bodies.get('b0')!.sprite['alpha'], hp: presenter.fighterView('b0')?.hp });
            step();
        }
        await played;

        // The blow landed, with the feedback that stays on the fighter.
        expect(presenter.fighterView('b0')?.hp).toBe(14);
        expect(bodies.get('b0')!.poses).toContain('Hurt');
        expect(frames.some(f => f.alpha === 0)).toBe(true);
        expect(presenter.frameStats().numbersPeak).toBe(1);
        // No camera call at all, so no shake, and the box the action camera
        // frames is the same on every frame, through the swing, the Hurt pose
        // (taller than Idle) and each blink of the flash.
        expect(cameraCalls).toEqual([]);
        const first = frames[0]!.bounds;
        expect(first).not.toBeNull();
        for (const f of frames) expect(f.bounds).toEqual(first);
    });
});

describe('an area move lands a number and its particle on every body it reached', () => {
    const at = (id: string, species: string, x: number, y: number, direction: 'left' | 'right') => ({
        ...fighter(id, species, x, direction, 30),
        position: { x, y },
    });
    const AREA: BoutStaging = {
        opening: [
            at('r0', 'Articuno', 1, 2, 'right'),
            at('r1', 'Hitmonlee', 1, 4, 'right'),
            at('b0', 'Bulbasaur', 5, 1, 'left'),
            at('b1', 'Squirtle', 5, 2, 'left'),
            at('b2', 'Pidgey', 6, 4, 'left'),
        ] as unknown as BoutStaging['opening'],
        sides: new Map([
            ['r0', 'red'],
            ['r1', 'red'],
            ['b0', 'blue'],
            ['b1', 'blue'],
            ['b2', 'blue'],
        ]),
        backed: 'red',
    };
    /**
     * Wave 1: Powder Snow from r0 reaches all three of Blue. Wave 2 (b2 is
     * busy in wave 1): Double Kick from r1 lands twice on b2 at once.
     */
    const TURN: ShownEvent[] = [
        { k: 'turn', n: 1, hash: 0 },
        {
            k: 'strike',
            id: 'r0',
            move: 'Powder Snow',
            dir: 'right',
            hits: [
                { id: 'b0', dmg: 5, hp: 25 },
                { id: 'b1', dmg: 6, hp: 24 },
                { id: 'b2', dmg: 7, hp: 23 },
            ],
        },
        {
            k: 'strike',
            id: 'r1',
            move: 'Double Kick',
            dir: 'right',
            hits: [
                { id: 'b2', dmg: 3, hp: 20 },
                { id: 'b2', dmg: 4, hp: 16 },
            ],
        },
    ];

    it('one number per target (a double hit on one body adds up), and Powder Snow plays on each', async () => {
        const particles: { key: string; worldX: number; worldY: number }[] = [];
        const emit = EventBus.emit.bind(EventBus);
        const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: { key: string; worldX: number; worldY: number }) => {
            if (event === AppEvents.PLAY_PARTICLE) particles.push(data);
            return emit(event as never, data as never);
        }) as never);
        try {
            const { scene, step } = fakeScene();
            const loader = { loadPokemon: () => Promise.reject(new Error('no sheets in a spec')) } as unknown as PokemonLoaderService;
            const presenter = new ColosseumPresenter(scene as unknown as Phaser.Scene, { pokemonLoader: loader, isActive: () => true, freeLeftSheets: () => undefined }, {
                offset: { x: 0, y: 0 },
                speed: 1,
                reducedMotion: false,
                gates: { westX: 0, eastX: 7, midY: 2 },
            });
            const staged = presenter.stage(AREA);
            while (await Promise.race([staged.then(() => true), settle().then(() => false)]) === false) step();

            const pool = (presenter as unknown as { pool: { busy: boolean; owner?: string; value: number }[] }).pool;
            /** Per frame: each body's live numbers. */
            const seen: Map<string, number[]>[] = [];
            let done = false;
            const played = presenter.play(planSource({ turns: [TURN] }), {}).then(() => (done = true));
            for (let n = 0; !done && n < 5000; n++) {
                await settle();
                const frame = new Map<string, number[]>();
                for (const l of pool) if (l.busy && l.owner) frame.set(l.owner, [...(frame.get(l.owner) ?? []), l.value]);
                seen.push(frame);
                step();
            }
            await played;

            // The three snow hits each float their own number, together.
            expect(seen.some(f => f.get('b0')?.[0] === 5 && f.get('b1')?.[0] === 6 && f.get('b2')?.[0] === 7)).toBe(true);
            // The double kick's two blows land as ONE number of 7, over the
            // snow's 7 still floating there: never two numbers drawn on one spot.
            expect(seen.some(f => (f.get('b2') ?? []).sort().join() === '7,7')).toBe(true);
            expect(seen.every(f => (f.get('b2') ?? []).length <= 2)).toBe(true);
            expect(seen.some(f => (f.get('b2') ?? []).includes(3) || (f.get('b2') ?? []).includes(4))).toBe(false);
            expect(presenter.frameStats().numbersShown).toBe(5);
            expect(presenter.fighterView('b2')?.hp).toBe(16);

            // Powder Snow: one cast on Articuno and the snow on each of Blue.
            const snow = particles.filter(p => p.key === 'Icy_Wind').map(p => [p.worldX, p.worldY]);
            expect(snow).toEqual([
                [tileToWorld(1), tileToWorld(2)],
                [tileToWorld(5), tileToWorld(1)],
                [tileToWorld(5), tileToWorld(2)],
                [tileToWorld(6), tileToWorld(4)],
            ]);
        } finally {
            spy.mockRestore();
        }
    });
});

describe('the coat each fighter loads (doc 64 §15.3)', () => {
    const MOVES = ['Tackle', 'Ember'];
    const ANIMATIONS = [...animationsForMoves(MOVES), 'Hurt'];
    const spec = (species: string, patch: Partial<ColosseumFighterSpec> = {}): ColosseumFighterSpec => ({ species, level: 20, moves: [...MOVES], ...patch });

    /** Every sheet asked for when a bout of these fighters is staged, off the sim's own bodies. */
    async function loads(red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[] = [spec('Squirtle')]) {
        const { scene, step } = fakeScene();
        const calls: { species: string; opts: unknown }[] = [];
        const loader = {
            loadPokemon: (_scene: unknown, _id: string, species: string, opts: unknown) => {
                calls.push({ species, opts });
                return Promise.reject(new Error('no sheets in a spec'));
            },
        } as unknown as PokemonLoaderService;
        const presenter = new ColosseumPresenter(scene as unknown as Phaser.Scene, { pokemonLoader: loader, isActive: () => true, freeLeftSheets: () => undefined }, {
            offset: { x: 0, y: 0 },
            speed: 1,
            reducedMotion: true,
            gates: { westX: 0, eastX: 7, midY: 2 },
        });
        const { opening, sides } = openBout({ id: 'spec', bout: 0, archetype: 'spec', red, blue, pit: { w: 16, h: 10 } }, 1, {}, () => undefined);
        const staged = presenter.stage({ opening, sides, backed: 'red' });
        while (await Promise.race([staged.then(() => true), settle().then(() => false)]) === false) step();
        return calls.filter(c => c.species !== 'Squirtle');
    }

    it('asks for a body without looks exactly as before: its shiny and mega coat, one sheet a coat', async () => {
        expect(await loads([spec('Eevee'), spec('Eevee'), spec('Eevee', { shiny: true }), spec('Charizard', { shiny: true, mega: 'Mega-X' })])).toStrictEqual([
            { species: 'Eevee', opts: { animations: ANIMATIONS } },
            { species: 'Eevee', opts: { animations: ANIMATIONS, shiny: true } },
            { species: 'Charizard', opts: { animations: ANIMATIONS, shiny: true, mega: 'Mega-X' } },
        ]);
    });

    it('loads an own Pokémon in its form, its colors and its spots, apart from others of its species', async () => {
        const b = { id: 'unownb', name: 'Unown-B' };
        expect(await loads([spec('Unown', { looks: { id: 'a', arrivedAs: b } })], [spec('Unown')])).toStrictEqual([
            { species: 'Unown', opts: { animations: ANIMATIONS, form: '0001' } },
            { species: 'Unown', opts: { animations: ANIMATIONS } },
        ]);
        expect(await loads([spec('Bulbasaur', { looks: { id: 'a', look: 1 } }), spec('Bulbasaur', { shiny: true, looks: { id: 'b', look: 1 } })])).toStrictEqual([
            { species: 'Bulbasaur', opts: { animations: ANIMATIONS, look: '0001' } },
            { species: 'Bulbasaur', opts: { animations: ANIMATIONS, shiny: true, look: '0001' } },
        ]);
        expect(await loads([spec('Spinda', { looks: { id: 'a', spotSeed: 77 } }), spec('Spinda', { looks: { id: 'b', spotSeed: 78 } })])).toStrictEqual([
            { species: 'Spinda', opts: { animations: ANIMATIONS, spots: 77 } },
            { species: 'Spinda', opts: { animations: ANIMATIONS, spots: 78 } },
        ]);
    });

    it('shares the plain sheet with an own Pokémon in its usual colors', async () => {
        expect(await loads([spec('Eevee', { looks: { id: 'a' } }), spec('Eevee')])).toStrictEqual([{ species: 'Eevee', opts: { animations: ANIMATIONS } }]);
    });
});

describe('staging a bout', () => {
    it('gives the last one\'s sheets back once it has asked for its own, before they arrive', async () => {
        const { scene, step } = fakeScene();
        const order: string[] = [];
        let arrive = () => {};
        const arrived = new Promise<void>(resolve => (arrive = resolve));
        const loader = {
            loadPokemon: async (_scene: unknown, _id: string, species: string) => {
                order.push(species);
                await arrived;
                order.push('arrived');
                throw new Error('no sheets in a spec');
            },
        } as unknown as PokemonLoaderService;
        const presenter = new ColosseumPresenter(scene as unknown as Phaser.Scene, { pokemonLoader: loader, isActive: () => true, freeLeftSheets: () => order.push('freed') }, {
            offset: { x: 0, y: 0 },
            speed: 1,
            reducedMotion: true,
            gates: { westX: 0, eastX: 7, midY: 2 },
        });
        const staged = presenter.stage(STAGING);
        const asked = [...new Set(STAGING.opening.map(e => e.speciesName))];
        expect(order).toEqual([...asked, 'freed']);
        arrive();
        while (await Promise.race([staged.then(() => true), settle().then(() => false)]) === false) step();
        expect(order).toEqual([...asked, 'freed', ...asked.map(() => 'arrived')]);
    });
});
