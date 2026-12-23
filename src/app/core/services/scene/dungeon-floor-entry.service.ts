import { computed, inject, Injectable } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { dungeonCardRegion } from '../../../shared/config/loading-titles';
import { SceneLoadingService, type LoadingCurtain } from './scene-loading.service';

/** What a run's entry card offers when its build fails (`DungeonFloorEntryService.begin`). */
export interface DungeonLoadRecoveryActions {
    /** Try again; absent when the run cannot be rebuilt from here (a party follower). */
    retry?: () => void;
    /** Return to town. */
    exit: () => void;
}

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
     *
     * `recovery` is the way out of a run's ENTRY build that fails or hangs
     * (#6007, `dungeon-load-recovery.ts`): the card stalls at the time limit
     * rather than lifting onto a black floor, and offers `retry` as Try
     * again (none: the Retry the handoff's curtain held is taken back) and
     * `exit` as Return to town. A floor taken by the stairs passes none.
     */
    begin(dungeonName: string, floor: number, dungeonId?: string, recovery?: DungeonLoadRecoveryActions): void {
        this.loading.begin(Scenes.Dungeon, {
            title: {
                place: { text: dungeonName },
                detail: { key: 'story.dungeon.floorCard.floor', params: { floor } },
                regionId: dungeonCardRegion(dungeonName, dungeonId),
            },
            holdMs: BALANCE.floorCardHoldMs,
            ...(recovery
                ? {
                      retry: recovery.retry ?? null,
                      exit: recovery.exit,
                      exitLabel: { key: 'story.loading.exit_town' },
                      onExpire: 'stall' as const,
                  }
                : {}),
        });
    }

    /** Called only once tiles, items and actors are ready. Resolves false when a later floor or a shutdown took the curtain. */
    reveal(showFloor: () => void): Promise<boolean> {
        return this.loading.arrive(Scenes.Dungeon, showFloor);
    }

    /** The dungeon's build failed: stall its card and offer what it holds now. */
    fail(): void {
        this.loading.fail(Scenes.Dungeon);
    }

    /**
     * A floor's files would not load, and the build is waiting where it
     * stands (`DungeonScene.floorTileset`): stall the card with Try again,
     * and resolve when the player presses it. The build then goes on under
     * the same card on a fresh clock, with nothing about the run touched.
     *
     * `exit`, when given, is the card's Return to town; without one the card
     * keeps the way out it has.
     */
    untilRetried(exit?: () => void): Promise<void> {
        return new Promise(resolve => {
            this.loading.askRetry(Scenes.Dungeon, {
                retry: resolve,
                ...(exit ? { exit, exitLabel: { key: 'story.loading.exit_town' } } : {}),
            });
        });
    }

    /** The files `untilRetried` waited on are in: its Try again has nothing left to do. */
    endRetry(): void {
        this.loading.withdrawRetry(Scenes.Dungeon);
    }

    /** Take the dungeon's curtain away (shutdown); another scene's is left alone. */
    clear(): void {
        if (this.card()) this.loading.clear();
    }
}
