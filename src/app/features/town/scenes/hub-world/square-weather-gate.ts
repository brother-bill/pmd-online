import { bounded } from '../../../../core/scenes/base/camera-fade';

/**
 * The square's fade-in waits for its weather (owner playtest 2026-11-29: the
 * rain "flashes over the scene once it loads in"), but never past `capMs`:
 * `ready` when the weather was up (or the day has none) in time, `timed-out`
 * when the square must fade in without it. A failed read counts as ready:
 * the square shows its own sky and the failure is reported where it
 * happened (`refreshSquareWeather`).
 */
export type SquareWeatherGate = 'ready' | 'timed-out';

export async function squareWeatherReadyGate(work: Promise<unknown>, capMs: number): Promise<SquareWeatherGate> {
    const settled = work.then(
        () => 'ready' as const,
        () => 'ready' as const,
    );
    return (await bounded(settled, capMs)) ?? 'timed-out';
}

/**
 * What the last square entry's weather did, for `__pmdTestApi.squareWeatherEntry`:
 * the weather up when the square faded in (null: none that day, or a read
 * that missed the cap), the gate's verdict, and when it opened
 * (`performance.now()`), which the reveal must not precede.
 */
export interface SquareWeatherEntry {
    visit: number;
    weather: 'rain' | 'sun' | null;
    gate: SquareWeatherGate;
    readyAt: number;
    /** The rain's drops and rings at the gate: a prewarmed field already has both. */
    rain: { drops: number; splashes: number } | null;
}
