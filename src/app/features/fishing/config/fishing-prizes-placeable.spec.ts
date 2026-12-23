import { EMOTE_REGISTRY, emotePrizeId } from '../../../shared/config/emotes/emote-registry';
import { PACK_PRIZES } from '../../../shared/config/pack-prizes.config';
import {
    FISHING_JUNK,
    FISHING_PRIZES,
    fishingOwnables,
    type FishingOwnable,
} from '../../../shared/config/fishing/fishing.config';
import { FURNITURE_LAYERS, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { getItemDef } from '../../../shared/config/item-registry';

/**
 * The prize-wall audit (doc 27 §7.3 × doc 31): nothing the pond records as
 * OWNED may be a receipt for an object that does not exist.
 *
 * The bug this is the guard for: the aquarium and the three junk pieces were
 * sold or hauled up, written into `prizesOwned`, and then existed nowhere —
 * no registry row to place, no item in the bag, no way to ask why. Ownership
 * with nothing behind it is worse than not selling the thing at all.
 *
 * So every id the pond can write into `prizesOwned` has to answer one of two
 * ways, and the union in `FishingPrizeKind` is where it answers:
 *
 *  - `furniture` — it names a `FURNITURE_REGISTRY` row, and that row is
 *    placeable: the editor's palette finds it by id, and the grant that
 *    delivers it has an `ItemDef` to put in the bag.
 *  - `rod-skin` / `emote` — a DECLARED cosmetic. Rod skins are a bobber
 *    colour and a cast particle (§7.3) and emotes are chat rows; neither is
 *    an object and neither is expected to be one.
 *
 * A new prize that is neither fails here with its id in the message, which is
 * the point: the failure names the offender rather than leaving whoever runs
 * into it to re-derive this whole chain.
 */

/** How an offender is printed — id, table, and what it was missing. */
function offender(row: FishingOwnable, why: string): string {
    return `${row.id} (${row.from} table): ${why}`;
}

describe('the pond only records ownership of things that exist (doc 27 §7.3 × doc 31)', () => {
    it('every awardable prize is placeable furniture or a declared cosmetic', () => {
        const offenders: string[] = [];
        for (const row of fishingOwnables()) {
            if (row.kind !== 'furniture') {
                // A cosmetic kind is an answer, not an escape hatch: it must
                // not also claim a piece, or two surfaces disagree about what
                // buying it does.
                if (row.furnitureId) {
                    offenders.push(
                        offender(row, `kind '${row.kind}' must not name furniture`),
                    );
                }
                continue;
            }
            if (!row.furnitureId) {
                offenders.push(offender(row, 'furniture prize names no registry row'));
                continue;
            }
            const def = getFurnitureDef(row.furnitureId);
            if (!def) {
                offenders.push(
                    offender(row, `'${row.furnitureId}' is not in FURNITURE_REGISTRY`),
                );
                continue;
            }
            // Placeable means the home editor can actually take it: the
            // palette counts bag + storage rows by furniture id
            // (`HomeEditorStore.refreshCatalogue`), so the ItemDef has to
            // exist too, and the piece needs a layer the grid understands.
            const item = getItemDef(row.furnitureId);
            if (!item || item.category !== 'furniture') {
                offenders.push(
                    offender(row, `'${row.furnitureId}' has no furniture ItemDef to grant`),
                );
            }
            if (!FURNITURE_LAYERS.includes(def.layer)) {
                offenders.push(offender(row, `'${row.furnitureId}' has no placement layer`));
            }
        }

        expect(
            offenders,
            `Fishing prizes recorded as owned with no placeable object behind them:\n  ${offenders.join(
                '\n  ',
            )}\nEither point the row at a FURNITURE_REGISTRY piece, add the row to that registry, or declare it a cosmetic kind (doc 27 §7.3).`,
        ).toEqual([]);
    });

    it('covers both tables a `prizesOwned` id can come from', () => {
        // The junk pieces went unaudited precisely because the wall was the
        // only table anyone thought to look at. If a third table ever writes
        // into `prizesOwned`, this is the assertion that has to be widened.
        const ids = fishingOwnables().map(row => row.id);
        for (const prize of FISHING_PRIZES) expect(ids).toContain(prize.id);
        for (const junk of FISHING_JUNK.filter(j => j.kind === 'furniture')) {
            expect(ids).toContain(junk.id);
        }
        expect(new Set(ids).size, 'a prize id is a save key — no duplicates').toBe(ids.length);
    });

    it('the declared cosmetics really are cosmetics', () => {
        // Rod skins live on `fishing.rodSkin` (§7.3) and emote rows must be
        // real emotes — a `kind` is a claim, and these are the two claims
        // that cannot be checked against the furniture registry.
        const emoteIds = new Set(EMOTE_REGISTRY.map(def => emotePrizeId(def.id)));
        for (const row of fishingOwnables()) {
            if (row.kind === 'ware') expect(PACK_PRIZES[row.id]?.wall, row.id).toBe('pond');
            if (row.kind === 'rod-skin') expect(row.id).toMatch(/^skin-/);
            if (row.kind === 'emote') expect(emoteIds.has(row.id), row.id).toBe(true);
        }
    });

    it('a furniture prize is not sold twice under two ids', () => {
        const pieces = fishingOwnables()
            .filter(row => row.kind === 'furniture')
            .map(row => row.furnitureId);
        expect(new Set(pieces).size).toBe(pieces.length);
    });
});
