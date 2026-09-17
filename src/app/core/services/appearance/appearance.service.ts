import { Injectable, inject } from '@angular/core';
import type { Scene } from 'phaser';
import { Subject } from 'rxjs';
import { SaveService } from '../save/save.service';
import { accessorySettingsKey, parseAccessoryIds, selectAccessories } from '../../../shared/config/accessories.config';

/** Cosmetics live in the existing synced settings bag, keyed by roster identity,
 * never species. No inventory, combat stats or database schema changes. */
@Injectable({ providedIn: 'root' })
export class AppearanceService {
    private readonly save = inject(SaveService);
    private readonly changes = new Subject<{ rosterId: string; ids: string[] }>();

    async get(rosterId: string): Promise<string[]> {
        const profile = await this.save.getProfile();
        return parseAccessoryIds(profile.settings?.[accessorySettingsKey(rosterId)]);
    }

    async set(rosterId: string, ids: readonly string[]): Promise<string[]> {
        const accepted = selectAccessories(ids).map(def => def.id);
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
