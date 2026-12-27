/**
 * What an angler is doing at the lake, as presence carries it (`fl`, doc 108
 * §5): the sender (`FishingService`) and the pier read the same table.
 */
export type AnglerPhase = 'rest' | 'line-out' | 'bite' | 'reeling' | 'landed' | 'missed';

/** `fl` 1 to 6; 0 is not at the lake. */
const PHASES: readonly AnglerPhase[] = ['rest', 'line-out', 'bite', 'reeling', 'landed', 'missed'];

/** The `fl` that says this phase. */
export function lakePhaseKey(phase: AnglerPhase): number {
    return PHASES.indexOf(phase) + 1;
}

/** The phase an `fl` says; a value outside the table reads as at rest. */
export function lakePhaseOf(fl: number): AnglerPhase {
    return PHASES[fl - 1] ?? 'rest';
}
