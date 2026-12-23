import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY } from '../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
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

/**
 * Where the one chat log (the dungeon's log on a floor) rests
 * (`PhoneLayoutService.chatLogPlacement`):
 *
 * - `corner`: a desktop, the HUD dock's bottom-left lane (doc 69 §3 [F]).
 * - `under-canvas`: a touch screen held upright, in the band under the
 *   canvas strip and the deck's shoulder row, clear of the whole HUD.
 * - `left`: a touch screen on its side, on a floor. The top-left, right of
 *   the party column and left of HP / Belly, held above L and the stick
 *   (owner 2026-12-09). Never top-right: there it sat over the minimap and
 *   pushed it down, which read as a broken screen.
 * - `top-right`: a touch screen on its side, off a floor, where there is no
 *   minimap and the chat rests as its icon (or its bar) by the dock's
 *   corner.
 */
export type ChatLogPlacement = 'corner' | 'under-canvas' | 'left' | 'top-right';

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

    /** The touch layouts, on the same queries the dock's and the deck's stylesheets use. */
    private readonly touch = inject(TouchDeviceService);

    /**
     * A touch phone on its side: the one layout whose on-screen buttons stand
     * over the game with no height to spare, so the dungeon's bar is put away
     * there (doc 69 §7, owner 2026-12-23). Never a tablet, a phone held
     * upright, or a small desktop window.
     */
    readonly sideways = computed(() => this.phone() && !this.portrait() && this.touch.isTouchDevice());

    /**
     * Where the chat log rests (`ChatLogPlacement`). The ONE answer: the chat
     * widget docks by it, the HUD dock's stylesheet places the matching lane
     * under the same media queries, and the dungeon HUD stops reserving room
     * for a bottom-left log where it is not.
     */
    readonly chatLogPlacement = computed((): ChatLogPlacement => {
        if (!this.touch.isTouchDevice()) return 'corner';
        if (this.touch.isPortraitTouch()) return 'under-canvas';
        return this.store.dungeonActive() ? 'left' : 'top-right';
    });

    /**
     * Whether the player may move or resize the log themselves (the desktop
     * drag and resize). Only in the desktop's corner, never in a phone
     * layout: on a phone the placement above is the whole answer, so the log
     * can never be dragged over the minimap or the deck's controls.
     */
    readonly chatLogMovable = computed(() => this.chatLogPlacement() === 'corner' && !this.phone());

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
