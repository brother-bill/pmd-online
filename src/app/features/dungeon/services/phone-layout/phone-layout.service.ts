import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY } from '../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { DungeonTurnStore } from '../../lib/turn-system';

/**
 * Is this screen a phone (`UI_PHONE_LAYOUT_QUERY`), and what folds away on
 * one while a dungeon scene is scripted?
 *
 * One service, read by everything the boss scene's picture is made of: the
 * story box picks its compact layout from `phone`, the dungeon HUD folds its
 * corners on `hudFolded`, and the scene's camera (`BossSceneCamera`) frames
 * around exactly what those two leave on screen. Reading one signal is what
 * keeps the three from disagreeing for a frame — the camera never waits on
 * the HUD's fade to measure a corner that is going away.
 *
 * Through `MediaMatcher`, so a spec says "this is a phone" with
 * `FakeMediaMatcher` instead of stubbing `window.matchMedia`.
 */
/** The viewport is taller than it is wide. */
export const PORTRAIT_QUERY = '(orientation: portrait)';

@Injectable({ providedIn: 'root' })
export class PhoneLayoutService {
    private readonly store = inject(DungeonTurnStore);

    private readonly media = inject(MediaMatcher);
    private readonly destroyRef = inject(DestroyRef);

    /** The screen is a phone, either way up (or a window that small). */
    readonly phone = trackMediaQuery(this.media, this.destroyRef, UI_PHONE_LAYOUT_QUERY);

    /**
     * Held upright. With `phone`, it picks the dungeon bar's variant (doc 69
     * §7): a landscape phone keeps two move cards and a "More" card, a
     * portrait one the leader block only.
     */
    readonly portrait = trackMediaQuery(this.media, this.destroyRef, PORTRAIT_QUERY);

    /** A screen as short as a phone held sideways (`UI_SHORT_SCREEN_QUERY`). */
    readonly short = trackMediaQuery(this.media, this.destroyRef, UI_SHORT_SCREEN_QUERY);

    /**
     * The dungeon HUD's corners (status panel, minimap, party rail) are
     * folded away: a phone, on a floor, during a scripted scene. On a phone
     * they cover half the canvas's height at their legibility floor, and
     * nothing in them is any use while the scene holds the input.
     */
    readonly hudFolded = computed(
        () => this.phone() && this.store.dungeonActive() && this.store.cutsceneActive(),
    );
}
