import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import type { ScenePack } from '@singularity/pmd-contracts';
import { firstValueFrom } from 'rxjs';
import { SCENE_EDITOR_DIALOG } from '../../../core/dialogs/scene-editor.dialog';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import {
    SceneLedgerService,
    type PlayerStoryImportOutcome,
    type PlayerStoryPlayOutcome,
    type PlayerStoryShelf,
    type PlayerStoryShelfListing,
    type PlayerStoryTemplateEntry,
    type PlayerStoryTemplateOutcome,
} from '../../story/services/scene-ledger.service';
import { mintPackId } from '../lib/pack-editing';
import { gameScenePackRegistries } from '../lib/pack-registries';
import { offeredTemplates, templateCopy } from '../lib/templates';
import { validateScenePack } from '../lib/validate-pack';
import { StoryImportDialogComponent, type StoryImportResult } from '../ui/dialog/story-import-dialog/story-import-dialog.component';
import { loadedEnglishPack } from './english-pack';
import { PlayerStoryStore } from './player-story.store';
import { PackSessionService } from './pack-session.service';
import { packStandsOnMaps, ScenePackPlayerService } from './scene-pack-player.service';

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
 *
 * **Templates** (doc 90 §5, PS-9) are `lib/templates.ts`'s table, offered
 * by what the save remembers (`SceneLedgerService.memory`, the ledger's own
 * read, never a write), so a template from a scene this save has not seen
 * is neither listed nor opened. Picking one opens the editor on a copy
 * under a fresh id, a new story that is kept once the player changes it,
 * as New story is.
 *
 * **Import** (doc 90 §7, PS-10) opens `StoryImportDialogComponent`, which
 * reads a story file or a pasted story against this build and keeps it in
 * the store; Export is the editor's (the Story row).
 *
 * Its own chunk: the app provides `LazyPlayerStoryShelf`
 * (`player-story-shelf.lazy.ts`), which fetches this file on first use, so
 * nothing here is on the boot path.
 */
@Injectable({ providedIn: 'root' })
export class PlayerStoryShelfService implements PlayerStoryShelf {
    private readonly store = inject(PlayerStoryStore);
    private readonly dialogs = inject(DialogService);
    private readonly player = inject(ScenePackPlayerService);
    private readonly translate = inject(TranslateService);
    private readonly ledger = inject(SceneLedgerService);
    private readonly party = inject(PackSessionService);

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
                solo: packStandsOnMaps(pack),
            })),
            unreadable: listing.unreadable.length,
        };
    }

    async play(id: string): Promise<PlayerStoryPlayOutcome> {
        const read = await this.playable(id);
        if (!read.ok) return read.reason;
        const played = await this.player.play(read.pack);
        if (played.ok) return 'played';
        return played.reason === 'solo' ? 'solo' : 'unavailable';
    }

    async show(id: string): Promise<PlayerStoryPlayOutcome> {
        const read = await this.playable(id);
        if (!read.ok) return read.reason;
        const shown = await this.party.show(read.pack);
        return shown === 'shown' ? 'played' : shown;
    }

    /** The stored pack `id`, held to the game's validator over the English pack the game has loaded. */
    private async playable(id: string): Promise<{ ok: true; pack: ScenePack } | { ok: false; reason: 'missing' | 'unreadable' | 'unavailable' }> {
        const read = await this.store.get(id);
        if (!read.ok) return read;
        const english = await loadedEnglishPack(this.translate);
        if (!english) return { ok: false, reason: 'unavailable' };
        const findings = validateScenePack(read.stored.pack, gameScenePackRegistries({ english }));
        if (findings.length > 0) return { ok: false, reason: 'unreadable' };
        return { ok: true, pack: read.stored.pack };
    }

    async edit(id: string | null): Promise<void> {
        const ref = this.dialogs.openDialog(SCENE_EDITOR_DIALOG, id === null ? {} : { data: { packId: id } });
        await firstValueFrom(ref.closed, { defaultValue: undefined });
    }

    async templates(): Promise<readonly PlayerStoryTemplateEntry[]> {
        const offered = offeredTemplates(await this.ledger.memory());
        return offered.map(template => ({ id: template.id, title: template.title, about: template.about, lines: template.family === 'lines' }));
    }

    async fromTemplate(id: string): Promise<PlayerStoryTemplateOutcome> {
        // The gate is asked again here, not trusted from the list: a template is opened only for a save offered it.
        const template = offeredTemplates(await this.ledger.memory()).find(candidate => candidate.id === id);
        if (!template) return 'missing';
        const ref = this.dialogs.openDialog(SCENE_EDITOR_DIALOG, { data: { startFrom: templateCopy(template, mintPackId()) } });
        await firstValueFrom(ref.closed, { defaultValue: undefined });
        return 'opened';
    }

    async importStory(): Promise<PlayerStoryImportOutcome> {
        const ref = this.dialogs.open<StoryImportDialogComponent, never, StoryImportResult>(StoryImportDialogComponent);
        const result = await firstValueFrom(ref.closed, { defaultValue: undefined });
        return result ? { imported: result.title } : null;
    }
}
