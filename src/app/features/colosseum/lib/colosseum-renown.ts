import { BALANCE } from '../../../shared/config/balance.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { ArmySettled } from './colosseum-army-receipt';

/**
 * Renown (doc 64 §17): what the bouts won in the Colosseum add up to. It
 * opens looks, never power and never Poké, and it only goes up. Pure: the
 * record, what a settled bout earns, the looks, and the two arena choices.
 *
 * The record, `colosseum.renown.v1`, is a JSON string in `profile.settings`
 * beside the run's receipt, so a gain commits in the settle's own
 * `mutateProfile`. Which looks are open is worked out from the points and
 * never stored. The switch (`BALANCE.colosseum.renownOpen`) is not read
 * here: `ColosseumRunService` and `ColosseumRenownService` hold it.
 */

export const COLOSSEUM_RENOWN_KEY = 'colosseum.renown.v1'; // gitleaks:allow (a settings key's name)

/** The looks, in the order they open. */
export const RENOWN_LOOKS = ['flags', 'medal', 'fans', 'laurel'] as const;
export type RenownLook = (typeof RENOWN_LOOKS)[number];

/** The two looks that are worn, and the wardrobe milestone each one is earned by. */
export const RENOWN_MILESTONES: Readonly<Partial<Record<RenownLook, string>>> = {
    medal: 'colosseum-medal',
    laurel: 'colosseum-laurel',
};

/**
 * The colors of the rim's koi flags. An id is stored in the save, so one is
 * never renamed or dropped: the record that names it could not be read.
 */
export const RENOWN_FLAG_COLORS = ['painted', 'gold', 'green', 'violet', 'teal'] as const;
export type RenownFlagColor = (typeof RENOWN_FLAG_COLORS)[number];

/**
 * Each color as a prop's tint (`PropPlacement.tint`), multiplied over the
 * flag's own art; as painted has none. No red and no blue: those say whose
 * side is whose in the pit.
 */
export const RENOWN_FLAG_TINTS: Readonly<Record<RenownFlagColor, number | undefined>> = {
    painted: undefined,
    gold: 0xffd24a,
    green: 0x7fd88a,
    violet: 0xb890ff,
    teal: 0x5fe0d8,
};

export interface RenownRecord {
    points: number;
    /** The rim flags' color. */
    flags: RenownFlagColor;
    /** The starter's fans are seated. */
    fans: boolean;
}

export const EMPTY_RENOWN: Readonly<RenownRecord> = { points: 0, flags: 'painted', fans: false };

/** One of the two arena choices, as the player presses it. */
export type RenownChoice = { flags: RenownFlagColor } | { fans: boolean };

function isRenownRecord(v: unknown): v is RenownRecord {
    return (
        isRecord(v) &&
        Number.isSafeInteger(v['points']) &&
        (v['points'] as number) >= 0 &&
        RENOWN_FLAG_COLORS.includes(v['flags'] as RenownFlagColor) &&
        typeof v['fans'] === 'boolean'
    );
}

/**
 * The record in the save. A save with none has 0 points; null is one that is
 * there and cannot be read, which nothing may write over (doc 64 §17.3).
 */
export function readRenown(settings: Record<string, unknown> | undefined): RenownRecord | null {
    const value = settings?.[COLOSSEUM_RENOWN_KEY];
    if (value === undefined) return EMPTY_RENOWN;
    if (typeof value !== 'string') return null;
    try {
        const parsed: unknown = JSON.parse(value);
        return isRenownRecord(parsed) ? { points: parsed.points, flags: parsed.flags, fans: parsed.fans } : null;
    } catch {
        return null;
    }
}

/** The record as `profile.settings[COLOSSEUM_RENOWN_KEY]` stores it. */
export function writeRenown({ points, flags, fans }: RenownRecord): string {
    return JSON.stringify({ points, flags, fans });
}

/** What a settled bout earns: its own number for a win, nothing for a loss or a draw. */
export function renownGain(settled: Pick<ArmySettled, 'bout' | 'outcome'>): number {
    return settled.outcome === 'win' ? (BALANCE.colosseum.renownPerBout[settled.bout] ?? 0) : 0;
}

/** The points a look opens at. */
export function renownStep(look: RenownLook): number {
    return BALANCE.colosseum.renownSteps[look];
}

export function renownLookOpen(points: number, look: RenownLook): boolean {
    return points >= renownStep(look);
}

export function openRenownLooks(points: number): RenownLook[] {
    return RENOWN_LOOKS.filter(look => renownLookOpen(points, look));
}

/** The next look to open, or null with all of them open. */
export function nextRenownLook(points: number): RenownLook | null {
    return RENOWN_LOOKS.find(look => !renownLookOpen(points, look)) ?? null;
}

/** The look a gain just opened, given the points before and after it (the later one, should it ever open two). */
export function renownLookOpened(before: number, after: number): RenownLook | null {
    return openRenownLooks(after).filter(look => !renownLookOpen(before, look)).at(-1) ?? null;
}

/** The wardrobe milestones these points owe. */
export function renownMilestones(points: number): string[] {
    return openRenownLooks(points).flatMap(look => RENOWN_MILESTONES[look] ?? []);
}

/** The record with the choice made, or null while its look is closed. */
export function chooseRenown(record: RenownRecord, choice: RenownChoice): RenownRecord | null {
    return renownLookOpen(record.points, 'flags' in choice ? 'flags' : 'fans') ? { ...record, ...choice } : null;
}
