/**
 * `value` held inside `[low, high]`.
 *
 * `low` wins when the range is inverted (`low > high`): a card wider than the
 * viewport pins to the leading margin rather than being thrown off the other
 * edge. NaN passes through as NaN, as `Math.min`/`Math.max` make it — a
 * caller that must never see NaN checks `Number.isFinite` itself.
 *
 * Plain arithmetic, no Phaser: gameplay and shared code import this, never
 * `Phaser.Math.Clamp`.
 */
export function clamp(value: number, low: number, high: number): number {
    return Math.max(low, Math.min(value, high));
}

/** `value` held inside `[0, 1]` — a volume, an alpha, a mix. NaN stays NaN. */
export function clamp01(value: number): number {
    return clamp(value, 0, 1);
}
