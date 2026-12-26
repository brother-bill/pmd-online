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
