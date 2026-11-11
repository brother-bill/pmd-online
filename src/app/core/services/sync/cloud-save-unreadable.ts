import type { ZodError } from 'zod';

/**
 * A cloud save this build cannot read (review of #1388, item 4).
 *
 * `GET /pmd/save` answered, but its blob fails `PmdSaveBlobSchema`: a save
 * written by a newer build, or damaged on the way. The pull reads that as no
 * answer, because pushing over a save nobody here can read would destroy it,
 * so this device stops backing up until the save becomes readable. That used
 * to happen in silence. Now the player is told once a page, through the
 * notice banner, and it is reported once, because the fix is ours.
 */
export const CLOUD_SAVE_UNREADABLE_NOTICE = 'transfer.sync.unreadable';

/**
 * What is reported: where the blob failed the schema, by path and issue code
 * only. Never the values, which are the player's save.
 */
export class CloudSaveUnreadableError extends Error {
    readonly issues: readonly string[];

    /** `what` names the save that failed: the cloud's, or a parked one (`save-owner.ts`). */
    constructor(error: ZodError, what = 'cloud save') {
        const issues = error.issues.slice(0, 10).map(issue => `${issue.path.join('.') || '(root)'}: ${issue.code}`);
        super(`${what} failed the save schema (${error.issues.length} issue(s)): ${issues.join('; ')}`);
        this.name = 'CloudSaveUnreadableError';
        this.issues = issues;
    }
}
