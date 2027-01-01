import { dojoPrizeGrantId } from '../../config/dojo/dojo.config';
import { fishingPrizeGrantId } from '../fishing-records/fishing-records';
import { yardPrizeGrantId } from '../minigames/yard-tickets';
import { dojoPrizesOwned, type PmdDojoRecord } from './dojo-tickets';

/**
 * The prizes that are handed over through the grant ledger, and the save's own
 * word on each. The ledger stays on the device when a cloud save replaces the
 * save, so it can remember a purchase the save does not have; the town records
 * say what the save did buy. Furniture hauled up at the pond counts as a prize
 * there (`FishingOwnable`).
 */
const WALLS: readonly { readonly prefix: string; readonly owned: (town: Town) => unknown }[] = [
    { prefix: yardPrizeGrantId(''), owned: town => town?.yard?.prizes },
    { prefix: dojoPrizeGrantId(''), owned: town => dojoPrizesOwned(town?.dojo) },
    { prefix: fishingPrizeGrantId(''), owned: town => town?.fishing?.prizesOwned },
];

/** The part of `PmdTownRecords` that says it. */
type Town = {
    readonly yard?: { readonly prizes?: unknown };
    readonly dojo?: PmdDojoRecord;
    readonly fishing?: { readonly prizesOwned?: unknown };
} | null | undefined;

const wallOf = (grantId: string) => WALLS.find(({ prefix }) => grantId.startsWith(prefix));

/** Is `grantId` a prize's, whose wall keeps the record of it in the save? */
export function isPrizeGrant(grantId: string): boolean {
    return wallOf(grantId) !== undefined;
}

/** Is `grantId` a prize's, and one the save with these town records does not have? */
export function isPrizeNotHad(town: Town, grantId: string): boolean {
    const wall = wallOf(grantId);
    if (!wall) return false;
    const owned = wall.owned(town);
    return !Array.isArray(owned) || !owned.includes(grantId.slice(wall.prefix.length));
}
