import { SAVE_ERRORS, SAVE_LIMITS } from '@singularity/pmd-contracts';

/**
 * A save too big for the cloud (audit LIB-33; contract: `SAVE_LIMITS` and
 * `SAVE_ERRORS.tooLarge` in pmd-contracts' save-schema).
 *
 * api-time refuses a `PUT /pmd/save` body over `SAVE_LIMITS.maxBodyBytes`
 * with a 413, and its schema refuses any field over its bound. Before this
 * the client treated both as one more failed push: it retried at the next
 * checkpoint, failed the same way, and the player never heard that this
 * device's progress had stopped reaching the cloud. Now each is a distinct
 * outcome that says so once, and is reported so the ceiling can be raised.
 *
 * Three places can refuse, and all three mean the same thing:
 *  - `schema`: this device's own parse of the save (the server's schema)
 *    failed on size bounds alone (`isSaveSizeRefusal`);
 *  - `body`: the serialized PUT is over the ceiling, so it is not sent;
 *  - `server`: api-time (or a proxy in front of it) answered 413.
 *
 * The roster counts toward none of them while the server keeps it as rows
 * (doc 96 §14): the PUT leaves it out, and a roster over its cap is told by
 * the row push (`ROSTER_ROWS_FULL_NOTICES`), Pokémon by Pokémon. It counts
 * again in a PUT that carries it: a server without rows, a fork, or rows that
 * did not get through.
 */
export type SaveTooLargeSource = 'schema' | 'body' | 'server';

/** The banner line (`transfer.*`, the notice banner's namespace). */
export const SAVE_TOO_LARGE_NOTICE = 'transfer.sync.tooLarge';

/**
 * The banner line when the refused PUT left the roster out, because the
 * server holds it as rows (doc 96 §14): the rest of the save is what is not
 * backed up, and the Pokémon still are.
 */
export const SAVE_TOO_LARGE_TEAM_KEPT_NOTICE = 'transfer.sync.tooLargeTeamKept';

/**
 * The banner line when the refusal is the roster's own bound (doc 93 §5.3):
 * it names the roster and how many to set free, because that one the player
 * can fix, where every other size refusal is ours to fix.
 */
export const ROSTER_OVER_CAP_NOTICE = 'transfer.sync.rosterOverCap';

/**
 * The roster bound a size refusal hit (`roster` over
 * `REGISTER_CONFIG.rosterCap`, the save schema's `.max`), read off the zod
 * issue's own `maximum`; null when the roster's length is not one of the
 * refused bounds. An entry's field over its bound (`roster.3.species`) is
 * not the roster's length and is left to the general line.
 */
export function rosterBoundRefused(error: unknown): number | null {
    const issues = (error as { issues?: unknown } | null)?.issues;
    if (!Array.isArray(issues)) return null;
    for (const issue of issues) {
        const { code, path, maximum } = (issue ?? {}) as { code?: unknown; path?: unknown; maximum?: unknown };
        const atRoster = Array.isArray(path) && path.length === 1 && path[0] === 'roster';
        if (code === 'too_big' && atRoster && typeof maximum === 'number') return maximum;
    }
    return null;
}

/** Any 413 on a save PUT is this refusal: a proxy's has no keyed body, and means the same. */
export function isTooLargeStatus(status: number): boolean {
    return status === 413;
}

/** The most fields a report names; the rest are counted. */
const FIELDS_REPORTED = 5;

/**
 * The save fields a size refusal names (`schema`): each zod issue's path,
 * dotted, with list positions as `*` so one field is one entry however many
 * of its items failed, and the bound when the issue carries one
 * (`missions (max 256)`). The next PMD-ONLINE-CV is then read off the
 * report, not a production database (2026-12-16: it took a prod query to
 * learn the mission ledger was the field). Empty when the error is not a
 * zod error.
 */
export function saveSizeFields(error: unknown): string[] {
    const issues = (error as { issues?: unknown } | null)?.issues;
    if (!Array.isArray(issues)) return [];
    const fields = new Set<string>();
    for (const issue of issues) {
        const { path, maximum } = (issue ?? {}) as { path?: unknown; maximum?: unknown };
        const at = Array.isArray(path)
            ? path.map(part => (typeof part === 'number' ? '*' : String(part))).join('.')
            : '';
        const bound = typeof maximum === 'number' || typeof maximum === 'bigint' ? ` (max ${maximum})` : '';
        fields.add(`${at || '(save)'}${bound}`);
    }
    return [...fields].sort();
}

/** What is reported when a push is refused for size: the keyed code, where, how big, and which fields. */
export class SaveTooLargeError extends Error {
    readonly code = SAVE_ERRORS.tooLarge;

    constructor(
        readonly source: SaveTooLargeSource,
        /** UTF-8 bytes of the PUT body, when it was serialized. */
        readonly bytes: number | null,
        /** The fields over their bounds (`saveSizeFields`), when this device's parse found them. */
        readonly fields: readonly string[] = [],
    ) {
        super(
            `${SAVE_ERRORS.tooLarge}: refused by ${source}` +
                (bytes === null ? '' : ` at ${bytes} bytes (ceiling ${SAVE_LIMITS.maxBodyBytes})`) +
                describeFields(fields),
        );
        this.name = 'SaveTooLargeError';
    }
}

function describeFields(fields: readonly string[]): string {
    if (fields.length === 0) return '';
    const named = fields.slice(0, FIELDS_REPORTED).join(', ');
    const more = fields.length - FIELDS_REPORTED;
    return ` at ${named}${more > 0 ? ` and ${more} more` : ''}`;
}
