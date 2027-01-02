import { DestroyRef, Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY, UI_SHORT_WINDOW_QUERY } from '../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { DungeonTurnStore } from '../../lib/turn-system';
import { FloorWaitService } from '../floor-wait/floor-wait.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { fitsCorner } from '../../../../shared/lib/floating-panel/panel-corner';
import type { PanelFrame } from '../../../../shared/lib/floating-panel/panel-geometry';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { hudBoxSnug, hudLowOnSpace, hudRoomSmall, type HudBarShape, type HudBox } from '../../ui/hud/hud-fit';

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
 * - `picture`: a dungeon floor on a phone (owner 2026-12-27): two lines on the
 *   picture, and open, a panel over it (`PictureLogService`).
 * - `left`: a touch screen on its side with its buttons up, whose stick
 *   stands bottom left. The top-left, held above L and the stick, on a floor
 *   (owner 2026-12-09, right of the party column and left of HP / Belly) and
 *   off one (owner 2026-12-23, so it is one place everywhere). Never
 *   top-right: there it sat over the minimap on a floor, and pushed the town
 *   clock out of its corner off one.
 */
export type ChatLogPlacement = 'corner' | 'under-canvas' | 'picture' | 'left';

/** The one log as a piece of the dungeon HUD: the chat widget draws it, and answers for it when it is asked (doc 116 §8). */
export interface LogPiece {
    /** The screen and its `em`, as its layouts are reckoned (`panel-geometry.ts`), at rest. */
    frame(): PanelFrame;
    /** Where the player's own place for it is at rest, client px, whatever is in the way. Null in its corner or its dock, where it is drawn by itself. */
    wants(): NoticeRect | null;
    /** It rests as its two newest lines. */
    folded(): boolean;
    /** Its chat is open, until it closes. */
    composing(): boolean;
    /** How tall it opens, client px, while it is folded; null while it is open. */
    opensTo(): number | null;
    /** It rests on the bar, in its dock: how it is sized there. Null anywhere else. */
    onBar(): LogOnBar | null;
}

export interface LogOnBar {
    /** The narrowest it is there, client px: less is the corner beside the bar, or has no footer. */
    readonly least: number;
    /** Its usual size there, client px, while it has the player's; null while it is at it. */
    readonly usual: { readonly width: number; readonly height: number } | null;
}

/** Where the HUD's rules stand a log that `wants` a place, client px. */
export interface LogStand {
    readonly wants: NoticeRect;
    readonly rect: NoticeRect;
}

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
    private readonly pictureLog = inject(PictureLogService);

    /**
     * A touch phone on its side: the one layout whose on-screen buttons stand
     * over the game with no height to spare, so the dungeon's bar is put away
     * there (doc 69 §7, owner 2026-12-23). Never a tablet, a phone held
     * upright, or a small desktop window.
     */
    readonly sideways = computed(() => this.phone() && !this.portrait() && this.touch.isTouchDevice());

    private readonly hudBox = signal<HudBox | null>(null, { equal: (a, b) => a?.width === b?.width && a?.height === b?.height });

    /** The dungeon HUD's design box, null until the HUD has measured it. */
    readonly box = this.hudBox.asReadonly();

    /** The dungeon HUD's design box, measured by the HUD itself, and how wide it is drawn, CSS px. */
    setHudBox(box: HudBox | null, widthPx = 0): void {
        this.hudBox.set(box);
        this.roomPx.set(widthPx);
    }

    private readonly roomPx = signal(0);
    /** The picture has little room across (`hudRoomSmall`), whatever the device. Until measured, a phone held upright. */
    readonly smallRoom = linkedSignal<number, boolean>({
        source: this.roomPx,
        computation: (px, before) => (px > 0 ? hudRoomSmall(px, before?.value ?? false) : this.phone() && this.portrait()),
    }).asReadonly();

    /** That box's height, 0 until measured. */
    readonly boxHeight = computed(() => this.hudBox()?.height ?? 0);

    /** On a floor of a computer whose text size leaves the HUD short of room (`hudBoxSnug`): its panels start folded. */
    readonly snug = computed(() => this.store.dungeonActive() && !this.phone() && hudBoxSnug(this.hudBox()));

    /** The requests start folded, and keep that fold for this layout alone. */
    readonly requestsSnug = computed(() => this.snug() || this.sideways());

    /** The quick items' panel is open over the bar: the resting log is out of its way. */
    readonly itemsPanelOpen = signal(false);

    private readonly itemWheelUp = signal(false);
    /** The quick item wheel is up. */
    readonly itemWheelOpen = this.itemWheelUp.asReadonly();

    /** The quick item wheel came up or went away. */
    setItemWheelUp(up: boolean): void {
        this.itemWheelUp.set(up);
    }

    /** The log is out of the item wheel's way: its eight cards need the width where the text is largest. */
    readonly logAway = computed(() => this.snug() && this.itemWheelUp());

    private readonly floorWait = inject(FloorWaitService);
    /** The resting log is out of the waiting screen's way (`FloorWaitFold`). The chat still opens. */
    readonly logUnderWait = computed(() => this.floorWait.fold() > 1);

    private readonly shortWindow = trackMediaQuery(this.media, this.destroyRef, UI_SHORT_WINDOW_QUERY);

    /** The bottom bar's shape (`HudBarShape`), by the room there is; null on a touch phone on its side, which has its own. */
    readonly barShape = computed((): HudBarShape | null => {
        if (this.sideways()) return null;
        if (this.smallRoom()) return 'row';
        return hudLowOnSpace({
            phone: this.phone(),
            shortWindow: this.shortWindow(),
            pad: this.deck.corners(),
            box: this.hudBox(),
        }) ? 'cards' : 'roomy';
    });

    private readonly settings = inject(UiSettingsService);

    /**
     * The screen takes the player's own layout of the HUD (doc 116 §5,
     * `HudArranger`). A phone, the slim bar and a tablet with its touch buttons
     * up keep the usual one. Text over the normal size has an arrangement of
     * its own (`HudArrangementId`).
     */
    readonly hudArrangeable = computed(() => {
        const shape = this.barShape();
        return !this.phone() && !this.deck.shown() && shape !== null && shape !== 'row';
    });

    private readonly besideBar = signal<{ readonly px: number; readonly emPx: number } | null>(null, {
        equal: (a, b) => a?.px === b?.px && a?.emPx === b?.emPx,
    });

    /** What the bar leaves on its left, CSS px, and the log's `em` there: the dungeon HUD measures them. Null off a floor. */
    setLogRoom(room: { readonly px: number; readonly emPx: number } | null): void {
        this.besideBar.set(room);
    }

    /** That room, CSS px; null where there is no bar. */
    readonly logRoomPx = computed(() => this.besideBar()?.px ?? null);

    /**
     * The player's own log stands in the bottom-left corner of a floor, beside
     * the bar (owner 2026-12-31). Low on space it has to be narrow enough for
     * the room there; while it is not, it is over the bar like any other, and
     * what they chose is kept for when the room is back.
     */
    readonly logBesideBar = computed(() => {
        const layout = this.settings.chatLayout();
        const room = this.besideBar();
        if (!layout?.corner || !this.store.dungeonActive() || !this.chatLogMovable()) return false;
        return this.barShape() === 'roomy' || (room !== null && fitsCorner(layout.widthEm, room.emPx, room.px));
    });

    /** The HUD's arrange mode is up (`HudArrangeService`): the log is shown open, as the other pieces are, and is out of reach. */
    readonly hudArranging = computed(() => this.arrangeAsked() && this.canArrange());
    private readonly arrangeAsked = signal(false);

    /** `HudArrangeService.open` and `close`. A floor going down or a scripted scene takes the mode off the screen. */
    askHudArranging(asked: boolean): void {
        this.arrangeAsked.set(asked && this.canArrange());
    }

    private canArrange(): boolean {
        return this.store.dungeonActive() && !this.store.cutsceneActive();
    }

    /** The HUD stands by the player's own layout: its pieces are clear of a log in the corner, and the log of them. */
    readonly hudArranged = signal(false);
    /** The log's side of that, while it is on a floor and may be moved. Set by the chat widget. */
    readonly logPiece = signal<LogPiece | null>(null);
    /** The HUD's answer for a log with a place of its own. Set by the dungeon HUD; null where the log finds its own room. */
    readonly logStand = signal<LogStand | null>(null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });

    /** The tiles round the leader that layout keeps every piece off, client px: an open chat in its dock keeps off them where it can. Null with the usual one. */
    readonly hudMiddle = signal<NoticeRect | null>(null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });

    /** How far up from the picture's foot that log reaches, CSS px, 0 for none: the party panel stops over it. */
    readonly cornerLogPx = signal(0);

    /** On a floor low on space, the log rests as one line over the bar. A touch screen held upright has the band under the picture for it. */
    readonly logOverBar = computed(
        () =>
            this.store.dungeonActive() &&
            this.barShape() !== null &&
            this.barShape() !== 'roomy' &&
            !this.touch.isPortraitTouch() &&
            !this.logBesideBar(),
    );

    /** The log starts folded, and keeps a fold of its own: a snug HUD, or the log over the bar. In its corner it is as tall as the player made it. */
    readonly logSnug = computed(() => !this.logBesideBar() && (this.snug() || this.logOverBar()));

    /** No Face button on the HUD of a touch phone, either way up: Y holds it and the START menu turns it on. */
    readonly faceInMenu = computed(() => this.sideways() || (this.phone() && this.touch.isPortraitTouch()));

    /**
     * Where the chat log rests (`ChatLogPlacement`). The ONE answer: the chat
     * widget docks by it, the HUD dock's stylesheet places the matching lane
     * by the same signal (`TouchDeckService.corners`), and the dungeon HUD stops reserving room
     * for a bottom-left log where it is not.
     */
    readonly chatLogPlacement = computed((): ChatLogPlacement => {
        if (this.pictureLog.placed()) return 'picture';
        if (this.touch.isPortraitTouch()) return 'under-canvas';
        return this.deck.corners() ? 'left' : 'corner';
    });

    /**
     * What is drawn of the log on the picture (`picture`), its two lines or
     * its panel, or null. The dungeon HUD measures it: the camera keeps the
     * leader clear of it.
     */
    readonly logOnPicture = signal<HTMLElement | null>(null);

    /** How many lines the log rests as on the picture: one on a phone on its side (owner 2026-12-27). */
    readonly logRestLines = computed(() => (this.sideways() ? 1 : 2));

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
