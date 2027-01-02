import type { Mission } from '@singularity/pmd-contracts';
import { missionResultLabel } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { BALANCE } from '../../../shared/config/balance.config';
import { isEggItem, isFormeItem } from '../../../shared/config/item-registry';
import { dungeonName, type DungeonDef, type DungeonNameTranslate } from '../../../shared/config/dungeon-registry';
import { pitName } from '../../../shared/config/pit-config';
import type { PmdMissionDoc } from '../../../core/services/database/database.service';
import { rescueCodeFrom, rescueJobIdFrom } from '../services/rescue.service';
import type { DungeonEndCause, DungeonEndReason } from '../lib/turn-system/dungeon-turn.store';

/**
 * The pure half of the dungeon's run-end settlement (`RETURN_TO_HUB` →
 * `DungeonScene.returnToHub`): what the returned bag holds and what the
 * results dialog says. Every save write, grant and await stays in the scene,
 * in its order; nothing here touches a service.
 *
 * Its own file, like `deliverPrompt`, so a spec can pin the arithmetic
 * without booting the scene. `loot-return.spec.ts` and `shop-resume.spec.ts`
 * still drive the real handler end to end.
 */

/** A saved bag row as the run hands it back — `collapseStacks`'s shape. */
export interface ReturnedItemRow {
    itemId: string;
    qty: number;
    stickyQty: number;
}

/** The rows with one more copy of each of `items`: a row an item, as the results dialog tracks them. */
export function withItems(rows: readonly ReturnedItemRow[], items: readonly string[]): ReturnedItemRow[] {
    return items.reduce<ReturnedItemRow[]>((all, itemId) => (all.some(row => row.itemId === itemId)
        ? all.map(row => (row.itemId === itemId ? { ...row, qty: row.qty + 1 } : row))
        : [...all, { itemId, qty: 1, stickyQty: 0 }]), [...rows]);
}

/**
 * The credits before any branch fills them in: an uneventful clear. The
 * pit is named by its own title; a def-less run falls back to prose.
 */
export function initialExpeditionResults(
    def: Pick<DungeonDef, 'displayName' | 'nameKey'> | null | undefined,
    isPit: boolean,
    translate: DungeonNameTranslate = key => key,
): ExpeditionResultsData {
    return {
        dungeonName: isPit ? pitName(translate) : (def ? dungeonName(translate, def) : translate('story.results.unknown-dungeon')),
        outcome: 'clear',
        firstClear: false,
        moneyEarned: 0,
        rpEarned: 0,
        moneyLost: 0,
        lootBanked: [],
        lootLostQty: 0,
        rescuesCompleted: 0,
        missionsCompleted: [],
    };
}

/**
 * A raid the wind blew the team out of (doc 30 §1.3): a KICK, never a faint
 * (owner, dec7 2026-12-06). The Kyogre raid's players lost a share of their
 * Poké, a share of the bag and the run's locked Poké to the faint penalty,
 * and the rest of the bag went to storage. The settlement takes it as a
 * walk-out instead (`'escape'`): the bag comes home as a bag and the run's
 * Poké is credited. A raid faint is still a collapse, and so is the wind
 * anywhere but a raid, as in EoS.
 */
export function isRaidKick(
    endReason: DungeonEndReason | null,
    cause: DungeonEndCause | null,
    isRaid: () => boolean,
): boolean {
    return endReason === 'defeat' && cause === 'wind' && isRaid();
}

/** The results heading for a raid kick: the wind's own line, never "Dungeon cleared!". */
export const RAID_KICK_HEADING_KEY = 'story.dungeon.wind.blew-out';

/** Victory money (doc 03 §1): proportional to the dungeon level (`BALANCE.clearMoneyPerDL`). */
export function clearMoney(dungeonLevel: number): number {
    return Math.max(1, Math.round(dungeonLevel)) * BALANCE.clearMoneyPerDL;
}

/**
 * Leaving a dungeon frees every stuck item (owner, 2026-12-04; doc 30 §1.4):
 * the returned rows come home with nothing stuck, whichever way the team
 * left. A frozen SOS run never calls this, since its bag is still inside.
 */
export function unstickReturnedRows(inventory: readonly ReturnedItemRow[]): ReturnedItemRow[] {
    return inventory.map(row => ({ ...row, stickyQty: 0 }));
}

/**
 * Collapse loses a fraction of carried items (doc 03 §4), row by row,
 * rounded down; rows cut to nothing are dropped.
 *
 * The cut itself keeps stickiness (doc 30 §1.4): the stuck share shrinks with
 * the rest, never past the row. The way home then frees it
 * (`unstickReturnedRows`), unless the run freezes for a rescue.
 *
 * A carried Egg is cut like any other item (owner, 2026-12-14: doc 91 §2.4,
 * §12 Q1 answer B). Its row is one of qty 1, so any cut above nothing takes
 * it, and `eggRecordOf` then reads its waiting record, still `bag`, as lost.
 * `eggLost` says so, for the results' own line. A rescue never reaches here:
 * a frozen run keeps its whole bag, the Egg with it.
 *
 * An item that gives a Pokémon another forme is not cut (`isFormeItem`, doc
 * 109) unless `formeItemsToo` (`BALANCE.collapseTakesHeldItems`, owner
 * 2027-01-02). It is one of a kind, so a lone one in the bag then always goes,
 * as an exclusive item does. What the team holds has a draw of its own
 * (`save/collapse-hands.ts`).
 */
export function applyCollapseItemLoss(
    inventory: readonly ReturnedItemRow[],
    lossPct: number = BALANCE.collapseItemLossPct,
    formeItemsToo: boolean = BALANCE.collapseTakesHeldItems,
): { inventory: ReturnedItemRow[]; lostQty: number; eggLost: boolean } {
    const carriedQty = inventory.reduce((sum, e) => sum + e.qty, 0);
    const kept = inventory
        .map(entry => {
            if (!formeItemsToo && isFormeItem(entry.itemId)) return entry;
            const qty = Math.floor(entry.qty * (1 - lossPct));
            return {
                ...entry,
                qty,
                stickyQty: Math.min(qty, Math.floor(entry.stickyQty * (1 - lossPct))),
            };
        })
        .filter(entry => entry.qty > 0);
    const eggQty = (rows: readonly ReturnedItemRow[]) =>
        rows.reduce((sum, e) => sum + (isEggItem(e.itemId) ? e.qty : 0), 0);
    return {
        inventory: kept,
        lostQty: carriedQty - kept.reduce((sum, e) => sum + e.qty, 0),
        eggLost: eggQty(kept) < eggQty(inventory),
    };
}

/**
 * Mission credits: whatever this run's carried missions finished. A player
 * rescue (board job or code) is counted, not labelled — it has its own
 * credit line. Labels keep the save's order.
 */
export function missionCredits(
    missionDocs: readonly PmdMissionDoc[],
    carriedIds: ReadonlySet<string>,
): Pick<ExpeditionResultsData, 'rescuesCompleted' | 'missionsCompleted'> {
    let rescuesCompleted = 0;
    const missionsCompleted: ExpeditionResultsData['missionsCompleted'] = [];
    for (const doc of missionDocs) {
        if (!carriedIds.has(doc.id) || doc.status !== 'completed') continue;
        if (rescueJobIdFrom(doc.id) !== null || rescueCodeFrom(doc.id)) {
            rescuesCompleted++;
        } else {
            missionsCompleted.push(missionResultLabel(doc.missionJson as unknown as Mission));
        }
    }
    return { rescuesCompleted, missionsCompleted };
}

/** Tutorial clears and faints return the entire haul; neither awards a clear bonus. */
export function tutorialSettlement(
    inventory: readonly ReturnedItemRow[],
    runMoney: number,
    endReason: 'clear' | 'defeat' | 'escape' | null,
): { inventory: ReturnedItemRow[]; moneyEarned: number; moneyLost: number; lostQty: number; outcome: typeof endReason } {
    return { inventory: inventory.map(row => ({ ...row })), moneyEarned: runMoney, moneyLost: 0, lostQty: 0, outcome: endReason };
}
