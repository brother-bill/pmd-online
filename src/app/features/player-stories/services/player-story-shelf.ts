import { Injectable, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SCENE_EDITOR_DIALOG } from '../../../core/dialogs/scene-editor.dialog';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import {
    PLAYER_STORY_SHELF,
    type PlayerStoryPlayOutcome,
    type PlayerStoryShelf,
    type PlayerStoryShelfListing,
} from '../../story/services/scene-ledger.service';
import { PlayerStoryStore } from './player-story.store';

/**
 * The scene ledger's "Your stories" tab, filled (doc 90 §3): the packs in
 * this device's `PlayerStoryStore`, and the scene editor opened by key.
 *
 * Play reads the pack and answers why it cannot play: nothing plays a pack
 * until `ScenePackPlayer` (PS-5), so a pack that reads is `'unavailable'`
 * for now. Nothing here, then or later, writes the real save (doc 90 §2).
 */
@Injectable({ providedIn: 'root' })
export class PlayerStoryShelfService implements PlayerStoryShelf {
    private readonly store = inject(PlayerStoryStore);
    private readonly dialogs = inject(DialogService);

    available(): boolean {
        return this.store.available;
    }

    async list(): Promise<PlayerStoryShelfListing> {
        const listing = await this.store.list();
        return {
            entries: listing.packs.map(({ pack, savedAt }) => ({
                id: pack.id,
                title: pack.title,
                scenes: pack.acts.reduce((sum, act) => sum + act.scenes.length, 0),
                savedAt,
            })),
            unreadable: listing.unreadable.length,
        };
    }

    async play(id: string): Promise<PlayerStoryPlayOutcome> {
        const read = await this.store.get(id);
        if (!read.ok) return read.reason;
        return 'unavailable';
    }

    async edit(id: string | null): Promise<void> {
        const ref = this.dialogs.openDialog(SCENE_EDITOR_DIALOG, id === null ? {} : { data: { packId: id } });
        await firstValueFrom(ref.closed, { defaultValue: undefined });
    }
}

/** `PLAYER_STORY_SHELF` is this feature's store and editor. Provided once, in `app.config.ts`. */
export function providePlayerStoryShelf(): Provider {
    return { provide: PLAYER_STORY_SHELF, useExisting: PlayerStoryShelfService };
}
