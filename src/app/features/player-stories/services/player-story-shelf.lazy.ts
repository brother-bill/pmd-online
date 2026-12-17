import { EnvironmentInjector, Injectable, InjectionToken, inject, runInInjectionContext } from '@angular/core';
import type { Provider } from '@angular/core';
import {
    PLAYER_STORY_SHELF,
    type PlayerStoryPlayOutcome,
    type PlayerStoryImportOutcome,
    type PlayerStoryShelf,
    type PlayerStoryShelfListing,
    type PlayerStoryTemplateEntry,
    type PlayerStoryTemplateOutcome,
} from '../../story/services/scene-ledger.service';
import type { PlayerStoryShelfService } from './player-story-shelf';

/**
 * The "Your stories" shelf as the app provides it (doc 90 §3): a stand-in
 * that fetches the feature on first use. Everything behind the shelf (the
 * store, the validator, the player, the painted and map stages) is a chunk
 * of its own, so none of it is on the boot path the title screen downloads
 * (`scripts/boot-js.mjs`, PMD-04: the closure stood ~114 KB under its cap
 * when PS-6 landed, and this feature alone was ~55 KB of it).
 *
 * Nothing on the shelf is needed before the player opens the Team Log, and
 * a fetch that fails (a deploy mid-session) is asked for again next time.
 */

/** The real shelf, from its chunk, built in the app's injector. */
export type PlayerStoryShelfLoader = (injector: EnvironmentInjector) => Promise<PlayerStoryShelf>;

let shelfLoad: Promise<typeof PlayerStoryShelfService> | null = null;

/** `PlayerStoryShelfService` from its chunk, fetched once. */
function loadShelfService(): Promise<typeof PlayerStoryShelfService> {
    shelfLoad ??= import('./player-story-shelf').then(
        module => module.PlayerStoryShelfService,
        (error: unknown) => {
            // A failed fetch (a deploy mid-session) is asked for again next time.
            shelfLoad = null;
            throw error;
        },
    );
    return shelfLoad;
}

/** How the stand-in reaches the real shelf: the lazy chunk above (a spec hands in its own). */
export const PLAYER_STORY_SHELF_LOADER = new InjectionToken<PlayerStoryShelfLoader>('PLAYER_STORY_SHELF_LOADER', {
    providedIn: 'root',
    factory: () => async injector => {
        const service = await loadShelfService();
        return runInInjectionContext(injector, () => inject(service));
    },
});

@Injectable({ providedIn: 'root' })
export class LazyPlayerStoryShelf implements PlayerStoryShelf {
    private readonly injector = inject(EnvironmentInjector);
    private readonly loader = inject(PLAYER_STORY_SHELF_LOADER);
    private shelf: PlayerStoryShelf | null = null;
    private loading: Promise<PlayerStoryShelf> | null = null;

    /**
     * Whether this device can keep stories: the real shelf's answer once it
     * is loaded, and before that the rule its store opens by
     * (`PLAYER_STORIES_DATABASE`: no IndexedDB, no store).
     */
    available(): boolean {
        return this.shelf ? this.shelf.available() : typeof indexedDB !== 'undefined';
    }

    async list(): Promise<PlayerStoryShelfListing> {
        return (await this.load()).list();
    }

    async play(id: string): Promise<PlayerStoryPlayOutcome> {
        return (await this.load()).play(id);
    }

    async show(id: string): Promise<PlayerStoryPlayOutcome> {
        return (await this.load()).show(id);
    }

    async edit(id: string | null): Promise<void> {
        return (await this.load()).edit(id);
    }

    async templates(): Promise<readonly PlayerStoryTemplateEntry[]> {
        return (await this.load()).templates();
    }

    async fromTemplate(id: string): Promise<PlayerStoryTemplateOutcome> {
        return (await this.load()).fromTemplate(id);
    }

    async importStory(): Promise<PlayerStoryImportOutcome> {
        return (await this.load()).importStory();
    }

    private load(): Promise<PlayerStoryShelf> {
        this.loading ??= this.loader(this.injector).then(
            shelf => (this.shelf = shelf),
            (error: unknown) => {
                this.loading = null;
                throw error;
            },
        );
        return this.loading;
    }
}

/** `PLAYER_STORY_SHELF` is this feature's store and editor, fetched on first use. Provided once, in `app.config.ts`. */
export function providePlayerStoryShelf(): Provider {
    return { provide: PLAYER_STORY_SHELF, useExisting: LazyPlayerStoryShelf };
}
