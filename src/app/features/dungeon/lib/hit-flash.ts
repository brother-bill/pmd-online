/**
 * The hit flash every Pokémon plays when a damaging hit lands on it: the
 * body (sprite and shadow) blinks out and back `HIT_BLINK_COUNT` times,
 * `HIT_BLINK_INTERVAL_MS` apart, while its Hurt pose plays.
 *
 * ONE implementation. The dungeon's leader (`DungeonPlayer`), every enemy
 * and recruit (`EnemyEntity`) and the Colosseum's fighters
 * (`ColosseumPresenter`) all call this, and the turn that landed the hit
 * awaits it before it goes on: that wait is the beat of stillness a hit
 * reads by (owner 2026-10-26: the Colosseum had neither the timing nor the
 * flash the dungeon has).
 */

export const HIT_BLINK_COUNT = 3;
export const HIT_BLINK_INTERVAL_MS = 60;

/**
 * How many blinks a flash played `pace` times as fast has: the ones that fit,
 * at least one. Fewer blinks at the same interval, never quicker ones: a
 * faster strobe is harder on the eyes and reads as noise.
 */
export function hitBlinksAt(pace: number): number {
    const intervals = (2 * HIT_BLINK_COUNT - 1) / pace;
    return Math.max(1, Math.round((intervals + 1) / 2));
}

/** The slice of a game object the blink touches. */
export interface Blinkable {
    setAlpha(alpha: number): unknown;
}

/** The slice of a Phaser scene the blink's clock reads. */
export interface BlinkClock {
    time: { delayedCall(delay: number, callback: () => void): unknown };
}

/**
 * Blink `parts` out and back. Resolves when the last blink is back on, which
 * is `(2 × count − 1) × intervalMs` after the call (300 ms by default).
 */
export async function playHitBlink(
    clock: BlinkClock,
    parts: readonly (Blinkable | null | undefined)[],
    blinkCount = HIT_BLINK_COUNT,
    intervalMs = HIT_BLINK_INTERVAL_MS,
): Promise<void> {
    const wait = () => new Promise<void>(resolve => clock.time.delayedCall(intervalMs, resolve));
    const set = (alpha: number) => {
        for (const part of parts) part?.setAlpha(alpha);
    };
    for (let i = 0; i < blinkCount; i++) {
        set(0);
        await wait();
        set(1);
        if (i < blinkCount - 1) await wait();
    }
}
