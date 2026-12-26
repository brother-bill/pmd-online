import { Injectable, inject, type Provider } from '@angular/core';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CARRIED_EGG, type CarriedEgg, type EggBag, type EggWalk } from '../../../core/services/town-ledger/carried-egg';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import type { EggItemBinding } from '../../../shared/lib/items/egg-item-binding';
import {
    eggBindings,
    eggRecordOf,
    waitingEgg,
    withEggHatched,
    withEggItemGiven,
    withArrivalStamped,
    withEggPlace,
    withEggSteps,
    withNewEgg,
    type EggHatch,
    type EggPlace,
    type NewEgg,
    type PmdEgg,
    type PmdEggsRecord,
} from '../../../shared/lib/records/egg-records';

/** Where an `egg` item is, read before a write that settles the record against it. */
interface EggCarriage {
    /** In the bag in town. */
    inBag: boolean;
    /** In a parked run's bag: the bag a run took with it. */
    inRun: boolean;
}

/**
 * What became of an Egg handed over (doc 91 §3.4): in the bag, in the Eggs
 * tab because the bag was full, or refused because one is already waiting
 * (`holding`) or this grant was received before (`duplicate`).
 */
export type EggReceipt = EggPlace | 'holding' | 'duplicate';

/** Take along: in the bag now, no room in it, or no Egg in the Eggs tab. */
export type EggTakeAlong = 'bag' | 'full' | 'none';

/**
 * The player's Eggs (doc 91 §8): the one waiting Egg and the hatched ones
 * that bind an egg item, on `PmdTownRecords.eggs`.
 *
 * It keeps two writes in step. A waiting Egg in the bag is an `egg` row in
 * the bag AND a record, and nothing makes those one write, so every change
 * here is ordered for the reader's rule (`eggRecordOf`: the item is the
 * truth about where the Egg is). The record goes first whenever the item
 * moves second, so a write cut off between them reads as the Egg in the
 * place it really is, never as an Egg lost.
 *
 * Every record write goes through `SaveService.mutateTownRecords`. Where the
 * item is (`carriage`) is read before the mutation, outside its lock: the
 * bag is another collection, and a mutator must stay synchronous.
 *
 * Nothing here grants, walks or hatches by itself. EG-4's turn-in calls
 * `receive`, the dungeon walks through `CARRIED_EGG` (EG-5), and the hatch
 * (`EggHatchService`, EG-6) writes the hatched entry through `markHatched`.
 */
@Injectable({ providedIn: 'root' })
export class EggService implements CarriedEgg {
    private readonly save = inject(SaveService);
    private readonly db = inject(DatabaseService);
    private readonly clock = inject(ServerClock);

    /** The record as stored, settled against where the `egg` item is. */
    async record(): Promise<PmdEggsRecord> {
        const [carriage, records] = await Promise.all([this.carriage(), this.save.getTownRecords()]);
        return eggRecordOf(records.eggs, carried(carriage));
    }

    /** The one waiting Egg, or null. */
    async waiting(): Promise<PmdEgg | null> {
        return waitingEgg(await this.record());
    }

    /**
     * Hand over a new Egg (EG-4's turn-in). It arrives in the bag, or in the
     * Eggs tab when the bag has no room (§3.4), stamped with the server's
     * instant when the clock is trusted and null until it is (§2.1).
     *
     * An `egg` item already carried with no waiting Egg (an inert copy, see
     * `eggRecordOf`) becomes this Egg's item, so the bag never holds two.
     */
    async receive(egg: NewEgg): Promise<EggReceipt> {
        const carriage = await this.carriage();
        const receivedAt = this.trustedNow();
        // In storage first: if the bag write below never lands, that is where
        // the Egg is. An inert carried item is adopted as it stands.
        const place: EggPlace = carried(carriage) ? 'bag' : 'storage';
        const added = await this.mutate(carriage, record => {
            const next = withNewEgg(record, egg, place, receivedAt);
            return typeof next === 'string' ? { next: record, result: next } : { next, result: null };
        });
        if (added) return added;
        if (place === 'bag') return 'bag';
        return (await this.save.addToBag(EGG_ITEM_ID, 1, { enforceCap: true })) ? this.settle('bag') : 'storage';
    }

    /**
     * Stamp the waiting Egg's arrival with the server's instant, if it has
     * none and the clock is now trusted (§2.1). The Egg after, or null.
     */
    async stampArrival(): Promise<PmdEgg | null> {
        const now = this.trustedNow();
        const carriage = await this.carriage();
        return this.mutate(carriage, record => {
            const next = now === null ? record : withArrivalStamped(record, now);
            return { next, result: waitingEgg(next) };
        });
    }

    /** Take along (§3.4): the waiting Egg from the Eggs tab into the bag, if there is room. */
    async takeAlong(): Promise<EggTakeAlong> {
        const egg = await this.waiting();
        if (!egg || egg.place !== 'storage') return 'none';
        if (!(await this.save.addToBag(EGG_ITEM_ID, 1, { enforceCap: true }))) return 'full';
        await this.settle('bag');
        return 'bag';
    }

    /**
     * Leave here (§3.4): the waiting Egg from the bag into the Eggs tab. Only
     * from the bag at home; an Egg in a parked run's bag is that run's.
     * Whether it moved.
     */
    async leaveHere(): Promise<boolean> {
        const [carriage, egg] = await Promise.all([this.carriage(), this.waiting()]);
        if (!carriage.inBag || !egg) return false;
        // The record first: until the item has left the bag, the reader still
        // finds the Egg there, which is where it still is.
        await this.settle('storage');
        if (await this.save.removeFromBag(EGG_ITEM_ID, 1)) return true;
        await this.settle('bag');
        return false;
    }

    /**
     * The waiting Egg where a hatch in town can reach it (doc 91 §2.3): in
     * the town bag, or in the Eggs tab. An Egg in a parked run's bag is with
     * that team, waiting on a rescue, and hatches once it is home.
     */
    async hatchable(): Promise<PmdEgg | null> {
        const [carriage, records] = await Promise.all([this.carriage(), this.save.getTownRecords()]);
        const egg = waitingEgg(eggRecordOf(records.eggs, carried(carriage)));
        if (!egg) return null;
        return carriage.inBag || (egg.place === 'storage' && !carriage.inRun) ? egg : null;
    }

    /**
     * Write the hatch of the waiting Egg `id` (doc 91 §8), once its roster
     * entry has landed: the record first (hatched, or gone without an item),
     * then the `egg` item out of the bag. Cut off between the two, the item
     * left behind has no waiting record, which the reader takes as nothing.
     * Whether the Egg was the one waiting.
     */
    async markHatched(id: string, hatch: EggHatch): Promise<boolean> {
        const carriage = await this.carriage();
        const hatched = await this.mutate(carriage, record => {
            const next = withEggHatched(record, id, hatch);
            return { next, result: next !== record };
        });
        if (hatched && carriage.inBag) await this.save.removeFromBag(EGG_ITEM_ID, 1);
        return hatched;
    }

    /** The hatched Eggs binding an egg item to their Pokémon (doc 91 §6). */
    async bindings(): Promise<PmdEgg[]> {
        return eggBindings(await this.record());
    }

    /** `CarriedEgg.itemBindings`: each hatched Egg's item and the Pokémon it is bound to. */
    async itemBindings(): Promise<EggItemBinding[]> {
        const bound: EggItemBinding[] = [];
        for (const egg of await this.bindings()) {
            if (egg.itemId !== null && egg.rosterId !== null) bound.push({ itemId: egg.itemId, rosterId: egg.rosterId });
        }
        return bound;
    }

    /** Mark the hatched Egg `id`'s item handed over (its grant is in the ledger). */
    async markItemGiven(id: string): Promise<void> {
        const carriage = await this.carriage();
        await this.mutate(carriage, record => ({ next: withEggItemGiven(record, id), result: undefined }));
    }

    /** `CarriedEgg.walking`: the waiting Egg, read as in the run's bag, or looked for in the town bag. */
    async walking(bag: EggBag): Promise<EggWalk | null> {
        if (bag === 'town' && !(await this.carriage()).inBag) return null;
        const egg = waitingEgg(eggRecordOf((await this.save.getTownRecords()).eggs, true));
        return egg ? { id: egg.id, steps: egg.steps, goal: BALANCE.eggs.hatchSteps } : null;
    }

    /** `CarriedEgg.addSteps`: the bag `walking` answered for holds the Egg, which is why it asks. */
    async addSteps(id: string, steps: number): Promise<number | null> {
        return this.mutate({ inBag: false, inRun: true }, record => {
            const next = withEggSteps(record, id, steps);
            const egg = waitingEgg(next);
            return { next, result: egg?.id === id && egg.place === 'bag' ? egg.steps : null };
        });
    }

    /**
     * Write the waiting Egg's place. Every caller holds the `egg` item in the
     * bag at that moment (just added, or not yet taken out), so the record
     * is read that way: read without it, an Egg stored as `bag` would read
     * as lost and this write would drop it.
     */
    private async settle(place: EggPlace): Promise<EggPlace> {
        await this.mutate({ inBag: true, inRun: false }, record => ({
            next: withEggPlace(record, place),
            result: null,
        }));
        return place;
    }

    /**
     * One serialized read-modify-write of `eggs`. The record is read settled
     * against `carriage`, so a write also stores what the reader settled (a
     * lost Egg leaves the save here). Nothing is written when `change` hands
     * back the record it was given and the stored copy already matched it.
     */
    private mutate<T>(
        carriage: EggCarriage,
        change: (record: PmdEggsRecord) => { next: PmdEggsRecord; result: T },
    ): Promise<T> {
        return this.save.mutateTownRecords(current => {
            const record = eggRecordOf(current.eggs, carried(carriage));
            const { next, result } = change(record);
            const unchanged = next === record && sameStored(current.eggs, record);
            return { patch: unchanged ? {} : { eggs: next }, result };
        });
    }

    /** Where the `egg` item is: the bag, and every parked run's bag. */
    private async carriage(): Promise<EggCarriage> {
        const [bag, runs] = await Promise.all([this.save.getBag(), this.db.listRunStates()]);
        return {
            inBag: bag.some(row => row.itemId === EGG_ITEM_ID && row.qty > 0),
            inRun: runs.some(run => run.inventory.some(slot => slot.itemKey === EGG_ITEM_ID && slot.count > 0)),
        };
    }

    /** The server's instant in epoch ms, or null while the clock is not trusted. */
    private trustedNow(): number | null {
        return this.clock.trusted() ? this.clock.now().getTime() : null;
    }
}

function carried(carriage: EggCarriage): boolean {
    return carriage.inBag || carriage.inRun;
}

/** Whether the stored `eggs` already reads as `record`, so writing it would change nothing. */
function sameStored(stored: unknown, record: PmdEggsRecord): boolean {
    if (stored === undefined) return record.eggs.length === 0;
    return JSON.stringify(stored) === JSON.stringify(record);
}

/** The dungeon's Egg is this service's waiting one. Provided once, in `app.config.ts`. */
export function provideCarriedEgg(): Provider {
    return { provide: CARRIED_EGG, useExisting: EggService };
}
