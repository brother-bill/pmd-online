/**
 * Pure helpers behind the UI-scale Playwright probe
 * (e2e/tests/ui-scale-probe.spec.ts), which reads the published custom
 * properties and needs to know whether two independently-measured boxes (the
 * canvas and the HUD design box) agree. Both are plain arithmetic, so they
 * live here (vitest-covered) instead of inline in the Playwright spec.
 * `isProportional` is the check the retired multi-viewport probe ran; the
 * curve it guarded is now asserted directly in ui-scale.config.spec.ts.
 */

export interface Box {
    width: number;
    height: number;
}

/**
 * Normalises a `getComputedStyle` custom-property read (e.g. "1.5" or
 * "42px") into a number. Custom properties set via
 * `style.setProperty(name, someNumber.toString())` come back with no unit,
 * but treating them as plain CSS lengths (optional trailing unit, parsed
 * with parseFloat) covers both that case and a real px value.
 */
export function parseCssPixels(raw: string): number {
    const value = parseFloat(raw.trim());
    if (!Number.isFinite(value)) {
        throw new Error(`parseCssPixels: not a numeric CSS value: ${JSON.stringify(raw)}`);
    }
    return value;
}

/** value ÷ viewport width — the quantity the probe asserts stays constant. */
export function ratioToWidth(value: number, viewportWidth: number): number {
    return value / viewportWidth;
}

/**
 * (max − min) ÷ mean across a set of ratios. Zero for perfectly
 * proportional samples; grows without bound as the odd sample departs
 * from the rest.
 */
export function relativeSpread(ratios: number[]): number {
    if (ratios.length === 0) {
        throw new Error('relativeSpread: no samples');
    }
    const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    if (mean === 0) {
        throw new Error('relativeSpread: mean ratio is zero');
    }
    return (Math.max(...ratios) - Math.min(...ratios)) / mean;
}

/**
 * True when `values[i] / widths[i]` is constant across every sample, within
 * `tolerance` (a fraction, e.g. 0.02 = 2%).
 */
export function isProportional(values: number[], widths: number[], tolerance: number): boolean {
    if (values.length !== widths.length) {
        throw new Error('isProportional: values/widths length mismatch');
    }
    const ratios = values.map((value, i) => ratioToWidth(value, widths[i]));
    return relativeSpread(ratios) <= tolerance;
}

/** True when two boxes match within `tolerancePx` on both axes. */
export function boxesAgree(a: Box, b: Box, tolerancePx: number): boolean {
    return (
        Math.abs(a.width - b.width) <= tolerancePx && Math.abs(a.height - b.height) <= tolerancePx
    );
}
