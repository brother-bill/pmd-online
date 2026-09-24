import { Injectable, inject } from '@angular/core';
import type { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { SaveService } from '../save/save.service';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';
import {
    accessorySettingsKey,
    canWearAccessory,
    isEarnedAccessory,
    parseAccessoryIds,
    selectAccessories,
} from '../../../shared/config/accessories.config';

/** Cosmetics live in the existing synced settings bag, keyed by roster identity,
 * never species. No inventory or combat stats. An EARNED piece (doc 45 §16.7)
 * is equipped only once it is in the player's owned set — a peer's worn ids
 * never pass through here, so peers are never filtered. */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
    private readonly save = inject(SaveService);
    private readonly ownership = inject(WardrobeOwnershipService);
    private readonly changes = new Subject<{ rosterId: string; ids: string[] }>();

    async get(rosterId: string): Promise<string[]> {
        const profile = await this.save.getProfile();
        return parseAccessoryIds(profile.settings?.[accessorySettingsKey(rosterId)]);
    }

    /** Save what `rosterId` wears. An earned id the player does not own is refused (dropped), never saved. */
    async set(rosterId: string, ids: readonly string[]): Promise<string[]> {
        let chosen = selectAccessories(ids);
        // Only an earned piece needs the owned set, so a free outfit never reads it.
        if (chosen.some(isEarnedAccessory)) {
            const owned = await this.ownership.load();
            chosen = chosen.filter(def => canWearAccessory(def, owned));
        }
        const accepted = chosen.map(def => def.id);
        await this.save.mutateProfile(current => ({
            patch: { settings: { ...current.settings, [accessorySettingsKey(rosterId)]: accepted.join(',') } },
            result: null,
        }));
        this.changes.next({ rosterId, ids: accepted });
        return accepted;
    }

    /** Re-read on every scene/leader entry; unsubscribe on shutdown or rebind.
     * A live wardrobe save wins over an older in-flight initial read. */
    async bind(scene: Pick<Scene, 'events'>, rosterId: string, apply: (ids: string[]) => void): Promise<() => void> {
        let closed = false;
        let changed = false;
        const subscription = this.changes.subscribe(change => {
            if (change.rosterId !== rosterId) return;
            changed = true;
            apply(change.ids);
        });
        const release = () => {
            closed = true;
            subscription.unsubscribe();
            scene.events.off('shutdown', release);
        };
        scene.events.once('shutdown', release);
        try {
            const ids = await this.get(rosterId);
            if (!closed && !changed) apply(ids);
            return release;
        } catch (error) {
            release();
            throw error;
        }
    }
}
