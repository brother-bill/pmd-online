import { RunNumberKeySchema } from '@singularity/pmd-contracts';

/**
 * A run number's key (doc 28 §3.1.4) read from outside: a party member's run
 * start, a parked row in a save, the server's record of a Rest and leave.
 * Undefined for anything that is not one, which reads as "no number".
 */
export function runNumberKeyOf(value: unknown): string | undefined {
    const parsed = RunNumberKeySchema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
}

/**
 * Why a fresh run has no number (doc 28 §3.1.4), as the starter's own ask came
 * out: no account to ask with, the day's numbers used up, a server that asked
 * to slow down, an answer that was no for any other reason, or no answer in time.
 */
export type NoRunNumber = 'signed-out' | 'day-cap' | 'busy' | 'refused' | 'no-answer';

/** The reasons a run start names in `noNumber`. `signed-out` goes as `noAccount`, which older builds read. */
export type NoRunNumberWord = Exclude<NoRunNumber, 'signed-out'>;

const NO_RUN_NUMBER_WORDS: readonly NoRunNumberWord[] = ['day-cap', 'busy', 'refused', 'no-answer'];

/** The run start's word on why the run has no number; nothing for one that has one, or whose reason is not known. */
export function noRunNumberExtra(why: NoRunNumber | null): { noAccount?: true; noNumber?: NoRunNumberWord } {
    if (why === null) return {};
    return why === 'signed-out' ? { noAccount: true } : { noNumber: why };
}

/** The same word read back by a member, or null where the starter gave none (a resume, or an older build). */
export function noRunNumberTold(start: { noAccount?: true; noNumber?: NoRunNumberWord }): NoRunNumber | null {
    return start.noAccount ? 'signed-out' : start.noNumber ?? null;
}

/** `noNumber` off the wire. A reason only a newer build knows is still an answer that was no. Null for anything but text. */
export function noRunNumberWordOf(value: unknown): NoRunNumberWord | null {
    if (typeof value !== 'string') return null;
    return NO_RUN_NUMBER_WORDS.find(word => word === value) ?? 'refused';
}
