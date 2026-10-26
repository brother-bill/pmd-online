import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The presenter's degrade tiers (doc 64 §3.7). It watches its own frame
 * times over windows of `windowMs` and steps DOWN when the window's median
 * is over the tier's trigger — never back up during a bout. Reduced motion
 * implies at least Medium; a forced tier (the settings toggle, a test)
 * pins it.
 */

export type DegradeTier = 'high' | 'medium' | 'low';

export interface TierBudget {
    /** Concurrent move emitters; past it a strike plays its type burst. */
    vfxCap: number;
    /** Move sheets at all (Low plays type bursts only). */
    moveSheets: boolean;
    /** Damage numbers: every hit, the backed side + crits, or KOs + crits. */
    numbers: 'all' | 'backedAndCrits' | 'koAndCrits';
    /** HP bars at full HP are hidden (always from 20 bodies; Low hides them always). */
    hideFullBars: boolean;
    particleScale: number;
}

const P = BALANCE.colosseumPresenter;

export function tierBudget(tier: DegradeTier, bodies: number): TierBudget {
    const big = bodies >= P.bigBoutBodies;
    switch (tier) {
        case 'high':
            return { vfxCap: P.vfxMaxConcurrent, moveSheets: true, numbers: 'all', hideFullBars: big, particleScale: 1 };
        case 'medium':
            return {
                vfxCap: P.vfxMediumConcurrent,
                moveSheets: true,
                numbers: 'backedAndCrits',
                hideFullBars: big,
                particleScale: 0.5,
            };
        case 'low':
            return { vfxCap: P.vfxMediumConcurrent, moveSheets: false, numbers: 'koAndCrits', hideFullBars: true, particleScale: 0.5 };
    }
}

/** The median of a window's frame times. */
export function median(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export class DegradeMonitor {
    private current: DegradeTier;
    private window: number[] = [];
    private windowStart = -1;
    /** Every window's median, for the test API's frame report. */
    readonly history: { at: number; p50: number; tier: DegradeTier }[] = [];

    constructor(
        initial: DegradeTier = 'high',
        private readonly forced: DegradeTier | null = null,
        reducedMotion = false,
    ) {
        this.current = forced ?? (reducedMotion && initial === 'high' ? 'medium' : initial);
    }

    get tier(): DegradeTier {
        return this.current;
    }

    /** Feed one frame's duration; returns the tier after it. */
    push(frameMs: number, now: number): DegradeTier {
        if (this.windowStart < 0) this.windowStart = now;
        this.window.push(frameMs);
        if (now - this.windowStart < P.degradeWindowMs) return this.current;
        const p50 = median(this.window);
        this.window = [];
        this.windowStart = now;
        if (!this.forced) {
            if (this.current === 'high' && p50 > P.degradeMediumMs) this.current = 'medium';
            else if (this.current === 'medium' && p50 > P.degradeLowMs) this.current = 'low';
        }
        this.history.push({ at: now, p50, tier: this.current });
        return this.current;
    }
}
