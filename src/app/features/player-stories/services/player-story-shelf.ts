import { Injectable, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { SCENE_EDITOR_DIALOG } from '../../../core/dialogs/scene-editor.dialog';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import {
    PLAYER_STORY_SHELF,
    type PlayerStoryPlayOutcome,
    type PlayerStoryShelf,
    type PlayerStoryShelfListing,
} from '../../story/services/scene-ledger.service';
import { gameScenePackRegistries } from '../lib/pack-registries';
import { validateScenePack } from '../lib/validate-pack';
import { PlayerStoryStore } from './player-story.store';
import { ScenePackPlayerService } from './scene-pack-player.service';

/**
 * The scene ledger's "Your stories" tab, filled (doc 90 §3): the packs in
 * this device's `PlayerStoryStore`, and the scene editor opened by key.
 *
 * Play reads the pack, holds it to the game's validator over the English
 * pack the game has loaded (a pack naming a key, a species or a sound this
 * build lacks is `'unreadable'`, never half played), and plays it from its
 * start through `ScenePackPlayerService` (PS-5) on the scene the player
 * stands in. Nothing here writes the real save (doc 90 §2).
 *
 * The caller closes its own dialogs first, as the ledger's staged replay
 * does: the painted stage is drawn on the game's canvas, under any dialog.
 */
@Injectable({ providedIn: 'root' })
export class PlayerStoryShelfService implements PlayerStoryShelf {
    private readonly store = inject(PlayerStoryStore);
    private readonly dialogs = inject(DialogService);
    private readonly player = inject(ScenePackPlayerService);
    private readonly translate = inject(TranslateService);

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
        const english = await this.englishPack();
        if (!english) return 'unavailable';
        const findings = validateScenePack(read.stored.pack, gameScenePackRegistries({ english }));
        if (findings.length > 0) return 'unreadable';
        const played = await this.player.play(read.stored.pack);
        if (played.ok) return 'played';
        return played.reason === 'solo' ? 'solo' : 'unavailable';
    }

    /** The English pack every key is checked against (doc 90 §1.3): loaded at boot as the default language. */
    private async englishPack(): Promise<unknown> {
        const loaded: unknown = this.translate.translations['en'];
        if (loaded) return loaded;
        return firstValueFrom(this.translate.getTranslation('en'), { defaultValue: null }).catch(() => null);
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
