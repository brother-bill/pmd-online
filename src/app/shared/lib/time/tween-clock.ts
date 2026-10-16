import type Phaser from 'phaser';

/**
 * Tweens survive the wall clock stepping BACKWARDS.
 *
 * Every other clock in a Phaser game runs on the rAF timestamp, which is
 * monotonic: the scene's `time` (every `delayedCall`), camera fades and
 * flashes, animations, physics. The `TweenManager` alone reads `Date.now()`
 * (`TweenManager#getDelta`, Phaser 4.2.1, unchanged since 3.60), and it
 * handles a step in only one direction:
 *
 * ```js
 * var elapsed = Date.now() - this.prevTime;
 * if (elapsed > this.maxLag) this.startTime += elapsed - this.lagSkip; // forward: smoothed
 * this.prevTime += elapsed;                                            // backward: kept
 * ```
 *
 * A forward step over `maxLag` (500ms) is lag-smoothed into one 33ms step.
 * A backward step is written straight into `prevTime`, so the manager's time
 * falls behind its `nextTime` by the size of the step and every `getDelta`
 * returns 0 until the wall clock catches up. EVERY tween in the scene stands
 * still for exactly as long as the clock went back, while delayedCalls and
 * camera fades carry on.
 *
 * That is the Mt. Thunder boss-intro stall (2026-10-15): after Zapdos's last
 * line, `CutsceneDirector.stripeWipe` awaits ten bar tweens, and the bars
 * stood still part-way across the screen with no asset request in flight.
 * The host's clock was jumping by seconds at the time (owner gate #2544).
 * Back on Phaser's own source, a 5s backward step freezes a 650ms tween at 31%
 * for the whole 5s (`tween-clock.spec.ts`). Anything awaiting a tween is held
 * for that long: the boss transition, a cinematic walk, an emote pop. Players
 * get the same steps from an NTP correction, a manual clock change, or a
 * VM/WSL resume re-syncing its clock.
 *
 * So a backward step is treated as no time at all. That is the mirror of
 * what the vendor already does for a forward step. Both of the manager's
 * reference times move back with the clock, which leaves its elapsed time
 * (`prevTime - startTime`) and its schedule exactly where they were. Nothing
 * else in `getDelta` changes, and a clock that only moves forward goes
 * through the vendor code untouched.
 *
 * The wrapper goes on the prototype once (there is no per-scene hook that
 * runs before a manager's first update), but it only acts for a game that
 * opted in. Membership is a WeakSet of games, read from each manager's own
 * scene, so a second game or a spec's fake scene on the same prototype keeps
 * vendor behaviour.
 */

/** The slice of `Phaser.Tweens.TweenManager` this touches. */
type TweenClock = Pick<Phaser.Tweens.TweenManager, 'startTime' | 'prevTime' | 'getDelta'> & {
    readonly scene?: { readonly sys?: { readonly game?: object } };
};

/** `Phaser.Tweens.TweenManager.prototype`, or a spec's copy of it. */
export interface TweenClockPrototype {
    getDelta(this: TweenClock, tick?: boolean): number;
}

/** Which games each wrapped prototype acts for. */
const optedIn = new WeakMap<TweenClockPrototype, WeakSet<object>>();

function wrap(proto: TweenClockPrototype): WeakSet<object> {
    const known = optedIn.get(proto);
    if (known) return known;
    const games = new WeakSet<object>();
    const vendorGetDelta = proto.getDelta;
    proto.getDelta = function (this: TweenClock, tick?: boolean): number {
        const game = this.scene?.sys?.game;
        if (game && games.has(game)) {
            const step = Date.now() - this.prevTime;
            if (step < 0) {
                this.startTime += step;
                this.prevTime += step;
            }
        }
        return vendorGetDelta.call(this, tick);
    };
    optedIn.set(proto, games);
    return games;
}

/**
 * Make `game`'s tweens ignore a backward wall-clock step.
 *
 * Returns the undo. It takes this game out of the set and leaves the
 * prototype wrapper in place, where it passes every other game's call
 * straight to the vendor.
 */
export function keepTweensOffClockSteps(game: Phaser.Game, proto: TweenClockPrototype): () => void {
    const games = wrap(proto);
    games.add(game);
    return () => {
        games.delete(game);
    };
}
