import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import type { ScenePack } from '@singularity/pmd-contracts';
import { mintPackId } from '../lib/pack-editing';
import { readStoryFile, readStoryText, storyCopy, type StoryFileRead } from '../lib/pack-file';
import { gameScenePackRegistries } from '../lib/pack-registries';
import type { ScenePackRegistries } from '../lib/validate-pack';
import { loadedEnglishPack } from './english-pack';
import { PlayerStoryStore } from './player-story.store';

/** A story file read, or `noWords`: the English pack its keys are checked against could not be had (offline before it ever loaded). */
export type StoryImportRead = StoryFileRead | { readonly ok: false; readonly reason: 'noWords' };

/**
 * What keeping an imported story would do on this device:
 *
 * - `new`: no story of its id is here;
 * - `same`: this exact story is here already (an export imported back);
 * - `differs`: a story of its id is here and is not this one (an older
 *   export of a story edited since, or a row this build cannot read);
 * - `unavailable`: this device keeps no stories.
 */
export type StoryImportPlan = 'new' | 'same' | 'differs' | 'unavailable';

/** How to keep it: as itself (`new`), over the story of its id (`replace`), or beside it under a new id (`copy`). */
export type StoryImportKeep = 'new' | 'replace' | 'copy';

/** The story kept, under the id it now has; or why not, nothing written. */
export type StoryImportSaved =
    | { readonly ok: true; readonly id: string; readonly hash: string }
    | { readonly ok: false; readonly reason: 'conflict' | 'full' | 'unavailable' | 'invalid' };

/**
 * Importing a story file into this device's store (doc 90 §7, §8; PS-10).
 * Reading checks the file against the game the player is running (its
 * species, paintings, sounds and our English lines); keeping it is one
 * write, so a refused or abandoned import leaves the shelf as it was.
 * Nothing here touches the save.
 */
@Injectable({ providedIn: 'root' })
export class StoryImportService {
    private readonly store = inject(PlayerStoryStore);
    private readonly translate = inject(TranslateService);

    /** Whether this device can keep stories at all. */
    get available(): boolean {
        return this.store.available;
    }

    /** Read a picked file (its size is judged before it is read). */
    async readFile(file: Blob): Promise<StoryImportRead> {
        const registries = await this.registries();
        return registries ? readStoryFile(file, registries) : { ok: false, reason: 'noWords' };
    }

    /** Read a pasted text: a story file, or a bare pack. */
    async readText(text: string): Promise<StoryImportRead> {
        const registries = await this.registries();
        return registries ? readStoryText(text, registries) : { ok: false, reason: 'noWords' };
    }

    /** What keeping `pack` (whose hash is `hash`) would do here. */
    async plan(pack: ScenePack, hash: string): Promise<StoryImportPlan> {
        const stored = await this.store.get(pack.id);
        if (stored.ok) return stored.stored.hash === hash ? 'same' : 'differs';
        switch (stored.reason) {
            case 'missing':
                return 'new';
            case 'unreadable':
                return 'differs';
            case 'unavailable':
                return 'unavailable';
        }
    }

    /** Keep `pack` as the player chose. */
    async keep(pack: ScenePack, how: StoryImportKeep): Promise<StoryImportSaved> {
        const kept = how === 'copy' ? storyCopy(pack, mintPackId()) : pack;
        // A new story or a copy must still be new when it lands (another tab
        // may have imported it meanwhile); Replace overwrites on purpose.
        const saved = await this.store.save(kept, how === 'replace' ? {} : { expect: null });
        if (saved.ok) return { ok: true, id: kept.id, hash: saved.hash };
        switch (saved.reason) {
            case 'conflict':
                return { ok: false, reason: 'conflict' };
            case 'quota':
            case 'deviceFull':
                return { ok: false, reason: 'full' };
            case 'unavailable':
                return { ok: false, reason: 'unavailable' };
            case 'invalid':
            case 'tooLarge':
                return { ok: false, reason: 'invalid' };
        }
    }

    private async registries(): Promise<ScenePackRegistries | null> {
        const english = await loadedEnglishPack(this.translate);
        return english ? gameScenePackRegistries({ english }) : null;
    }
}
