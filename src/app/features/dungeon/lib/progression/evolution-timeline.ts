import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The evolution scene's beats (`EvolutionSceneDialogComponent`), as data:
 * when each phase starts and when the pulse swaps silhouettes. Pure and
 * clock-free, so the spec reads the whole five seconds without a timer.
 *
 * - `intro`: the old form in colour, "What? X is evolving!".
 * - `glow`: it glows to a white silhouette.
 * - `pulse`: the old and new silhouettes alternate, faster and faster
 *   (`evolutionPulseSwaps`).
 * - `burst`: a burst of light; the new silhouette stays.
 * - `reveal`: the new form's colour comes back, sparkles, the jingle.
 * - `fade`: reduced motion's one beat, a cross-fade from the old form to
 *   the new; no glow, no pulse, no burst, no sparkles.
 * - `done`: "Congratulations! X evolved into Y!" and Continue.
 */
export type EvolutionPhase = 'intro' | 'glow' | 'pulse' | 'burst' | 'reveal' | 'fade' | 'done';

export interface EvolutionCue {
    readonly phase: EvolutionPhase;
    /** From the scene's start. */
    readonly atMs: number;
}

/** `BALANCE.evolutionScene`'s shape, any numbers (a spec's degenerate timing included). */
export type EvolutionSceneTiming = { readonly [K in keyof typeof BALANCE.evolutionScene]: number };

/** Every phase's start, in order, ending with `done` at the animation's length. */
export function evolutionTimeline(
    reduced: boolean,
    timing: EvolutionSceneTiming = BALANCE.evolutionScene,
): EvolutionCue[] {
    const beats: [EvolutionPhase, number][] = reduced
        ? [
              ['intro', timing.reducedHoldMs],
              ['fade', timing.reducedFadeMs],
          ]
        : [
              ['intro', timing.introMs],
              ['glow', timing.glowMs],
              ['pulse', timing.pulseMs],
              ['burst', timing.burstMs],
              ['reveal', timing.revealMs],
          ];
    const cues: EvolutionCue[] = [];
    let at = 0;
    for (const [phase, ms] of beats) {
        cues.push({ phase, atMs: at });
        at += ms;
    }
    cues.push({ phase: 'done', atMs: at });
    return cues;
}

/** The animation's length: when `done` begins. */
export function evolutionSceneMs(reduced: boolean, timing: EvolutionSceneTiming = BALANCE.evolutionScene): number {
    const cues = evolutionTimeline(reduced, timing);
    return cues[cues.length - 1].atMs;
}

/**
 * When the pulse flips the silhouette shown, from the pulse's start: the
 * gaps shrink geometrically from `pulseFirstSwapMs` to `pulseLastSwapMs`
 * (the ratio that makes that run fill `pulseMs`), and the last flip lands
 * before the pulse ends, where the burst takes over. The old silhouette
 * shows first, so after an odd number of flips the new one is up.
 *
 * The fastest gap is a floor on purpose. Each flip changes only the pixels
 * where the two shapes differ, a small part of the screen, and the dialog
 * eases every flip over a few frames rather than cutting, which keeps the
 * pulse well clear of WCAG 2.3.1's flash threshold; reduced motion has no
 * pulse at all.
 */
export function evolutionPulseSwaps(timing: EvolutionSceneTiming = BALANCE.evolutionScene): number[] {
    const total = timing.pulseMs;
    const first = Math.min(timing.pulseFirstSwapMs, total);
    const last = Math.max(1, Math.min(timing.pulseLastSwapMs, first));
    // Sum of a geometric run from `first` down to `last` = (first - last·r) / (1 - r).
    const ratio = total > last ? Math.min(1, Math.max(0, (total - first) / (total - last))) : 0;
    const swaps: number[] = [];
    let at = 0;
    let gap = first;
    while (at + gap < total) {
        at += gap;
        swaps.push(Math.round(at));
        gap = Math.max(last, gap * ratio);
    }
    return swaps;
}
