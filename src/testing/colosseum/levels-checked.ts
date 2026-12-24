import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashString } from '@singularity/pmd-contracts';
import { bankFileName } from '../../app/features/colosseum/lib/colosseum-bank';
import { colosseumSimVersion } from '../../app/features/colosseum/lib/colosseum-fingerprint';

/**
 * Which opponents `BALANCE.colosseum.opponentLevelGap` was last checked on
 * (doc 64 §13.2). `colosseum-levels-checked.spec.ts` compares the stored
 * value with the shipped bank, and `runs --check` prints the new one.
 */
export interface LevelsCheckedOn {
    /** The sim the bouts were played on (`colosseumSimVersion`). */
    readonly simVersion: string;
    /**
     * A hash of the bank file. `simVersion` alone misses a bank rebuilt with
     * other fighters on the same combat code (#6785's modern moves). Null
     * when no bank ships for this sim yet: it has to be rebuilt first.
     */
    readonly bank: string | null;
}

/**
 * Every target, about 11 minutes on three shards. Without the
 * `COLOSSEUM_ORACLE_RUNS=0` it is about 3 hours, nearly all of it the
 * oracle, which no target reads on its own (doc 64 §9.7).
 */
export const LEVELS_CHECK_COMMAND = 'COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check --shards 3';

/** Where the line `levelsCheckedLine` writes belongs. */
export const LEVELS_CHECKED_AT = 'BALANCE.colosseum.opponentLevelGapCheckedOn (src/app/shared/config/balance.config.ts)';

/** The sim and the shipped bank as they are now. Run from the app root. */
export function currentLevels(): LevelsCheckedOn {
    const simVersion = colosseumSimVersion();
    const file = join(process.cwd(), 'public/colosseum', bankFileName(simVersion));
    return { simVersion, bank: existsSync(file) ? hashString(readFileSync(file, 'utf8')).toString(16).padStart(8, '0') : null };
}

/** The line of `balance.config.ts`, ready to paste. */
export function levelsCheckedLine(on: LevelsCheckedOn): string {
    return `opponentLevelGapCheckedOn: { simVersion: '${on.simVersion}', bank: '${on.bank}' },`;
}

/** What to do when the levels were checked on other opponents than `now`'s; null when they were checked on these. */
export function levelsCheckProblem(checked: LevelsCheckedOn, now: LevelsCheckedOn): string | null {
    if (checked.simVersion === now.simVersion && checked.bank === now.bank) return null;
    const what =
        checked.simVersion === now.simVersion
            ? `the bank file changed (${checked.bank} → ${now.bank}) on the same simVersion ${now.simVersion}`
            : `simVersion moved (${checked.simVersion} → ${now.simVersion})`;
    return [
        `The Colosseum's opponents changed and their levels were not checked again: ${what}.`,
        ...(now.bank === null ? ['0. No bank ships for it yet, so rebuild that first: pnpm sim:colosseum bank --shards 3'] : []),
        `1. Run: ${LEVELS_CHECK_COMMAND}`,
        `2. If it passes, paste the line it prints over ${LEVELS_CHECKED_AT}.`,
        '3. If it misses a target, tune opponentLevelGap first (doc 64 §13.2).',
    ].join('\n');
}
