/**
 * The item that gives a legendary its other forme, from that legendary's own
 * boss and nowhere else (doc 109 §3, owner 2026-12-29).
 *
 * - Not on a dungeon's first clear: a plain boss cannot join then, so the
 *   item would have nobody to hold it. Each win after it drops the item at
 *   `BALANCE.formeItems.dropChance`, and the `certainByWin`th for certain.
 * - One each. While the player has it (the bag, storage, a Pokémon's hands,
 *   or owed to them), the boss drops no second one. Lost, it can drop again.
 * - A party shares the roll, a hash of the shared run seed as the boss's own
 *   offer is (`bossRecruitRoll`), so nothing is sent. The count to the
 *   certain win is each player's own.
 *
 * The count is the wins without a drop, one profile story flag each, named by
 * the run's seed: a run resumed after its settlement began writes the same
 * flag again and is counted once. The flags go when the item comes, so an
 * item has at most `certainByWin - 1` of them. The item is a grant named by
 * the run (`ItemGrantService`), given before the flags go: a reload in
 * between finds the item owed and drops no other.
 */
import { hashString } from '@singularity/pmd-contracts';
import type { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { HELD_FORMES, type HeldFormeRow } from '../../../shared/lib/pokemon-data';
import { unitHash } from '../../../shared/lib/util/rng';

const MISS_FLAG_PREFIX = 'forme-item.miss.';

/** Is the switch on that lets a boss drop this row's item? The Zygardite has one of its own (doc 114). */
export function formeItemDropsOn(row: HeldFormeRow): boolean {
    return row.from ? BALANCE.zygardeMega.dropsEnabled : BALANCE.formeItems.dropsEnabled;
}

/** The item `species`' boss drops while its switch is on, or undefined for a boss with none. */
export function formeItemOfBoss(species: string): string | undefined {
    return HELD_FORMES.find(row => row.species === species && formeItemDropsOn(row))?.itemId;
}

/** The profile flag of one win that dropped nothing. */
export function formeItemMissFlag(dungeonId: string, runSeed: number): string {
    return `${MISS_FLAG_PREFIX}${dungeonId}.${runSeed}`;
}

/** The party's one roll for the item, in [0, 1). */
export function formeItemRoll(runSeed: number, dungeonId: string): number {
    return unitHash(runSeed, hashString(`forme-item:${dungeonId}`));
}

/** Does this win drop the item, after `misses` wins that did not? */
export function formeItemDrops(misses: number, roll: number): boolean {
    const { dropChance, certainByWin } = BALANCE.formeItems;
    return misses + 1 >= certainByWin || roll < dropChance;
}

/** What the drop reads and writes: the save, and the ledger that hands items over. */
export interface FormeItemHost {
    readonly save: Pick<SaveService, 'getProfile' | 'mutateProfile' | 'getBag' | 'getStorage' | 'getRoster'>;
    readonly grants: Pick<ItemGrantService, 'grant' | 'owed'>;
}

/** A boss beaten on a dungeon this player had cleared before. */
export interface FormeItemWin {
    readonly dungeonId: string;
    readonly species: string;
    readonly runSeed: number;
    /** The run's bag, which the save does not hold yet. */
    readonly carried: readonly { readonly itemId: string }[];
}

/** Has the player this item anywhere: carried, in the bag or storage, held by a Pokémon, or owed? */
async function hasItem(host: FormeItemHost, itemId: string, carried: FormeItemWin['carried']): Promise<boolean> {
    const is = (row: { readonly itemId: string }): boolean => row.itemId === itemId;
    if (carried.some(is)) return true;
    const [bag, storage, roster, owed] = await Promise.all([
        host.save.getBag(),
        host.save.getStorage(),
        host.save.getRoster(),
        host.grants.owed(),
    ]);
    return bag.some(is) || storage.some(is) || owed.some(is) || roster.some(member => member.heldItem === itemId);
}

/** Forget the wins without a drop. Deleted, not set false: each is named by a run and would stay for good. */
async function forgetMisses(host: FormeItemHost, dungeonId: string): Promise<void> {
    const prefix = `${MISS_FLAG_PREFIX}${dungeonId}.`;
    await host.save.mutateProfile(({ storyFlags }) => {
        const kept = Object.entries(storyFlags).filter(([flag]) => !flag.startsWith(prefix));
        const none = kept.length === Object.keys(storyFlags).length;
        return { patch: none ? {} : { storyFlags: Object.fromEntries(kept) }, result: null };
    });
}

/** Settle one win: the item it dropped, already handed over, or null. */
export async function settleFormeItem(host: FormeItemHost, win: FormeItemWin): Promise<string | null> {
    const itemId = formeItemOfBoss(win.species);
    if (!itemId) return null;
    if (await hasItem(host, itemId, win.carried)) {
        await forgetMisses(host, win.dungeonId);
        return null;
    }
    const own = formeItemMissFlag(win.dungeonId, win.runSeed);
    const prefix = `${MISS_FLAG_PREFIX}${win.dungeonId}.`;
    const { storyFlags } = await host.save.getProfile();
    const misses = Object.keys(storyFlags).filter(flag => flag.startsWith(prefix) && flag !== own && storyFlags[flag]).length;
    if (!formeItemDrops(misses, formeItemRoll(win.runSeed, win.dungeonId))) {
        await host.save.mutateProfile(current => ({
            patch: { storyFlags: { ...current.storyFlags, [own]: true } },
            result: null,
        }));
        return null;
    }
    await host.grants.grant({ id: `forme-item:${win.dungeonId}:${win.runSeed}`, itemId, qty: 1, source: 'boss' });
    await forgetMisses(host, win.dungeonId);
    return itemId;
}
