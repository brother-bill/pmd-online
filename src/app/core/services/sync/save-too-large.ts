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
 */
export type SaveTooLargeSource = 'schema' | 'body' | 'server';

/** The banner line (`transfer.*`, the notice banner's namespace). */
export const SAVE_TOO_LARGE_NOTICE = 'transfer.sync.tooLarge';

/** Any 413 on a save PUT is this refusal: a proxy's has no keyed body, and means the same. */
export function isTooLargeStatus(status: number): boolean {
    return status === 413;
}

/** What is reported when a push is refused for size: the keyed code, where, and how big. */
export class SaveTooLargeError extends Error {
    readonly code = SAVE_ERRORS.tooLarge;

    constructor(
        readonly source: SaveTooLargeSource,
        /** UTF-8 bytes of the PUT body, when it was serialized. */
        readonly bytes: number | null,
    ) {
        super(
            `${SAVE_ERRORS.tooLarge}: refused by ${source}` +
                (bytes === null ? '' : ` at ${bytes} bytes (ceiling ${SAVE_LIMITS.maxBodyBytes})`),
        );
        this.name = 'SaveTooLargeError';
    }
}
