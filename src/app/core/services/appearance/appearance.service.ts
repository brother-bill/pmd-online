import { Injectable, inject } from '@angular/core';
import type { Scene } from 'phaser';
import { Subject } from 'rxjs';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { SaveService } from '../save/save.service';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';
import {
    accessorySettingsKey,
    canWearAccessory,
    formatAccessoryLook,
    isEarnedAccessory,
    parseAccessoryLook,
    selectAccessories,
    type AccessoryLook,
} from '../../../shared/config/accessories.config';

/** Cosmetics live in the existing synced settings bag, keyed by roster identity,
 * never species. No inventory or combat stats. An EARNED piece (doc 45 §16.7)
 * is equipped only once it is in the player's owned set — a peer's worn ids
 * never pass through here, so peers are never filtered.
 *
 * A look's cosmetic nudge (parent #7316, pmd-contracts `accessory-fit.ts`)
 * rides inside the same `accessories:<rosterId>` string, written with
 * `formatAccessoryLook` and read with `parseAccessoryLook`: no settings key
 * of its own (doc 93 §3.2, keys are the save's binding limit), no schema
 * bump, and a legacy string reads as no nudge. */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
    private readonly save = inject(SaveService);
    private readonly ownership = inject(WardrobeOwnershipService);
    private readonly changes = new Subject<{ rosterId: string; ids: string[]; fit: AccessoryFit }>();

    /** The ids `rosterId` wears, without the nudge (every caller that only dresses). */
    async get(rosterId: string): Promise<string[]> {
        return (await this.getLook(rosterId)).ids;
    }

    /** What `rosterId` wears and each worn slot's nudge. */
    async getLook(rosterId: string): Promise<AccessoryLook> {
        const profile = await this.save.getProfile();
        return parseAccessoryLook(profile.settings?.[accessorySettingsKey(rosterId)]);
    }

    /**
     * Save what `rosterId` wears. An earned id the player does not own is
     * refused (dropped), never saved. The saved nudge of every slot still
     * worn is kept (a hat swapped for another keeps the hat's nudge); the
     * nudge of a slot left empty is dropped ("No hat" clears it). The kept
     * nudge is read inside the same write, so a `setLook` racing it is never
     * undone by a stale read.
     */
    async set(rosterId: string, ids: readonly string[]): Promise<string[]> {
        const accepted = await this.acceptedIds(ids);
        const look = await this.write(rosterId, accepted, saved => saved.fit);
        return look.ids;
    }

    /**
     * Save what `rosterId` wears AND each slot's nudge, clamped and snapped to
     * the contract's rules (`ACCESSORY_FIT_RULES`). The ownership filter is
     * `set`'s; a nudge for a slot with nothing worn is dropped. Resolves the
     * look as saved.
     */
    async setLook(rosterId: string, ids: readonly string[], fit: AccessoryFit): Promise<AccessoryLook> {
        const accepted = await this.acceptedIds(ids);
        return this.write(rosterId, accepted, () => fit);
    }

    /** Re-read on every scene/leader entry; unsubscribe on shutdown or rebind.
     * A live wardrobe save wins over an older in-flight initial read. */
    async bind(
        scene: Pick<Scene, 'events'>,
        rosterId: string,
        apply: (ids: string[], fit: AccessoryFit) => void,
    ): Promise<() => void> {
        let closed = false;
        let changed = false;
        const subscription = this.changes.subscribe(change => {
            if (change.rosterId !== rosterId) return;
            changed = true;
            apply(change.ids, change.fit);
        });
        const release = () => {
            closed = true;
            subscription.unsubscribe();
            scene.events.off('shutdown', release);
        };
        scene.events.once('shutdown', release);
        try {
            const look = await this.getLook(rosterId);
            if (!closed && !changed) apply(look.ids, look.fit);
            return release;
        } catch (error) {
            release();
            throw error;
        }
    }

    /** The ids worth saving: known, one a slot, and an earned piece only when owned. */
    private async acceptedIds(ids: readonly string[]): Promise<string[]> {
        let chosen = selectAccessories(ids);
        // Only an earned piece needs the owned set, so a free outfit never reads it.
        if (chosen.some(isEarnedAccessory)) {
            const owned = await this.ownership.load();
            chosen = chosen.filter(def => canWearAccessory(def, owned));
        }
        return chosen.map(def => def.id);
    }

    /** One serialized write of the look string; `fitFrom` sees the look saved at that moment. */
    private async write(
        rosterId: string,
        ids: readonly string[],
        fitFrom: (saved: AccessoryLook) => AccessoryFit,
    ): Promise<AccessoryLook> {
        const key = accessorySettingsKey(rosterId);
        const look = await this.save.mutateProfile(current => {
            const value = formatAccessoryLook(ids, fitFrom(parseAccessoryLook(current.settings?.[key])));
            return { patch: { settings: { ...current.settings, [key]: value } }, result: parseAccessoryLook(value) };
        });
        this.changes.next({ rosterId, ids: look.ids, fit: look.fit });
        return look;
    }
}
