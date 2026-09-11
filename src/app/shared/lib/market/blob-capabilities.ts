import { PmdProfileSchema } from '@singularity/pmd-contracts';

/**
 * What the cloud-sync blob can actually carry (doc 21 §3.6 / M-A).
 *
 * `PmdProfileSchema` is a plain Zod object, so it STRIPS keys it does not
 * declare: a profile field the schema has never heard of survives locally and
 * then quietly vanishes the first time the save round-trips through
 * `SyncService.restoreFromServer`. Persian-Bank `bankMoney` is exactly such a
 * field today.
 *
 * That makes withdrawing Poké from the Trade Post into `bankMoney` unsafe:
 * the player would take real money out of the Vault (server-side, gone) and
 * lose it on the next restore. So the action is gated — and the gate is a
 * FEATURE DETECT rather than a hand-flipped flag: the day M-A adds
 * `bankMoney` to the profile schema, this returns true on its own and the
 * withdrawal opens with no code change here.
 */
function detect(field: string): boolean {
    const probe: Record<string, unknown> = {
        id: 'main',
        teamName: 'probe',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '1970-01-01T00:00:00.000Z',
        [field]: 1,
    };
    const parsed = PmdProfileSchema.safeParse(probe);
    return parsed.success && (parsed.data as Record<string, unknown>)[field] === 1;
}

/**
 * Whether the sync blob preserves `profile.bankMoney`. False until doc 21
 * M-A lands; the Trade Post shows Pelipper's keyed "the ledger isn't ready"
 * line instead of a Withdraw button for Poké rows.
 */
export const BLOB_CARRIES_BANK_MONEY: boolean = detect('bankMoney');
