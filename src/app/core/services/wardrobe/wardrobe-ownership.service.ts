import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { accessoriesEarnedBy } from '../../../shared/config/accessories.config';
import { grantWardrobe, wardrobeRecordOf } from './wardrobe-records';

/**
 * The player's owned set of EARNED accessories (doc 45 §16.7) — a facade over
 * `pmdTownRecords.wardrobe`, the `RestaurantRecordsService` pattern: every
 * write goes through `SaveService.mutateTownRecords`, and the rules are the
 * pure functions in `wardrobe-records.ts`.
 *
 * Only the LOCAL player's own equipping is gated by this set
 * (`AppearanceService.set`, the wardrobe dialog). A peer's piece arrives by
 * presence and is drawn whatever this player owns.
 */
@Injectable({ providedIn: 'root' })
export class WardrobeOwnershipService {
    private readonly save = inject(SaveService);
    private readonly _owned = signal<ReadonlySet<string>>(new Set());
    /** The last owned set read or written — for a view that wants it synchronously. */
    readonly owned = this._owned.asReadonly();

    async load(): Promise<ReadonlySet<string>> {
        const records = await this.save.getTownRecords();
        const owned = new Set(wardrobeRecordOf(records.wardrobe).owned);
        this._owned.set(owned);
        return owned;
    }

    /** Own these earned ids. Idempotent: an id already owned writes nothing. Returns the ids that were NEW. */
    async grant(ids: readonly string[]): Promise<string[]> {
        const fresh = await this.save.mutateTownRecords(current => {
            const before = wardrobeRecordOf(current.wardrobe);
            const after = grantWardrobe(before, ids);
            if (after === before) return { patch: {}, result: { owned: after.owned, added: [] as string[] } };
            return {
                patch: { wardrobe: after },
                result: { owned: after.owned, added: after.owned.filter(id => !before.owned.includes(id)) },
            };
        });
        this._owned.set(new Set(fresh.owned));
        return fresh.added;
    }

    /** A milestone was reached: own every piece it earns (`AccessoryDefinition.earnedBy`). */
    grantMilestone(milestone: string): Promise<string[]> {
        return this.grant(accessoriesEarnedBy(milestone));
    }
}
