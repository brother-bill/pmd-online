import { computed, inject, Injectable } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { dungeonCardRegion } from '../../../shared/config/loading-titles';
import { SceneLoadingService, type LoadingCurtain } from './scene-loading.service';

/**
 * The dungeon's side of the loading curtain (doc 66 §4): a floor's title card
 * ("Tiny Woods / B3F") over black while its tiles, items and actors stage.
 *
 * The curtain itself is `SceneLoadingService`'s, the same one every scene
 * handoff puts down, so walking into a dungeon and taking its stairs look
 * alike. The dungeon builds every floor inside one scene, though, so it
 * names the card and lifts it per floor rather than once at `create`.
 */
@Injectable({ providedIn: 'root' })
export class DungeonFloorEntryService {
    private readonly loading = inject(SceneLoadingService);

    /**
     * The dungeon's curtain while it is down: a floor's card, or the plain one
     * a dojo bout or the tutorial walked in under. Null over any other scene.
     */
    readonly card = computed<LoadingCurtain | null>(() => {
        const curtain = this.loading.curtain();
        return curtain?.target === Scenes.Dungeon ? curtain : null;
    });

    /**
     * Title the curtain for a floor; loading counts toward its reading hold.
     * `dungeonId` finds the region icon, since the name is the player's language.
     */
    begin(dungeonName: string, floor: number, dungeonId?: string): void {
        this.loading.begin(Scenes.Dungeon, {
            title: {
                place: { text: dungeonName },
                detail: { key: 'story.dungeon.floorCard.floor', params: { floor } },
                regionId: dungeonCardRegion(dungeonName, dungeonId),
            },
            holdMs: BALANCE.floorCardHoldMs,
        });
    }

    /** Called only once tiles, items and actors are ready. Resolves false when a later floor or a shutdown took the curtain. */
    reveal(showFloor: () => void): Promise<boolean> {
        return this.loading.arrive(Scenes.Dungeon, showFloor);
    }

    /** Take the dungeon's curtain away (shutdown); another scene's is left alone. */
    clear(): void {
        if (this.card()) this.loading.clear();
    }
}
