import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ACCESSORIES, accessoriesEarnedBy, accessoriesOwnedByCard, cardBadgeFor } from '../../../shared/config/accessories.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { PlayerAliasService } from '../alias/player-alias.service';
import { grantWardrobe, wardrobeRecordOf } from './wardrobe-records';

/**
 * The player's owned set of EARNED accessories (doc 45 §16.7) — a facade over
 * `pmdTownRecords.wardrobe`, the `RestaurantRecordsService` pattern: every
 * write goes through `SaveService.mutateTownRecords`, and the rules are the
 * pure functions in `wardrobe-records.ts`.
 *
 * A piece the player card owns (`cardBadgeFor`: the Trial Laurel, doc 87
 * §10.2) is never in that record. It is owned while the signed-in account's
 * card, as last known on this device, carries its badge, and every answer
 * here is the two together.
 *
 * Only the LOCAL player's own equipping is gated by this set
 * (`AppearanceService.set`, the wardrobe dialog). A peer's piece arrives by
 * presence and is drawn whatever this player owns.
 */
@Injectable({ providedIn: 'root' })
export class WardrobeOwnershipService {
    private readonly save = inject(SaveService);
    private readonly card = inject(PlayerAliasService);
    private readonly _owned = signal<ReadonlySet<string>>(new Set());
    /** The last owned set read or written — for a view that wants it synchronously. */
    readonly owned = this._owned.asReadonly();

    /**
     * The owned set, read fresh from the save. `askCard` asks the server for
     * the player card first, so a badge earned since it was last read counts:
     * for a surface that lists the wardrobe. It waits
     * `BALANCE.wardrobeCardWaitMs` at most, and with no answer by then goes
     * by the last known card, as every other read does.
     */
    async load(options: { askCard?: boolean } = {}): Promise<ReadonlySet<string>> {
        if (options.askCard) await this.askCard();
        const records = await this.save.getTownRecords();
        return this.publish(wardrobeRecordOf(records.wardrobe).owned);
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
        this.publish(fresh.owned);
        return fresh.added;
    }

    /** A milestone was reached: own every piece it earns (`AccessoryDefinition.earnedBy`). */
    grantMilestone(milestone: string): Promise<string[]> {
        return this.grant(accessoriesEarnedBy(milestone));
    }

    private publish(saved: readonly string[]): ReadonlySet<string> {
        const owned = new Set([...saved, ...accessoriesOwnedByCard(this.card.lastKnownBadgeIds())]);
        this._owned.set(owned);
        return owned;
    }

    /** Nothing to ask once the known card owns every card piece: a badge is never taken back. */
    private async askCard(): Promise<void> {
        const known = this.card.lastKnownBadgeIds();
        if (ACCESSORIES.map(cardBadgeFor).every(badge => !badge || known.includes(badge))) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waited = new Promise<void>(resolve => (timer = setTimeout(resolve, BALANCE.wardrobeCardWaitMs)));
        await Promise.race([this.card.load().catch(() => null), waited]);
        clearTimeout(timer);
    }
}
