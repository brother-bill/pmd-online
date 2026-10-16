// Runs on Phaser's OWN TweenManager and Tween, not a reproduction of them.
//
// Every other spec gets the shared phaser mock (`phaser.setup.ts`), and the
// real bundle cannot boot under jsdom. The tween system's source modules do
// not need a canvas, though, so this loads them by absolute path, the way
// `phaser-gamepad-upstream.spec.ts` loads GamepadPlugin. A Phaser bump that
// changes how `getDelta` handles the clock fails here, not in a cutscene.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { keepTweensOffClockSteps } from './tween-clock';
import type { TweenClockPrototype } from './tween-clock';

const vendor = createRequire(join(process.cwd(), 'node_modules/phaser/package.json'));

interface Emitter {
    emit(event: string): boolean;
}
interface VendorTweenManager {
    add(config: object): unknown;
    getDelta(tick?: boolean): number;
}
type TweenManagerClass = (new (scene: object) => VendorTweenManager) & { prototype: TweenClockPrototype };

const TweenManager = vendor('./src/tweens/TweenManager.js') as TweenManagerClass;
const EventEmitter = vendor('./src/events/EventEmitter.js') as new () => Emitter;
const SceneEvents = vendor('./src/scene/events/index.js') as { BOOT: string; START: string; UPDATE: string };

let now = 0;

/** One scene's tween manager, booted and started like a scene's own. */
function sceneTweens(game: object) {
    const events = new EventEmitter();
    const manager = new TweenManager({ sys: { events, game } });
    events.emit(SceneEvents.BOOT);
    events.emit(SceneEvents.START);
    /** Advance the wall clock by `ms` in 50ms frames, updating each frame. */
    const run = (ms: number) => {
        for (let t = 0; t < ms; t += 50) {
            now += 50;
            events.emit(SceneEvents.UPDATE);
        }
    };
    /** The boss transition's shape: one bar sliding 0 → 100 over 650ms. */
    const bar = () => {
        const target = { x: 0 };
        let done = false;
        manager.add({ targets: target, x: 100, duration: 650, onComplete: () => { done = true; } });
        return { target, done: () => done };
    };
    return { manager, run, bar };
}

const asGame = (game: object) => game as Phaser.Game;

describe('keepTweensOffClockSteps (on Phaser 4 TweenManager source)', () => {
    beforeEach(() => {
        now = 1_000_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
    });
    afterEach(() => vi.restoreAllMocks());

    it("the vendor's tweens stand still for as long as the clock went back", () => {
        const { run, bar } = sceneTweens({});
        const wipe = bar();
        run(250);
        const partWay = wipe.target.x;
        expect(partWay).toBeGreaterThan(0);
        expect(partWay).toBeLessThan(100);

        now -= 5_000;
        run(3_000);
        expect(wipe.target.x).toBe(partWay);
        expect(wipe.done()).toBe(false);

        run(3_000);
        expect(wipe.done()).toBe(true);
    });

    it('an opted-in game finishes the tween on time across a backward step', () => {
        const game = {};
        keepTweensOffClockSteps(asGame(game), TweenManager.prototype);
        const { run, bar } = sceneTweens(game);
        const wipe = bar();
        run(250);
        const partWay = wipe.target.x;

        now -= 5_000;
        run(100);
        expect(wipe.target.x).toBeGreaterThan(partWay);
        run(400);
        expect(wipe.done()).toBe(true);
        expect(wipe.target.x).toBe(100);
    });

    it('a clock that only moves forward gets the vendor deltas, frame for frame', () => {
        const optedIn = {};
        keepTweensOffClockSteps(asGame(optedIn), TweenManager.prototype);
        const patched = sceneTweens(optedIn).manager;
        const plain = sceneTweens({}).manager;
        // Ordinary frames, a stutter, a lag spike past maxLag, and two reads
        // inside one 240Hz gap.
        const deltas = (manager: VendorTweenManager) => {
            const start = now;
            const out: number[] = [];
            for (const ms of [16, 17, 16, 120, 16, 900, 16, 2, 2, 33]) {
                now += ms;
                out.push(manager.getDelta());
            }
            now = start;
            return out;
        };
        expect(deltas(patched)).toEqual(deltas(plain));
    });

    it('keeps vendor behaviour for every game that did not opt in, and after the undo', () => {
        const kept = {};
        const undone = {};
        keepTweensOffClockSteps(asGame(kept), TweenManager.prototype);
        const undo = keepTweensOffClockSteps(asGame(undone), TweenManager.prototype);
        undo();
        const scenes = [sceneTweens(kept), sceneTweens({}), sceneTweens(undone)];
        const wipes = scenes.map(scene => scene.bar());
        for (const scene of scenes) scene.run(250);
        const partWay = wipes.map(wipe => wipe.target.x);

        now -= 5_000;
        for (const scene of scenes) scene.run(1_000);
        expect(wipes[0].done()).toBe(true);
        expect(wipes[1].target.x).toBe(partWay[1]);
        expect(wipes[2].target.x).toBe(partWay[2]);
    });

    it('wraps a prototype once however many games opt in', () => {
        const proto: TweenClockPrototype = { getDelta: () => 7 };
        keepTweensOffClockSteps(asGame({}), proto);
        const wrapped = proto.getDelta;
        keepTweensOffClockSteps(asGame({}), proto);
        expect(proto.getDelta).toBe(wrapped);
    });
});
