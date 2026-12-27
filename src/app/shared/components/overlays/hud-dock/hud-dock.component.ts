import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    afterRenderEffect,
    computed,
    inject,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';

import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import {
    HUD_DOCK_BLOCK_SIZE_VAR,
    HUD_DOCK_INLINE_SIZE_VAR,
    HUD_DOCK_START_BLOCK_SIZE_VAR,
    HUD_DOCK_START_INLINE_SIZE_VAR,
    HUD_DOCK_TOP_START_VAR,
    HudDockService,
    NO_DOCK_CLEARANCE,
    type HudDockClearance,
} from './hud-dock.service';

/** The part of a DOMRect the reach arithmetic reads. */
type Box = Pick<DOMRectReadOnly, 'top' | 'bottom'>;

/**
 * How far the start corner's lane reaches in from the canvas box's left
 * edge, in CSS px (its right edge's distance from the box's left edge);
 * 0 when it sits outside the box.
 */
export function hudDockInlineReach(lane: Pick<DOMRectReadOnly, 'left' | 'right'>, box: Pick<DOMRectReadOnly, 'left' | 'right'>): number {
    const overlap = Math.min(lane.right, box.right) - Math.max(lane.left, box.left);
    if (overlap <= 0) return 0;
    return Math.ceil(lane.right - box.left);
}

/**
 * How far a start-lane item reaches in from the canvas box's left edge at its
 * FLOOR: its own left edge plus its `min-width`, in CSS px; 0 for an item
 * with no floor, or one outside the box.
 *
 * The lane keeps a reading measure of its own (13em), and the dungeon's bar
 * keeps clear of the reach published for it. An item may outgrow the lane
 * up to the bar (the docked log does), which costs nothing, but it cannot
 * shrink under its floor. The docked chat's floor (`.chat-panel`'s, a whole
 * footer with a 120px field) is wider than 13em below a magnification of
 * about 3.9, every 16:9 window up to 1440p: 380 against 312 CSS px at
 * 1280x720. A bar holding only the lane clear then came in under the log,
 * since the log could not give back what it lacked (nightly 2026-12-16, once
 * a level-5 starter knew three moves and the bar grew a card).
 */
export function hudDockFloorReach(
    item: Pick<DOMRectReadOnly, 'left'>,
    minWidthPx: number,
    box: Pick<DOMRectReadOnly, 'left' | 'right'>,
): number {
    if (!(minWidthPx > 0)) return 0;
    return hudDockInlineReach({ left: item.left, right: item.left + minWidthPx }, box);
}

/**
 * How far the end corner's row reaches in from the canvas box's RIGHT edge,
 * in CSS px (the box's right edge's distance from the row's leftmost item);
 * 0 when the row sits outside the box.
 */
export function hudDockEndInlineReach(row: Pick<DOMRectReadOnly, 'left' | 'right'>, box: Pick<DOMRectReadOnly, 'left' | 'right'>): number {
    const overlap = Math.min(row.right, box.right) - Math.max(row.left, box.left);
    if (overlap <= 0) return 0;
    return Math.ceil(box.right - row.left);
}

/**
 * How far the dock reaches into the game view, in CSS px: its distance from
 * the edge it is anchored to plus its own height. The anchored edge is the
 * nearer one (bottom on a desktop, top on a touch landscape screen). A dock
 * entirely outside the box (a portrait phone, where it sits under the canvas
 * strip) reaches nothing, so a panel over the canvas reserves nothing for it.
 */
export function hudDockReach(dock: Box, box: Box): number {
    const overlap = Math.min(dock.bottom, box.bottom) - Math.max(dock.top, box.top);
    if (overlap <= 0) return 0;
    return Math.ceil(Math.min(box.bottom - dock.top, dock.bottom - box.top));
}

/**
 * How far the dock's parts reach in from the canvas box's bottom and top
 * edges, in CSS px (`HudDockService.clearance`). Each part counts toward the
 * edge it is nearer, as `hudDockReach` measures it; a part with no height or
 * outside the box counts toward neither.
 */
export function hudDockClearance(parts: readonly Box[], box: Box): HudDockClearance {
    let bottom = 0;
    let top = 0;
    for (const part of parts) {
        if (part.bottom <= part.top) continue;
        const overlap = Math.min(part.bottom, box.bottom) - Math.max(part.top, box.top);
        if (overlap <= 0) continue;
        if (box.bottom - part.bottom <= part.top - box.top) bottom = Math.max(bottom, Math.ceil(box.bottom - part.top));
        else top = Math.max(top, Math.ceil(part.bottom - box.top));
    }
    return bottom === 0 && top === 0 ? NO_DOCK_CLEARANCE : { bottom, top };
}

/**
 * The ONE bottom-right HUD dock (#3112), mounted once inside
 * `#game-container` (phaser-game.component.html), after the HUD overlay and
 * the 3D walk host so it stacks above both, and below every CDK pane.
 *
 * It is absolutely positioned at the CANVAS box's bottom-right, so it stays
 * inside the game view whatever the window shape: the chat pill it replaces
 * was `position: fixed` against the viewport and straddled a pillarbox bar.
 * Items come from `HudDockService` (`<ng-template appHudDockItem>`); the
 * lowest `dockOrder` is the corner, the rest sit in a row to its left and
 * wrap upward, so nothing in it can overlap anything else in it.
 *
 * ── Sizing ─────────────────────────────────────────────────────────────
 *
 * Screen space, by the chat widget's recipe (ui-scale.config.ts header): ONE
 * length is magnified, the host font size, off `--ui-magnification`; an item
 * authors everything else in `em` off it. No `zoom` (it would multiply the
 * `env(safe-area-inset-*)` gutters below) and no second scale.
 *
 * `font-family` is stated here, not inherited: `<html>` never gets ngx-ui's
 * `look-retro` class and `<body>` sets no font, so a `libGameBtn` outside a
 * panel otherwise drew in the browser's default face.
 *
 * ── Touch ──────────────────────────────────────────────────────────────
 *
 * Upright the dock hangs under the canvas strip and the deck's shoulder row.
 * On its side it follows the touch buttons (`TouchDeckService.corners`,
 * owner 2026-12-23): while they are up the row hangs from the top right (the
 * virtual diamond and R own the bottom-right) and the start lane, the
 * chat's, from the top left, above L and the stick. With the buttons hidden
 * both are where a computer has them. Anchored to the top, the row wraps
 * DOWNWARD. The hub clock is in the top right corner too; it stands left of
 * the row by the published inline reach (`HUD_DOCK_INLINE_SIZE_VAR`,
 * hub-clock.component.ts).
 *
 * No focus or hover styles here (pmd/no-component-interaction-styles): every
 * control in the dock is a `libGameBtn` and takes the app's one ring.
 *
 * ── Out of the row ─────────────────────────────────────────────────────
 *
 * A `float` item (`HudDockSide`) is drawn in its own lane, positioned off
 * the host but out of its flow, and `publish()` never measures it: the
 * quick mute's speaker sat in the row and moved the HUD each time the game
 * was muted (owner 2026-12-09).
 *
 * ── Fills ──────────────────────────────────────────────────────────────
 *
 * Everything docked sits over the game itself, so the host carries
 * `.pmd-hud-btn`'s solid resting fills (styles.scss, the rule the two
 * share): `--lib-game-btn-*` tokens a docked button inherits, so Friends,
 * the chat's buttons and any new item read at 4.5:1 or better over light
 * grass without a class of their own (owner 2026-12-06). The lib's default,
 * a 10% white wash under white text, is what lost that contrast. They are
 * global CSS rather than this component's styles because the tokens are
 * plain custom properties on the host element, and the rule's one copy is
 * where ui-colours.config.spec.ts measures it. An item with a solid fill of
 * its own (the "3D view" button) sets its tokens on itself, nearer than these.
 */
@Component({
    selector: 'app-hud-dock',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    host: {
        '[class.deck-corners]': 'corners()',
        '[attr.role]': "hasItems() ? 'group' : null",
        '[attr.aria-label]': "hasItems() ? t('story.common.hudDock.label') : null",
    },
    template: `
        <!-- The end row is a HUD obstacle (hud-obstacle.ts, #6128): the chat
             keeps off it. The start lane is the chat's own corner and is not
             marked. A chat resting in the end row is skipped by the reader's
             exclude, which drops a marked element holding the panel. -->
        @for (item of dock.endItems(); track item.id) {
        <div class="hud-dock-item" data-screen-notice-avoid data-hud-obstacle><ng-container [ngTemplateOutlet]="item.template" /></div>
        }
        <!-- The bottom-left corner (doc 69 §3 [F]): out of the row above,
             so the right corner's reach is its own. -->
        @if (dock.startItems().length > 0) {
        <div class="hud-dock-start" #startLane>
            @for (item of dock.startItems(); track item.id) {
            <div class="hud-dock-item" data-screen-notice-avoid><ng-container [ngTemplateOutlet]="item.template" /></div>
            }
        </div>
        }
        <!-- Out of every row and never measured (HudDockSide 'float'): it
             takes no room, so nothing that reads the dock's reach moves
             when it comes or goes. -->
        @if (dock.floatItems().length > 0) {
        <div class="hud-dock-float">
            @for (item of dock.floatItems(); track item.id) {
            <div class="hud-dock-item" data-screen-notice-avoid><ng-container [ngTemplateOutlet]="item.template" /></div>
            }
        </div>
        }
        <!-- The floor's log on the picture of a phone held upright: out of
             every row and never measured either. -->
        @for (item of dock.pictureItems(); track item.id) {
        <div class="hud-dock-picture"><ng-container [ngTemplateOutlet]="item.template" /></div>
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                /* Real px: a margin from the canvas edge, not a length that
                   should grow with the text. */
                right: calc(12px + env(safe-area-inset-right, 0px));
                bottom: calc(12px + env(safe-area-inset-bottom, 0px));
                left: calc(12px + env(safe-area-inset-left, 0px));
                z-index: var(--pmd-z-dock);
                display: flex;
                /* The first item (lowest dockOrder) is the corner; the rest
                   run leftward from it, and a row that runs out of width
                   starts a new one ABOVE. */
                flex-direction: row-reverse;
                flex-wrap: wrap-reverse;
                justify-content: flex-start;
                /* 'end', not 'flex-end': under wrap-reverse 'flex-end' is the
                   TOP of a row. 'end' is the box's own block end, so items
                   of different heights share a bottom line. */
                align-items: end;
                gap: 0.5em;
                /* The dock spans the canvas width so a resting transcript has
                   a measure to take a share of; the empty part of it must not
                   eat a click meant for the game. */
                pointer-events: none;
                font-family: var(--ui-font-family);
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));
                /* Unitless and explicit (never 'normal', which re-rounds at
                   every used size): the chat's chrome box, since its items
                   carry glyphs the game font lacks. */
                line-height: 1.25;
                color: #fff;
            }

            /* No box of its own, so it cannot be hit; it only hands its
               pointer-events down. An item that must let clicks through
               (the resting transcript) says so itself. */
            .hud-dock-item {
                display: contents;
                pointer-events: auto;
            }

            /* The start corner: the bottom-left, at a reading measure of
               its own. 13em is 468 design px (one design px is 1/36em at
               every magnification, the chat's recipe): what the dungeon's
               bottom bar leaves of a 1920 box (doc 69 §7's budget). Out of
               the flow, so the end corner's reach stays the end corner's. */
            .hud-dock-start {
                position: absolute;
                left: 0;
                bottom: 0;
                width: 13em;
                max-width: 34%;
                display: flex;
                flex-direction: row;
                flex-wrap: wrap-reverse;
                align-items: end;
                gap: 0.5em;
                pointer-events: none;
            }

            /* A phone on its side with its touch buttons hidden: the chat's
               icon, or the floor's log put away or open (chat-widget's
               compact-log), in the same corner. */
            .hud-dock-start:has(:is(.log-rest, .chat-icon)) {
                width: 44px;
            }

            .hud-dock-start:has(.compact-log) {
                width: 34vw;
                max-width: none;
            }

            /* The dungeon floor's log: the lane is its floor, so the bar keeps
               clear of no more than that. Over the bar it starts where the
               bar does, and is what the Face button leaves. */
            .hud-dock-start:has(.chat-panel.lean) {
                width: min(calc(140px + 4.5em), calc(100dvw - 24px));
                max-width: none;
            }

            .hud-dock-start:has(.chat-panel.over-bar) {
                width: max(calc(140px + 4.5em), 48%);
                left: max(0px, calc(var(--hud-bar-inline-start, 12px) - 12px));
            }

            /* The float lane (owner 2026-12-09), out of the flow like the
               start lane, and left out of every reach publish() writes. On
               a desktop it stands over the end row, at the box's right
               edge, and over the dungeon's bar on a floor (the end row is
               empty there, and the bar's right end is the corner): the
               bar's reach is from the box's bottom edge, the host's 12px
               inset is taken off it. */
            .hud-dock-float {
                position: absolute;
                right: 0;
                bottom: max(calc(100% + 0.5em), calc(var(--hud-bar-block-size, 0px) - 12px + 0.5em));
                display: flex;
                flex-direction: row-reverse;
                align-items: end;
                gap: 0.5em;
                pointer-events: none;
            }

            .hud-dock-picture {
                display: contents;
            }

            /* Same query as TOUCH_DEVICE_QUERY in touch-device.service.ts. */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                :host {
                    /* 100% is the canvas strip's height (#game-container is
                       the containing block); --pmd-touch-shoulder-h is the
                       deck's L / ! / START / R band, which the dock must not
                       cover. */
                    top: calc(100% + var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) + 8px);
                    right: 8px;
                    bottom: auto;
                    left: 8px;
                    flex-wrap: wrap;
                    align-items: start;
                    /* From this box up to the top of the dungeon's bar: what
                       rests on the picture stands on it. */
                    --hud-dock-over-bar: calc(
                        100% + var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) + 8px + var(--hud-bar-block-size, 0px)
                    );
                }

                .hud-dock-start {
                    position: static;
                    width: auto;
                    max-width: 100%;
                }

                /* The dock hangs under the strip, where the story box is
                   placed under it; the float lane goes up into the strip's
                   own bottom-right corner instead, over the game view. */
                .hud-dock-float {
                    bottom: calc(100% + var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) + 16px);
                }
            }

            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                :host(.deck-corners) {
                    /* Under a bar another overlay holds across the canvas's
                       top (the café's compact HUD sets the reserve). */
                    top: calc(12px + env(safe-area-inset-top) + var(--pmd-hud-top-reserve, 0px));
                    right: calc(12px + env(safe-area-inset-right));
                    bottom: auto;
                    left: calc(12px + env(safe-area-inset-left));
                    flex-wrap: wrap;
                    align-items: start;
                    /* The host's own top-left in the canvas box, which the
                       start lane's box-relative edges are taken from. */
                    --hud-dock-host-left: calc(12px + env(safe-area-inset-left));
                    --hud-dock-host-top: calc(12px + env(safe-area-inset-top) + var(--pmd-hud-top-reserve, 0px));
                }

                /*
                 * The start lane on its side: the chat, a floor's log
                 * (PhoneLayoutService.chatLogPlacement 'left', owner
                 * 2026-12-09, off a floor too since 2026-12-23). Top-LEFT, out of the end row's flow, so the
                 * end corner and the minimap under it keep the top-right.
                 * It begins 8px right of the party column and stops 8px
                 * short of HP and Belly, both of which the dungeon HUD
                 * publishes on the canvas box in screen px
                 * (HUD_PARTY_INLINE_END_VAR, HUD_PILL_INLINE_START_VAR), so
                 * the log is as wide as the gap between them, however
                 * squeezed, and never over either. A gap under 9em (the
                 * folded bar's icon, field and arrow; the party panel open
                 * on a 740x360 phone leaves about 98px) is no lane: there
                 * it takes 9em and drops under the pill's row
                 * (HUD_PILL_BLOCK_END_VAR) instead of running over HP. The
                 * clamp is the switch: (9em - gap) x 1000 is 0 or less for
                 * a gap that fits and past the drop for one that does not.
                 * Its height is the chat panel's, capped at the room the
                 * deck leaves above L and the stick
                 * (--pmd-touch-start-room). Unpublished (a moment before
                 * the HUD's first measure): the host's left edge and 40% of
                 * the screen.
                 */
                :host(.deck-corners) .hud-dock-start {
                    --lane-left: max(var(--hud-dock-host-left), calc(var(--hud-party-inline-end, 0px) + 8px));
                    --lane-gap: calc(var(--hud-pill-inline-start, 40vw) - 8px - var(--lane-left));
                    position: absolute;
                    top: clamp(
                        0px,
                        (9em - var(--lane-gap)) * 1000,
                        max(0px, calc(var(--hud-pill-block-end, 0px) + 8px - var(--hud-dock-host-top)))
                    );
                    bottom: auto;
                    left: calc(var(--lane-left) - var(--hud-dock-host-left));
                    width: max(9em, var(--lane-gap));
                    max-width: 42vw;
                    flex-wrap: wrap;
                    align-items: start;
                }

                /* A phone's log on its side (chat-widget's compact-log). Put
                   away it is a 44px icon, which fits beside HP and Belly on
                   every phone. Open, it is a third of the screen wide, short
                   of the leader in the middle, and drops under the pill's
                   row where the gap beside it is narrower than that. */
                :host(.deck-corners) .hud-dock-start:has(:is(.log-rest, .chat-icon)) {
                    top: 0;
                    width: 44px;
                }

                :host(.deck-corners) .hud-dock-start:has(.compact-log) {
                    --lane-open: 34vw;
                    --lane-top: clamp(
                        0px,
                        (var(--lane-open) - var(--lane-gap)) * 1000,
                        max(0px, calc(var(--hud-pill-block-end, 0px) + 6px - var(--hud-dock-host-top)))
                    );
                    /* What the log may take before L, from its own top: said
                       in CSS because the deck measures the lane where it last
                       rested, and an open log rests lower than its icon. */
                    --lane-room: calc(var(--pmd-touch-shoulder-room, 48dvh) - var(--hud-dock-host-top) - var(--lane-top));
                    top: var(--lane-top);
                    width: max(var(--lane-open), var(--lane-gap));
                }

                /* PhoneLayoutService.logOverBar: the log's line rests on the dungeon's bar here too, between
                   the stick and the diamond, not in the top left. */
                :host(.deck-corners) .hud-dock-start:has(.chat-panel.over-bar.resting) {
                    position: fixed;
                    top: auto;
                    bottom: 12px;
                    left: var(--pmd-touch-bar-left, 12px);
                    width: calc((100vw - var(--pmd-touch-bar-left, 0px) - var(--pmd-touch-bar-right, 0px)) * 0.5);
                    max-width: none;
                }

                /* Off a floor there is no party column and no HP to stand
                   between: the corner itself, at a reading measure. */
                :host(.deck-corners) .hud-dock-start:has(.chat-panel:not(.in-dungeon)) {
                    top: 0;
                    width: min(30em, 42vw);
                }

                /* Under the row, which hangs from the top here, and left of
                   the deck's right-hand column (--pmd-touch-end-band, safe
                   area included; the host already stands its own inset in). */
                :host(.deck-corners) .hud-dock-float {
                    top: calc(100% + 0.5em);
                    right: max(0px, calc(var(--pmd-touch-end-band, 0px) - 12px - env(safe-area-inset-right)));
                    bottom: auto;
                    align-items: start;
                }
            }

            /* A phone on its side resting the chat as its icon (off a floor:
               the landscape pass, 2026-11-30): the row stands LEFT of the
               deck's right-hand column (R over the diamond), whose band the
               deck publishes as --pmd-touch-end-band (touch-deck-band.ts,
               endBand: the safe-area inset is in it). On an 844x300 screen R stands at
               the top of that column, and the corner's icon sat on it. A
               floor's log keeps its corner: the dungeon's HUD is its own. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) and (max-height: 500px) {
                :host(.deck-corners:has(.chat-icon)) {
                    right: max(calc(12px + env(safe-area-inset-right)), var(--pmd-touch-end-band, 0px));
                }

                /* The host already stands left of the band: the float lane
                   takes the host's own edge, not the band a second time. */
                :host(.deck-corners:has(.chat-icon)) .hud-dock-float {
                    right: 0;
                }

                /* The chat opened there opens where its icon stood, over L
                   (owner 2026-12-24): --lane-over is the height it has
                   before L and R (barBand, touch-deck-band.ts). Under 120px
                   there is no room for a transcript (844x300 with Safari's
                   tabs, the cafe under its bar), and it stands RIGHT of L
                   and the stick instead, from the top down to START. The
                   clamp and the max are that switch: (120px - over) x 1000
                   is below 0 where it fits and past everything where it
                   does not. */
                :host(.deck-corners) .hud-dock-start:has(.chat-panel:not(.resting, .in-dungeon)) {
                    --lane-beside: max(0px, calc(var(--pmd-touch-bar-left, 0px) - var(--hud-dock-host-left)));
                    --lane-down: calc(100dvh - var(--hud-dock-host-top) - var(--pmd-touch-bar-bottom, 0px));
                    --lane-over: calc(var(--pmd-touch-shoulder-room, 48dvh) - var(--hud-dock-host-top));
                    left: clamp(0px, (120px - var(--lane-over)) * 1000, var(--lane-beside));
                    --lane-room: min(max(var(--lane-over), (120px - var(--lane-over)) * 1000), var(--lane-down));
                    width: min(30em, 56vw);
                    max-width: none;
                }

                /* The channel button shares the footer's row there. */
                :host(.deck-corners) .hud-dock-start:has(.chat-panel:not(.resting, .in-dungeon) .channel-btn) {
                    width: 68vw;
                }

                /* Quick Chat, the on-screen keyboard and the friend picker
                   are taller than the room over L: always beside it. */
                :host(.deck-corners) .hud-dock-start:has(.chat-panel.tall:not(.resting, .in-dungeon)) {
                    left: var(--lane-beside);
                    --lane-room: var(--lane-down);
                    width: min(30em, 46vw);
                }
            }
        `,
    ],
})
export class HudDockComponent {
    protected readonly dock = inject(HudDockService);
    /** The touch buttons are up over the bottom corners: the dock hangs from the top. */
    protected readonly corners = inject(TouchDeckService).corners;
    private readonly upright = inject(UprightLayoutService);
    private readonly trans = inject(TranslationService);
    protected readonly hasItems = computed(() => this.dock.items().some(item => item.side() !== 'view' && item.side() !== 'beside'));

    constructor() {
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const destroyRef = inject(DestroyRef);
        const publish = () => this.publish(host);

        let observer: ResizeObserver | null = null;
        let watched: Element | null = null;
        // The start lane is out of the host's flow, so the host's own size
        // says nothing about it: a text size changed on a floor kept the
        // bar clear of the log's old width (#7763).
        const watchLane = () => {
            const lane = host.querySelector('.hud-dock-start');
            if (!observer || lane === watched) return;
            if (watched) observer.unobserve(watched);
            if (lane) observer.observe(lane);
            watched = lane;
        };

        afterNextRender(() => {
            observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
            observer?.observe(host);
            watchLane();
            if (host.parentElement) observer?.observe(host.parentElement);
            window.addEventListener('resize', publish);
            destroyRef.onDestroy(() => {
                observer?.disconnect();
                window.removeEventListener('resize', publish);
                host.parentElement?.style.removeProperty(HUD_DOCK_BLOCK_SIZE_VAR);
                host.parentElement?.style.removeProperty(HUD_DOCK_INLINE_SIZE_VAR);
                host.parentElement?.style.removeProperty(HUD_DOCK_START_BLOCK_SIZE_VAR);
                host.parentElement?.style.removeProperty(HUD_DOCK_START_INLINE_SIZE_VAR);
                host.ownerDocument.documentElement.style.removeProperty(HUD_DOCK_TOP_START_VAR);
                this.dock.blockSize.set(0);
                this.dock.bounds.set(null);
                this.dock.startBounds.set(null);
                this.dock.clearance.set(NO_DOCK_CLEARANCE);
            });
        });

        // An item arriving or leaving changes the host's size, which the
        // observer reports; this covers the first render and a browser
        // without ResizeObserver.
        afterRenderEffect(() => {
            this.dock.items();
            this.corners();
            // Upright, the row moves from over the dock to under it.
            this.upright.plan();
            watchLane();
            publish();
        });
    }

    private publish(host: HTMLElement): void {
        const box = host.parentElement;
        if (!box) return;
        const boxRect = box.getBoundingClientRect();
        // The row is the end corner alone: the start lane is out of flow.
        const reach = this.dock.endItems().length > 0 ? hudDockReach(host.getBoundingClientRect(), boxRect) : 0;
        this.dock.blockSize.set(reach);
        const own = host.getBoundingClientRect();
        const bounds = own.width > 0 && own.height > 0 ? { left: own.left, top: own.top, right: own.right, bottom: own.bottom } : null;
        const was = this.dock.bounds();
        if (!bounds || !was || (['left', 'top', 'right', 'bottom'] as const).some(edge => bounds[edge] !== was[edge])) {
            this.dock.bounds.set(bounds);
        }
        box.style.setProperty(HUD_DOCK_BLOCK_SIZE_VAR, `${reach}px`);
        box.style.setProperty(HUD_DOCK_INLINE_SIZE_VAR, `${this.endInlineReach(host, boxRect)}px`);
        const lane = host.querySelector<HTMLElement>('.hud-dock-start');
        const laneRect = lane?.getBoundingClientRect();
        const startBounds =
            laneRect && laneRect.width > 0 && laneRect.height > 0
                ? { left: laneRect.left, top: laneRect.top, right: laneRect.right, bottom: laneRect.bottom }
                : null;
        const hadStart = this.dock.startBounds();
        if (!startBounds || !hadStart || (['left', 'top', 'right', 'bottom'] as const).some(edge => startBounds[edge] !== hadStart[edge])) {
            this.dock.startBounds.set(startBounds);
        }
        const root = host.ownerDocument.documentElement.style;
        if (startBounds && this.corners()) root.setProperty(HUD_DOCK_TOP_START_VAR, `${Math.ceil(startBounds.right)}px`);
        else root.removeProperty(HUD_DOCK_TOP_START_VAR);
        const startBlock = laneRect ? hudDockReach(laneRect, boxRect) : 0;
        // The lane, or an item's floor past it: the room the bar may never take.
        const startInline = lane && laneRect ? Math.max(hudDockInlineReach(laneRect, boxRect), this.startFloorReach(lane, boxRect)) : 0;
        box.style.setProperty(HUD_DOCK_START_BLOCK_SIZE_VAR, `${startBlock}px`);
        box.style.setProperty(HUD_DOCK_START_INLINE_SIZE_VAR, `${startInline}px`);
        // The end row is the host's own box (in the touch layouts the start
        // lane is in its flow, so inside it too); the desktop start lane is
        // out of flow and measured on its own.
        const parts: Box[] = [];
        if (this.dock.endItems().length > 0) parts.push(own);
        if (laneRect) parts.push(laneRect);
        const clearance = hudDockClearance(parts, boxRect);
        const had = this.dock.clearance();
        if (had.bottom !== clearance.bottom || had.top !== clearance.top) this.dock.clearance.set(clearance);
    }

    /**
     * The start lane's items at their floors (`hudDockFloorReach`): its
     * wrappers are `display: contents`, so the items are their children.
     */
    private startFloorReach(lane: HTMLElement, boxRect: DOMRect): number {
        let reach = 0;
        for (const item of lane.querySelectorAll<HTMLElement>(':scope > .hud-dock-item > *')) {
            const rect = item.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            reach = Math.max(reach, hudDockFloorReach(rect, parseFloat(getComputedStyle(item).minWidth), boxRect));
        }
        return reach;
    }

    /** The end row's inline reach: its items are `display: contents`, so it is their children's boxes. */
    private endInlineReach(host: HTMLElement, boxRect: DOMRect): number {
        let left = Infinity;
        let right = -Infinity;
        for (const item of host.querySelectorAll<HTMLElement>(':scope > .hud-dock-item > *')) {
            const rect = item.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            left = Math.min(left, rect.left);
            right = Math.max(right, rect.right);
        }
        return left < right ? hudDockEndInlineReach({ left, right }, boxRect) : 0;
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
