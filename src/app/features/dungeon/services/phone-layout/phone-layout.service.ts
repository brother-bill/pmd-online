import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY, UI_SHORT_WINDOW_QUERY } from '../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import type { DevToolToggle } from '../../../../core/services/dev-state/dev-tool-toggles';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { DungeonTurnStore } from '../../lib/turn-system';
import { hudBarPlan, hudBoxSnug, hudBoxTight, hudLowOnSpace, hudTopNarrow, type HudBarOption, type HudBarPlan, type HudBox } from '../../ui/hud/hud-fit';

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
 * - `corner`: a desktop, and a touch screen on its side while its touch
 *   buttons are hidden (owner 2026-12-23): the HUD dock's bottom-left lane
 *   (doc 69 §3 [F]).
 * - `under-canvas`: a touch screen held upright, in the band under the
 *   canvas strip and the deck's shoulder row, clear of the whole HUD.
 * - `left`: a touch screen on its side with its buttons up, whose stick
 *   stands bottom left. The top-left, held above L and the stick, on a floor
 *   (owner 2026-12-09, right of the party column and left of HP / Belly) and
 *   off one (owner 2026-12-23, so it is one place everywhere). Never
 *   top-right: there it sat over the minimap on a floor, and pushed the town
 *   clock out of its corner off one.
 */
export type ChatLogPlacement = 'corner' | 'under-canvas' | 'left';

/** The developer switches of the bar layouts on trial, first wins. */
const BAR_SWITCHES = [
    ['hudBarA', 'a'],
    ['hudBarB', 'b'],
    ['hudBarC', 'c'],
    ['hudBarD1', 'd1'],
    ['hudBarD2', 'd2'],
] as const satisfies readonly (readonly [DevToolToggle, HudBarOption])[];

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
    private readonly deck = inject(TouchDeckService);

    /**
     * A touch phone on its side: the one layout whose on-screen buttons stand
     * over the game with no height to spare, so the dungeon's bar is put away
     * there (doc 69 §7, owner 2026-12-23). Never a tablet, a phone held
     * upright, or a small desktop window.
     */
    readonly sideways = computed(() => this.phone() && !this.portrait() && this.touch.isTouchDevice());

    private readonly hudBox = signal<HudBox | null>(null, { equal: (a, b) => a?.width === b?.width && a?.height === b?.height });

    /** The dungeon HUD's design box, measured by the HUD itself. */
    setHudBox(box: HudBox | null): void {
        this.hudBox.set(box);
    }

    /** That box's width, 0 until measured. */
    readonly boxWidth = computed(() => this.hudBox()?.width ?? 0);
    /** And its height. */
    readonly boxHeight = computed(() => this.hudBox()?.height ?? 0);

    /** On a floor of a computer whose text size leaves the HUD short of room (`hudBoxSnug`): its panels start folded. */
    readonly snug = computed(() => this.store.dungeonActive() && !this.phone() && hudBoxSnug(this.hudBox()));

    private readonly logUp = signal(false);
    /** The log is open: unfolded, or written in. */
    readonly logOpen = this.logUp.asReadonly();

    /** The log was opened or put away (the chat widget says so). */
    setLogOpen(open: boolean): void {
        this.logUp.set(open);
    }

    private readonly itemWheelUp = signal(false);

    /** The quick item wheel came up or went away. */
    setItemWheelUp(up: boolean): void {
        this.itemWheelUp.set(up);
    }

    /** The log is out of the item wheel's way: its eight cards need the width where the text is largest. */
    readonly logAway = computed(() => this.snug() && this.itemWheelUp());

    /** A computer's HUD box smaller than any the normal text size has (`hudBoxTight`). */
    readonly tight = computed(() => !this.phone() && hudBoxTight(this.hudBox()));

    private readonly devTools = inject(DEV_TOOLS);
    private readonly shortWindow = trackMediaQuery(this.media, this.destroyRef, UI_SHORT_WINDOW_QUERY);

    /** The bar layout on trial (Dev tools, off by default; the first switch that is on). */
    readonly barOption = computed((): HudBarOption | null => BAR_SWITCHES.find(([id]) => this.devTools.isOn(id))?.[1] ?? null);

    /** The HUD is low on space (`hudLowOnSpace`). */
    readonly lowOnSpace = computed(() => hudLowOnSpace({
        phone: this.phone(),
        shortWindow: this.shortWindow(),
        box: this.hudBox(),
        pad: this.deck.corners() && (this.barOption()?.startsWith('d') ?? false),
    }));

    /** How the layout on trial draws the bar here; null with none on, and on a touch phone on its side, which keeps its own. */
    readonly barPlan = computed((): HudBarPlan | null => {
        const option = this.barOption();
        if (option === null || this.sideways()) return null;
        return hudBarPlan(option, {
            low: this.lowOnSpace(),
            width: this.boxWidth(),
            upright: this.phone() && this.portrait(),
            uprightTouch: this.phone() && this.touch.isPortraitTouch(),
        });
    });

    /** On a floor, the log rests as one line over the bar (`HudBarPlan.logOver`). */
    readonly logOverBar = computed(() => this.store.dungeonActive() && !this.phone() && (this.barPlan()?.logOver ?? false));

    /** The log starts folded, and keeps a fold of its own: a snug HUD, or the log over the bar. */
    readonly logSnug = computed(() => this.snug() || this.logOverBar());

    /** No Face button on the HUD: Y holds it and the START menu turns it on. A touch phone on its side, or with no bar. */
    readonly faceInMenu = computed(() => this.sideways() || (this.phone() && this.touch.isPortraitTouch() && this.barPlan() !== null));

    /** The same, too narrow for HP and Belly side by side (`hudTopNarrow`). */
    readonly topNarrow = computed(() => !this.phone() && hudTopNarrow(this.hudBox()));

    /**
     * Where the chat log rests (`ChatLogPlacement`). The ONE answer: the chat
     * widget docks by it, the HUD dock's stylesheet places the matching lane
     * by the same signal (`TouchDeckService.corners`), and the dungeon HUD stops reserving room
     * for a bottom-left log where it is not.
     */
    readonly chatLogPlacement = computed((): ChatLogPlacement => {
        if (this.touch.isPortraitTouch()) return 'under-canvas';
        return this.deck.corners() ? 'left' : 'corner';
    });

    /**
     * Whether the player may move or resize the log themselves (the drag and
     * resize). Only in the bottom-left corner, so on a tablet while its
     * touch buttons are hidden, and never in a phone layout: on a phone the placement above is the whole answer, so the log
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
