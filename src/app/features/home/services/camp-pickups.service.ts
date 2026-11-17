import { Injectable, computed, inject, signal } from '@angular/core';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { GrantResult } from '../../../core/services/grant/item-grant.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { GardenService } from './garden.service';
import { HomeTerrainService } from './home-terrain.service';
import { HomeVisitStore } from './home-visit.store';
import { campPickup, campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import type { CampPickupNode } from '../../../shared/config/camp/camp-pickups.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { isAvailable, regrowsOn, take } from '../../../shared/lib/camp-pickups/camp-pickups';
import type { PickupStamps } from '../../../shared/types/records/pickups';

/**
 * Ground pickups on the owner's camp (ticket #3303, step 6) — a FACADE in
 * `GardenService`'s shape: the rules are pure (`shared/lib/camp-pickups/camp-pickups.ts`),
 * the nodes are authored (`CAMP_PICKUPS`), the stamps belong to `SaveService`
 * through `TownRecordsService.mutatePickups`, the day belongs to the garden,
 * and the item belongs to `ItemGrantService`. What is left here is the ORDER:
 *
 *  1. roll the garden to the reachable day, as `GardenService.harvest` does,
 *     so the pickup and the flowers stand on one day pointer;
 *  2. stamp the node taken in town records — the once-bound, and the write
 *     that decides which of two presses wins;
 *  3. only then pay, through the grant ledger, under an id minted from the
 *     node and the day (`pickup:<terrain>:<node>:<day>`), so a replayed take
 *     of the same morning can never pay twice.
 *
 * The worst case of that order is a tab dying between 2 and 3: a node bare
 * until tomorrow with nothing paid for it, which is a twig. The other order
 * would be a twig paid with the node still lying there, which is a farm.
 *
 * ## Owner-authoritative (MP-1, doc 22 §6)
 *
 * A visitor stands on the owner's camp but owns none of it, and the party
 * snapshot does not carry the owner's stamps, so there is nothing true a
 * guest could be shown: `available()` is empty while visiting, and `take`
 * refuses with `visiting`, which the scene says out loud.
 */

/** Why a take did not happen — each one has a line to say (WCAG 4.1.3). */
export type PickupRefusal = 'visiting' | 'no-such-node' | 'regrowing';

export type PickupTakeResult =
    | {
          ok: true;
          node: CampPickupNode;
          /** The garden day it was taken on. */
          dayKey: string;
          /** The garden day it is back. */
          regrowsOn: string;
          /** Where the item went, or `pending` when it is owed for want of room. */
          grant: GrantResult;
      }
    | { ok: false; reason: PickupRefusal; regrowsOn?: string };

interface PickupView {
    terrain: TerrainId;
    day: string;
    stamps: PickupStamps;
}

@Injectable({ providedIn: 'root' })
export class CampPickupsService {
    private readonly itemGrants = inject(ItemGrantService);
    private readonly records = inject(TownRecordsService);
    private readonly garden = inject(GardenService);
    private readonly terrains = inject(HomeTerrainService);
    private readonly visits = inject(HomeVisitStore);
    private pending: Promise<unknown> = Promise.resolve();

    /** The last read of the stamps and the day, or null before the first. */
    private readonly view = signal<PickupView | null>(null);

    /**
     * The nodes lying on the ground right now, on the camp the base stands
     * on. Empty until `refresh` has read the save, while visiting, and for a
     * terrain whose nodes are not authored.
     */
    readonly available = computed<readonly CampPickupNode[]>(() => {
        const view = this.view();
        if (!view || this.visits.readOnly() || view.terrain !== this.terrains.terrain()) return [];
        return campPickupsFor(view.terrain).filter(node => isAvailable(node, view.stamps, view.day));
    });

    /** Serialize reads and takes, so a slow read never lands over a take. */
    private serial<T>(work: () => Promise<T>): Promise<T> {
        const result = this.pending.then(work);
        this.pending = result.catch(() => undefined);
        return result;
    }

    /**
     * Re-read the stamps and the garden's day into `available()`. Writes
     * nothing: the day is `GardenService.today()`, not a roll.
     */
    refresh(): Promise<readonly CampPickupNode[]> {
        return this.serial(async () => {
            const terrain = this.terrains.terrain();
            const day = await this.garden.today();
            this.view.set({ terrain, day, stamps: await this.records.pickups(terrain) });
            return this.available();
        });
    }

    take(nodeId: string): Promise<PickupTakeResult> {
        return this.serial(() => this.takeOnce(nodeId));
    }

    private async takeOnce(nodeId: string): Promise<PickupTakeResult> {
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
        const terrain = this.terrains.terrain();
        const node = campPickup(terrain, nodeId);
        if (!node) return { ok: false, reason: 'no-such-node' };

        const { dayKey } = await this.garden.rollToToday();
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };

        const stamped = await this.records.mutatePickups(terrain, stamps => {
            const next = take(stamps, node.id, dayKey);
            return next
                ? { stamps: next, result: { taken: true, stamps: next } }
                : { stamps, result: { taken: false, stamps } };
        });
        this.view.set({ terrain, day: dayKey, stamps: stamped.stamps });
        const back = regrowsOn(node, stamped.stamps);
        if (!stamped.taken) {
            return { ok: false, reason: 'regrowing', ...(back ? { regrowsOn: back } : {}) };
        }

        const grant = await this.itemGrants.grant({
            id: `pickup:${terrain}:${node.id}:${dayKey}`,
            itemId: node.itemId,
            qty: node.qty,
            source: 'pickup',
        });
        return { ok: true, node, dayKey, regrowsOn: back ?? dayKey, grant };
    }
}
