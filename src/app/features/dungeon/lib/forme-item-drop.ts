/**
 * The item that gives a legendary its other forme, from that legendary's own
 * boss and nowhere else (doc 109 §3, owner 2026-12-29). The three fusion tools
 * come the same way, each from the boss its `FUSIONS` row names (doc 113 §3).
 *
 * - Not on a dungeon's first clear: a plain boss cannot join then, so the
 *   item would have nobody to hold it. Each win after it drops the item at
 *   `BALANCE.formeItems.dropChance`, and the `certainByWin`th for certain.
 * - One each. While the player has it (the bag, storage, a Pokémon's hands,
 *   or owed to them), the boss drops no second one. Lost, it can drop again.
 * - A boss with several (Ogerpon's three masks, doc 109 §11) drops one at a
 *   time, always one the player has not got, and the count starts again after
 *   each. With all of them it drops nothing.
 * - A party shares the roll, a hash of the shared run seed as the boss's own
 *   offer is (`bossRecruitRoll`), so nothing is sent. The count to the
 *   certain win is each player's own, and so is which of several they get.
 *
 * The count is the wins without a drop, one profile story flag each, named by
 * the run's seed: a run resumed after its settlement began writes the same
 * flag again and is counted once. The flags go when the item comes, so a boss
 * has at most `certainByWin - 1` of them. The item is a grant named by the run
 * (`ItemGrantService`), given before the flags go: a run settled again finds
 * its grant, owed or paid, and neither drops nor counts.
 */
import { hashString } from '@singularity/pmd-contracts';
import type { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { FUSIONS, HELD_FORMES, type FusionRow, type HeldFormeRow } from '../../../shared/lib/pokemon-data';
import { unitHash } from '../../../shared/lib/util/rng';

const MISS_FLAG_PREFIX = 'forme-item.miss.';

/** Is the switch on that lets a boss drop this row's item? The masks, the Zygardite (doc 114) and the fusion tools (doc 113) each have one of their own. */
export function formeItemDropsOn(row: HeldFormeRow | FusionRow): boolean {
    if ('partner' in row) return BALANCE.fusions.dropsEnabled;
    if (row.mask) return BALANCE.ogerponMasks.dropsEnabled;
    return row.from ? BALANCE.zygardeMega.dropsEnabled : BALANCE.formeItems.dropsEnabled;
}

/** The items `species`' boss drops while their switch is on, one at a time; none for most bosses. */
export function formeItemsOfBoss(species: string): readonly string[] {
    const rows = [...HELD_FORMES.filter(row => row.species === species), ...FUSIONS.filter(row => row.boss === species)];
    // Both of Kyurem's fusions are one item
    return [...new Set(rows.filter(formeItemDropsOn).map(row => row.itemId))];
}

/** The profile flag of one win that dropped nothing. */
export function formeItemMissFlag(dungeonId: string, runSeed: number): string {
    return `${MISS_FLAG_PREFIX}${dungeonId}.${runSeed}`;
}

/** The party's one roll for the item, in [0, 1). */
export function formeItemRoll(runSeed: number, dungeonId: string): number {
    return unitHash(runSeed, hashString(`forme-item:${dungeonId}`));
}

/** Which of the items the player `lacks` a drop is: each as likely, by the run's seed. */
export function pickFormeItem(lacks: readonly string[], runSeed: number, dungeonId: string): string {
    return lacks[Math.floor(unitHash(runSeed, hashString(`forme-item-pick:${dungeonId}`)) * lacks.length)];
}

/** Does this win drop the item, after `misses` wins that did not? */
export function formeItemDrops(misses: number, roll: number): boolean {
    const { dropChance, certainByWin } = BALANCE.formeItems;
    return misses + 1 >= certainByWin || roll < dropChance;
}

/** What the drop reads and writes: the save, and the ledger that hands items over. */
export interface FormeItemHost {
    readonly save: Pick<SaveService, 'getProfile' | 'mutateProfile' | 'getBag' | 'getStorage' | 'getRoster'>;
    readonly grants: Pick<ItemGrantService, 'grant' | 'owed' | 'outcomeOf'>;
}

/** A boss beaten on a dungeon this player had cleared before. */
export interface FormeItemWin {
    readonly dungeonId: string;
    readonly species: string;
    readonly runSeed: number;
    /** The run's bag, which the save does not hold yet. */
    readonly carried: readonly { readonly itemId: string }[];
}

/** Every item the player has anywhere: carried, in the bag or storage, held by a Pokémon, or owed. */
async function ownedItems(host: FormeItemHost, carried: FormeItemWin['carried']): Promise<ReadonlySet<string | null | undefined>> {
    const [bag, storage, roster, owed] = await Promise.all([
        host.save.getBag(),
        host.save.getStorage(),
        host.save.getRoster(),
        host.grants.owed(),
    ]);
    return new Set([...[...carried, ...bag, ...storage, ...owed].map(row => row.itemId), ...roster.map(member => member.heldItem)]);
}

/** Was this run's item handed over already, owed or paid? Its settlement is running again. */
async function runPaid(host: FormeItemHost, grantId: string): Promise<boolean> {
    return (await host.grants.owed()).some(row => row.id === grantId) || (await host.grants.outcomeOf(grantId)) !== null;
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
    const items = formeItemsOfBoss(win.species);
    if (items.length === 0) return null;
    const grantId = `forme-item:${win.dungeonId}:${win.runSeed}`;
    const owned = await ownedItems(host, win.carried);
    const lacks = items.filter(itemId => !owned.has(itemId));
    if (lacks.length === 0 || (await runPaid(host, grantId))) {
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
    const itemId = pickFormeItem(lacks, win.runSeed, win.dungeonId);
    await host.grants.grant({ id: grantId, itemId, qty: 1, source: 'boss' });
    await forgetMisses(host, win.dungeonId);
    return itemId;
}
