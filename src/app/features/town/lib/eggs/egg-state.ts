import { eggHatchDueAt } from '@singularity/pmd-contracts';
import type { PmdEgg } from '../../../../shared/lib/records/egg-records';

/**
 * One line of a waiting Egg's state, as a key and its params (doc 91 §9). The
 * caller resolves it, and formats `due` in the player's own time zone and
 * language, so this stays pure.
 */
export type EggStateLine =
    | { kind: 'steps'; key: 'story.storage.eggs.state.steps'; steps: number; goal: number }
    | { kind: 'due'; key: 'story.storage.eggs.state.due'; due: Date }
    | { kind: 'time'; key: 'story.storage.eggs.state.time' }
    | { kind: 'ready'; key: 'story.storage.eggs.state.ready' };

/**
 * A waiting Egg's state in words (doc 91 §9), the two halves of the hatch rule
 * (§2) each said, never a bar or a color alone:
 *
 * - the steps: "Walked 120 of 250 steps";
 * - the day: "Can hatch from Tuesday, 8:00 AM" (the due roll,
 *   `eggHatchDueAt`), or "Waiting to hear the time" while the Egg has no
 *   trusted arrival yet (§2.1);
 * - both met: the one line "Ready to hatch!".
 *
 * `now` is the server's trusted instant, or null while the clock is not
 * trusted: then the day is never read as come, whatever the device says.
 */
export function eggStateLines(egg: Pick<PmdEgg, 'steps' | 'receivedAt'>, goal: number, now: number | null): EggStateLine[] {
    const due = eggDueAt(egg);
    if (eggReady(egg, goal, now)) return [{ kind: 'ready', key: 'story.storage.eggs.state.ready' }];
    const dayCome = due !== null && now !== null && now >= due.getTime();
    const lines: EggStateLine[] = [
        { kind: 'steps', key: 'story.storage.eggs.state.steps', steps: Math.min(egg.steps, goal), goal },
    ];
    if (due === null) lines.push({ kind: 'time', key: 'story.storage.eggs.state.time' });
    else if (!dayCome) lines.push({ kind: 'due', key: 'story.storage.eggs.state.due', due });
    return lines;
}

/** The instant the Egg's day half is met (`eggHatchDueAt`), or null with no trusted arrival yet. */
export function eggDueAt(egg: Pick<PmdEgg, 'receivedAt'>): Date | null {
    return egg.receivedAt === null ? null : eggHatchDueAt(new Date(egg.receivedAt));
}

/**
 * Whether the Egg may hatch (doc 91 §2): walked `goal` steps in the bag AND
 * the server's trusted instant `now` has reached `eggHatchDueAt` of its
 * arrival. `now` null (an untrusted clock) is never due, so a device clock
 * moved forward hatches nothing.
 */
export function eggReady(egg: Pick<PmdEgg, 'steps' | 'receivedAt'>, goal: number, now: number | null): boolean {
    const due = eggDueAt(egg);
    return egg.steps >= goal && due !== null && now !== null && now >= due.getTime();
}
