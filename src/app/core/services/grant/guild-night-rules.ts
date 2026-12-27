import type { SaveSlotId } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';
import { mintId } from '../../../shared/lib/util/mint-id';
import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * Guild night's reward on its way into a save (doc 107 §7), Angular-free: the
 * keys of what is being collected, and the receipt a collected one leaves.
 * The rule is a money gift's (`gift-rules.ts`): the key is stored for this
 * save slot before it is sent, so a lost answer is asked again under the key
 * the server may already have, and another slot or device has another key.
 */

/** Rewards asked for whose answer has not been settled in this slot's save. */
export const GUILD_NIGHT_COLLECT_KEY = 'pmd.guild.night-collect';

export interface CollectEntry {
    /** `GuildNightReward.ready.id`. */
    readonly rewardId: number;
    /** The account it was earned by: nobody else may ask for it. */
    readonly userId: number;
    readonly collectKey: string;
}

export function readCollects(slot: SaveSlotId): CollectEntry[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(slotScopedKey(GUILD_NIGHT_COLLECT_KEY, slot)) ?? '[]');
        if (!Array.isArray(stored)) return [];
        return stored.flatMap((row: unknown): CollectEntry[] => {
            if (!isRecord(row)) return [];
            const { rewardId, userId, collectKey } = row;
            return typeof rewardId === 'number' && typeof userId === 'number' && typeof collectKey === 'string' && collectKey
                ? [{ rewardId, userId, collectKey }]
                : [];
        });
    } catch {
        return [];
    }
}

function writeCollects(entries: readonly CollectEntry[], slot: SaveSlotId): void {
    const key = slotScopedKey(GUILD_NIGHT_COLLECT_KEY, slot);
    try {
        if (entries.length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(entries));
    } catch {
        /* storage full or blocked: `recordCollect` reads back what is there */
    }
}

/**
 * The key to collect `rewardId` with, stored before this returns: the one it
 * was first asked for with, else a new one. Null when this device could not
 * store it. Then it must not be sent: the server would keep a key nobody
 * has, while a reward nobody asked for stays ready.
 */
export function recordCollect(rewardId: number, userId: number, slot: SaveSlotId): string | null {
    const keyOf = (entries: readonly CollectEntry[]) => entries.find(entry => entry.rewardId === rewardId)?.collectKey ?? null;
    const entries = readCollects(slot);
    const known = keyOf(entries);
    if (known !== null) return known;
    writeCollects([...entries, { rewardId, userId, collectKey: mintId() }], slot);
    return keyOf(readCollects(slot));
}

export function clearCollect(rewardId: number, slot: SaveSlotId): void {
    writeCollects(readCollects(slot).filter(entry => entry.rewardId !== rewardId), slot);
}

/** The story flag a collected reward leaves in the save, set in the same write as its Poké. */
export function guildNightRewardFlag(rewardId: number): string {
    return `guild.night.${rewardId}`;
}
