import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    HostListener,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { RaidScheduleService } from '../../../../core/services/raid/raid-schedule.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { WorldMapArtService } from '../../../../core/services/world-map/world-map-art.service';
import type { WorldMapArtUrls } from '../../../../core/services/world-map/world-map-art.service';
import { WorldMapService } from '../../../../core/services/world-map/world-map.service';
import { BALANCE } from '../../../config/balance.config';
import type { DungeonDef } from '../../../config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_ENTRY_LEVEL, PIT_NAME } from '../../../config/pit-config';
import { RAID_FLOORS, raidBossLevel, raidEnemyLevel } from '../../../config/raid-config';
import { dungeonIdsInRegion, getRegion, threadsInRegion } from '../../../config/regions.config';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import type { WorldMapNodeDef, WorldMapNodeState } from '../../../config/world-map.config';
import {
    WORLD_MAP,
    WORLD_MAP_ART,
    WORLD_MAP_NODES,
    WORLD_MAP_STRIPS,
    getWorldMapNode,
    worldMapCardPlacement,
    worldMapCurrentRegion,
    worldMapEdges,
    worldMapEmblemPath,
    worldMapFit,
    worldMapOffset,
    worldMapRegionState,
} from '../../../config/world-map.config';
import type { NavDirection } from '../../../lib/input/nearest-in-direction';
import { nearestInDirection } from '../../../lib/input/nearest-in-direction';
import { lockReasonLabel } from '../../../lib/progression/lock-reason-label';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import type { DungeonSelectDialogData } from '../../dialog/dungeon-select-dialog/dungeon-select-dialog.component';
import { DungeonSelectDialogComponent } from '../../dialog/dungeon-select-dialog/dungeon-select-dialog.component';

/** One node of the map, resolved for the template and the card. */
export interface WorldMapNodeView {
    readonly id: string;
    readonly def: WorldMapNodeDef;
    /** The visible label (doc 41 §11 Q3's short keys). */
    readonly short: string;
    /** The full name — the card's heading and the accessible name's start. */
    readonly name: string;
    readonly state: WorldMapNodeState;
    /** "You are here" (§5): drawn as a flag ON the state silhouette. */
    readonly current: boolean;
    /** Card line 2: the band word, plus the tier range for an open region. */
    readonly band: string;
    /** Card line 3: how much is open and how many routes — or the rumour. */
    readonly progress: string;
    /** Card line 4: you are here / cleared / why it is shut. */
    readonly status: string;
}

/** A road on the art layer (§4.5). */
interface RoadView {
    readonly id: string;
    readonly d: string;
    readonly state: 'arrived' | 'shut' | 'next' | 'spur' | 'home';
}

/**
 * Gamepad actions — map-prefixed so they never collide with the dialog
 * bridge's or the Tab menu's (doc 10's two input worlds).
 */
const PAD = {
    UP: 'worldMapUp',
    DOWN: 'worldMapDown',
    LEFT: 'worldMapLeft',
    RIGHT: 'worldMapRight',
    CONFIRM: 'worldMapConfirm',
    BACK: 'worldMapBack',
    FIRST: 'worldMapFirst',
    LAST: 'worldMapLast',
} as const;

const PAD_BUTTONS = {
    [PAD.UP]: LibGamepadButton.DPAD_UP,
    [PAD.DOWN]: LibGamepadButton.DPAD_DOWN,
    [PAD.LEFT]: LibGamepadButton.DPAD_LEFT,
    [PAD.RIGHT]: LibGamepadButton.DPAD_RIGHT,
    [PAD.CONFIRM]: LibGamepadButton.A,
    [PAD.BACK]: LibGamepadButton.B,
    [PAD.FIRST]: LibGamepadButton.LB,
    [PAD.LAST]: LibGamepadButton.RB,
} as const;

/** The walker's keys: each one points where it points on screen. */
const KEY_DIRECTION: Readonly<Record<string, NavDirection>> = {
    ArrowLeft: 'left',
    ArrowUp: 'up',
    ArrowRight: 'right',
    ArrowDown: 'down',
    a: 'left',
    w: 'up',
    d: 'right',
    s: 'down',
};

/**
 * What one open of the map draws: the loading panel while the painting
 * decodes, then the painting, or the CSS placeholder when there is none.
 */
export type WorldMapArtView = 'loading' | 'ready' | 'fallback';

/** Frames per state in node-frame.png: locked, open, cleared (§4.3). */
const FRAME_ROW: Readonly<Record<WorldMapNodeState, number>> = { shut: 0, open: 1, cleared: 2 };

/**
 * The dungeon gate as a world map (docs/design/41-world-map.md).
 *
 * ## Where it lives, and why not a CDK pane (§3.1)
 *
 * A design-space overlay in the base overlay's wrapper, mounted once for
 * every scene and owning its own visibility (the fishing and rhythm
 * overlays' shape). A pane is screen space — zoomed by the magnification and
 * capped in viewport units — so a fixed-layout picture inside one would
 * change size with the player's text-size preference. The design box is
 * sized to the container instead, and a stage fitted into it lands at the
 * same real pixels at every preference.
 *
 * ## Two layers: art is fitted, text is not (§3.2)
 *
 * The ART layer (backdrop, roads, node markers) is one 1920x1080 stage under
 * ONE transform, scale(--map-fit) — nothing inside it multiplies by the fit
 * again. The CHROME layer (the node buttons, their labels, the info card)
 * is plain design space, positioned at the fitted coordinates but sized by
 * the font scale, so the labels still track the 1.4.4 preference while the
 * map always fills the screen.
 *
 * ## The arrows point at the screen; the order is the road's (§6.1)
 *
 * The nodes are an appPmdCursorList — not a third roving model (doc 29 §7a)
 * — whose rows happen to be absolutely positioned. The LIST is in road
 * order: that is the DOM order, the tab order and every row's position in
 * its set, so a screen reader and Tab walk the road one node at a time.
 *
 * The ARROWS (keys, WASD, d-pad) go where they point on screen —
 * `nearestInDirection` over the nodes' stage positions — and stay put when
 * nothing lies that way. They used to step along the road, which reads fine
 * until the road turns back: on the top row it runs right-to-left, so Right
 * moved the cursor LEFT (owner, 2026-10-05). Home/End and LB/RB still jump
 * to the road's two ends.
 *
 * The list owns the CURSOR; this component owns the INPUT, since it sits
 * over the canvas rather than in a dialog — the list passes it every arrow
 * (`arrowsOut="pass-all"`), and this bails while any dialog is open, because
 * the second level (§7) IS one, and two surfaces answering the same arrow is
 * the bug that rule exists for.
 *
 * ## The second level (§7)
 *
 * Selecting a node opens DungeonSelectDialogComponent scoped to that region,
 * docked on the side away from the node so the node stays visible. Closing
 * it with a dungeon closes the map with it — the same answer the gate always
 * gave, so the scene's launch path does not move. The Pit and the Raid open
 * the same dialog straight onto their own info pane (`entry`), so a node is
 * never entered on the press that selected it — the pane's Enter is a
 * second, separate press (player feedback 2026-09-24).
 *
 * ## Art (§4, §9)
 *
 * Every picture is behind a per-asset load check (WorldMapArtService). With
 * no painting (the CDN down) it is all CSS: a two-tone landmass grown from
 * the node positions and a silhouette per state. State is never colour alone
 * (1.4.1): shut is a squat cairn with a notch, open a ring, cleared a ring
 * with a star, current carries a flag — and each is a word in the card and
 * in the button's accessible name.
 *
 * Each open is ONE picture (`artView`, owner 2026-10-13). While the painting
 * is still decoding the map is a dim panel with a pulse and no drawing; once
 * it has, or `BALANCE.worldMapArtWaitMs` runs out, the map appears whole,
 * from a snapshot of what had decoded by then. Nothing arriving later is
 * drawn until the next open, so the placeholder is never swapped for the
 * painting (or an emblem disc for an emblem) under the player's eyes.
 */
@Component({
    selector: 'app-world-map',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdCursorListDirective, PmdCursorRowDirective, AutoScrollOverflowDirective],
    host: {
        '[class.open]': 'map.isOpen()',
    },
    template: `
        @if (map.isOpen()) {
        <section
            class="world-map"
            aria-labelledby="world-map-title"
            [class.panel-open]="panelOpen()"
            [attr.aria-busy]="artView() === 'loading'"
            [style.--map-fit]="fit()">
            <h2 id="world-map-title" class="sr-only">{{ title() }}</h2>
            <!-- The letterbox around the fitted stage. Tapping it is Back,
                 like the scrim of any dialog; the stage itself absorbs taps,
                 so a near miss on a node never closes the map. -->
            <div class="scrim" (click)="close()"></div>

            @if (artView() === 'loading') {
            <!-- The painting is still decoding: a dim panel where the map
                 will be, and nothing drawn on it — never the placeholder
                 landmass as a first frame (owner, 2026-10-13). -->
            <div class="stage stage-loading" role="status" [style.transform]="stageTransform()">
                <span class="loading-pulse" aria-hidden="true"><i></i><i></i><i></i></span>
                <span class="sr-only">{{ loadingLabel() }}</span>
            </div>
            } @else {
            <!-- ART LAYER: one transform, scale(--map-fit). Decoration only —
                 every fact it draws is also stated in words in the chrome. -->
            <div
                class="stage"
                aria-hidden="true"
                [class.reveal]="revealFade()"
                [style.transform]="stageTransform()">
                @if (shown(artKeys.backdrop); as backdrop) {
                <img class="backdrop" [src]="backdrop" alt="" />
                } @else {
                <div class="placeholder-sky"></div>
                <div class="placeholder-void"></div>
                }
                @for (strip of strips(); track strip.key) {
                <div
                    class="strip"
                    [style.left.px]="strip.x"
                    [style.top.px]="strip.y"
                    [style.width.px]="strip.w"
                    [style.height.px]="strip.h"
                    [style.background-image]="'url(' + strip.url + ')'"
                    [style.--strip-travel]="strip.travel"
                    [style.animation-duration]="strip.duration"
                    [style.animation-timing-function]="strip.steps"></div>
                }
                <svg
                    class="roads"
                    [attr.viewBox]="'0 0 ' + stage.stageW + ' ' + stage.stageH"
                    [attr.width]="stage.stageW"
                    [attr.height]="stage.stageH">
                    @if (!shown(artKeys.backdrop)) {
                    <!-- The W1 placeholder landmass: a two-tone silhouette
                         grown from the node positions and the roads between
                         them, so the continent is wherever the road is. -->
                    <g class="land-rim">
                        @for (blob of landBlobs(); track blob.id) {
                        <circle [attr.cx]="blob.x" [attr.cy]="blob.y" [attr.r]="blob.r + 18" />
                        } @for (road of landRoads(); track road.id) {
                        <path [attr.d]="road.d" />
                        }
                    </g>
                    <g class="land">
                        @for (blob of landBlobs(); track blob.id) {
                        <circle [attr.cx]="blob.x" [attr.cy]="blob.y" [attr.r]="blob.r" />
                        } @for (road of landRoads(); track road.id) {
                        <path [attr.d]="road.d" />
                        }
                    </g>
                    }
                    @for (road of roads(); track road.id) {
                    <path [class]="'road road-' + road.state" [attr.d]="road.d" />
                    } @for (pip of spurPips(); track pip.id) {
                    <circle class="spur-pip" [attr.cx]="pip.x" [attr.cy]="pip.y" r="12" />
                    }
                </svg>
                <div
                    class="anchor square"
                    [style.left.px]="stage.squareAnchor.x"
                    [style.top.px]="stage.squareAnchor.y"></div>
                <div
                    class="anchor compass"
                    [style.left.px]="stage.compassAnchor.x"
                    [style.top.px]="stage.compassAnchor.y"></div>
                @for (node of nodes(); track node.id) {
                <div
                    [class]="'marker marker-' + node.state"
                    [attr.data-node]="node.id"
                    [class.current]="node.current"
                    [class.framed]="!!frameUrl()"
                    [style.left.px]="node.def.x"
                    [style.top.px]="node.def.y"
                    [style.--frame-row]="frameRow(node)"
                    [style.background-image]="frameUrl() ? 'url(' + frameUrl() + ')' : null">
                    @if (emblemUrl(node); as emblem) {
                    <img class="emblem" [src]="emblem" alt="" />
                    } @else {
                    <span class="emblem-placeholder" [style.--hue]="hue(node)">{{
                        glyph(node)
                    }}</span>
                    } @if (node.current) { @if (shown(artKeys.markerParty); as flag) {
                    <img class="flag-art" [src]="flag" alt="" />
                    } @else {
                    <span class="flag"></span>
                    } }
                </div>
                }
            </div>

            <!-- CHROME LAYER: the buttons, their labels and the card. Placed
                 at the fitted coordinates, sized by the font scale. -->
            <ul
                class="nodes"
                [class.reveal]="revealFade()"
                [appPmdCursorList]="nodes()"
                [pageSize]="nodes().length"
                arrowsOut="pass-all"
                #list="appPmdCursorList"
                [ariaLabel]="listLabel()">
                @for (slot of list.window(); track slot.item.id) { @let node = slot.item;
                <li
                    [appPmdCursorRow]="slot"
                    class="node-slot"
                    [style.left.px]="chromeX(node)"
                    [style.top.px]="chromeY(node)"
                    [style.width.px]="hitPx()"
                    [style.height.px]="hitPx()">
                    <!-- Still a button and still enabled when shut (§5): a
                         shut region opens its list, which is where its rumour
                         and its per-dungeon reasons live — dimming an enabled
                         control is a lie about its state. The accessible name
                         is the visible label plus a hidden completion (2.5.3:
                         the label is IN the name), so the card never has to be
                         read out as well. -->
                    <button
                        type="button"
                        class="node"
                        [class.shut]="node.state === 'shut'"
                        [attr.aria-current]="node.current ? 'location' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        [attr.data-node]="node.id"
                        (focus)="list.pointTo(slot.index)"
                        (pointerenter)="hover($event, list, slot.index)"
                        (pointerdown)="list.pointTo(slot.index)"
                        (click)="activate(node)">
                        <span
                            class="node-label"
                            [class.above]="node.def.label === 'above'"
                            [class.quiet]="!showLabel(slot.active)"
                            >{{ node.short }}</span
                        ><span class="sr-only">{{ accessibleDetail(node) }}</span>
                    </button>
                </li>
                }
            </ul>

            <!-- The info card: a VISUAL duplicate of the focused button's
                 name, so it is hidden from AT rather than announced twice
                 (§8). Fixed in its reserved rect (§3.3a) — it never follows
                 the cursor, so it can never cover the node the cursor is
                 heading for. Its last line is the hint row. -->
            @if (focused(); as node) {
            <div
                class="card"
                aria-hidden="true"
                [class.below]="cardPlacement().dock === 'below'"
                [class.reveal]="revealFade()"
                [style]="cardStyle()">
                <!-- Every line PANS rather than ellipsing (#211, as in the
                     gate's own rows): a shut region's reason is the one line
                     a stuck player opened the map to read. -->
                <p class="card-name" appAutoScrollLine>{{ node.name }}</p>
                <p class="card-line" appAutoScrollLine>{{ node.band }} · {{ node.progress }}</p>
                @if (node.status) {
                <p
                    class="card-line card-status"
                    appAutoScrollLine
                    [class.shut]="node.state === 'shut'">
                    {{ node.status }}
                </p>
                }
                @if (!compactCard()) {
                <p class="card-hints" appAutoScrollLine>{{ hints() }}</p>
                }
            </div>
            } }
            <button
                type="button"
                class="close pmd-button"
                [attr.aria-label]="closeLabel()"
                (click)="close()">
                ✕
            </button>
        </section>
        }
    `,
    styles: [
        `
            /* Mounted for every scene; takes the design box only while up.
               The base overlay's host is pointer-events: none, so taps reach
               the canvas everywhere this is not. */
            :host {
                display: none;
            }

            :host(.open) {
                display: block;
                position: absolute;
                inset: 0;
            }

            .world-map {
                position: absolute;
                inset: 0;
                overflow: hidden;
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }

            .scrim {
                position: absolute;
                inset: 0;
                background: #0b0d1a;
            }

            /* The fitted stage (§3.2). Authored at 1920x1080 design px;
               nothing inside multiplies by the fit — the transform did. */
            .stage {
                position: absolute;
                left: 0;
                top: 0;
                width: 1920px;
                height: 1080px;
                transform-origin: 0 0;
                overflow: hidden;
                background: #1d3b5c;
                transition: filter 160ms ease-out;
            }

            /* The panel is modal (§7.2): the map behind it dims to 55%. */
            .panel-open .stage {
                filter: brightness(0.55);
            }

            .backdrop {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            /* The loading panel (owner, 2026-10-13): the stage's own rect,
               dimmed, with three pips pulsing in its middle. Nothing else —
               the map appears once, whole, or as the placeholder. */
            .stage-loading {
                background: #14263a;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .loading-pulse {
                display: flex;
                gap: 36px;
            }

            .loading-pulse i {
                width: 24px;
                height: 24px;
                background: var(--pmd-gold, #ffd76a);
                opacity: 0.25;
                animation: world-map-pulse 1.2s steps(1) infinite;
            }

            .loading-pulse i:nth-child(2) {
                animation-delay: 0.4s;
            }

            .loading-pulse i:nth-child(3) {
                animation-delay: 0.8s;
            }

            @keyframes world-map-pulse {
                0% {
                    opacity: 0.9;
                }
                33% {
                    opacity: 0.25;
                }
            }

            /* The reveal, after a wait: the art layer, the nodes and the
               card fade in together as one. A map whose art was already
               decoded at open does not fade — it is simply there. */
            .reveal {
                animation: world-map-reveal 200ms ease-out both;
            }

            @keyframes world-map-reveal {
                from {
                    opacity: 0;
                }
                to {
                    opacity: 1;
                }
            }

            /* Placeholder sky band (source y 0-83, x3) and the unpainted
               void past the World's Edge (§4.2) — the one place the art
               says something the words cannot. */
            .placeholder-sky {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                height: 252px;
                background: linear-gradient(#2a3f73, rgba(29, 59, 92, 0));
            }

            .placeholder-void {
                position: absolute;
                left: 0;
                top: 0;
                width: 540px;
                height: 330px;
                background: radial-gradient(
                    ellipse at 0 0,
                    #0b0d1a 0%,
                    #0b0d1a 45%,
                    rgba(11, 13, 26, 0) 100%
                );
            }

            /* Animated strips (§4.4): a vertical stack of frames stepped by
               background-position, no per-frame script. Reduced motion pins
               frame 0. Source rects x3. */
            .strip {
                position: absolute;
                image-rendering: pixelated;
                background-repeat: no-repeat;
                background-size: 100% auto;
            }

            /* Geometry, frame count and rate are bound from the strip table
               in world-map.config.ts; this is only the stepping itself. */
            .strip {
                animation-name: world-map-strip;
                animation-iteration-count: infinite;
            }

            @keyframes world-map-strip {
                from {
                    background-position: 0 0;
                }
                to {
                    background-position: 0 var(--strip-travel);
                }
            }

            .roads {
                position: absolute;
                left: 0;
                top: 0;
                shape-rendering: crispEdges;
            }

            .land path,
            .land-rim path {
                fill: none;
                stroke-linecap: round;
            }

            .land circle {
                fill: #56733f;
            }

            .land path {
                stroke: #56733f;
                stroke-width: 240;
            }

            .land-rim circle {
                fill: #3b5230;
            }

            .land-rim path {
                stroke: #3b5230;
                stroke-width: 276;
            }

            /* Roads (§4.5): a trail of square pips, 6 source px x3. Each
               state differs in dash length as well as colour, so the road's
               state is never carried by colour alone. */
            .road {
                fill: none;
                stroke-linecap: square;
                stroke-width: 18;
                stroke-dasharray: 18 18;
            }

            .road-arrived,
            .road-home {
                stroke: var(--pmd-gold, #ffd76a);
            }

            .road-shut {
                stroke: #9aa0a6;
                stroke-opacity: 0.45;
                stroke-dasharray: 9 18;
            }

            .road-next {
                stroke: var(--pmd-gold, #ffd76a);
                animation: world-map-road 2s linear infinite;
            }

            .road-spur {
                stroke: #9aa0a6;
                stroke-width: 9;
                stroke-dasharray: 9 9;
            }

            .spur-pip {
                fill: #9aa0a6;
            }

            @keyframes world-map-road {
                from {
                    stroke-dashoffset: 0;
                }
                to {
                    stroke-dashoffset: -72;
                }
            }

            /* Pokemon Square, where the road starts, and the compass rose:
               decoration, never focusable. */
            .anchor {
                position: absolute;
                transform: translate(-50%, -50%);
            }

            .anchor.square {
                width: 60px;
                height: 48px;
                background: #c98b4f;
                border: 6px solid #6b3f22;
                clip-path: polygon(50% 0, 100% 40%, 100% 100%, 0 100%, 0 40%);
            }

            .anchor.compass {
                width: 72px;
                height: 72px;
                background:
                    linear-gradient(#e8e0c8, #e8e0c8) center / 6px 100% no-repeat,
                    linear-gradient(#e8e0c8, #e8e0c8) center / 100% 6px no-repeat;
                opacity: 0.7;
            }

            /* Node markers (§5). 120 design px = the 40 source px frame. The
               placeholder silhouettes differ in SHAPE, not only colour. */
            .marker {
                position: absolute;
                width: 120px;
                height: 120px;
                transform: translate(-50%, -50%);
                display: grid;
                place-items: center;
            }

            .marker::before {
                content: '';
                position: absolute;
                inset: 6px;
            }

            /* Shut: a squat grey cairn with a padlock notch cut into it. */
            .marker-shut::before {
                top: 24px;
                background: #6f737a;
                border: 6px solid #3f4247;
                border-radius: 42% 42% 12% 12%;
            }

            .marker-shut::after {
                content: '';
                position: absolute;
                top: 18px;
                left: 50%;
                width: 24px;
                height: 24px;
                transform: translateX(-50%);
                background: #0b0d1a;
                border-radius: 0 0 6px 6px;
            }

            /* Open: a round signpost ring, wood and brass. */
            .marker-open::before,
            .marker-cleared::before {
                background: #6d4c2f;
                border: 12px solid #c8a050;
                border-radius: 50%;
            }

            /* Cleared: the same ring with a star set into its top arc. */
            .marker-cleared::after {
                content: '';
                position: absolute;
                top: -6px;
                left: 50%;
                width: 42px;
                height: 42px;
                transform: translateX(-50%);
                background: var(--pmd-gold, #ffd76a);
                clip-path: polygon(
                    50% 0,
                    61% 35%,
                    98% 35%,
                    68% 57%,
                    79% 91%,
                    50% 70%,
                    21% 91%,
                    32% 57%,
                    2% 35%,
                    39% 35%
                );
            }

            /* The painted frame, once it has loaded: a 6-frame strip, two
               per state, cycled at 4 fps; reduced motion pins frame a. */
            .marker.framed::before,
            .marker.framed::after {
                display: none;
            }

            .marker.framed {
                background-repeat: no-repeat;
                background-size: 720px 120px;
                image-rendering: pixelated;
                background-position-y: 0;
                background-position-x: calc(var(--frame-row) * -240px);
                animation: world-map-idle 0.5s steps(1) infinite;
            }

            @keyframes world-map-idle {
                50% {
                    background-position-x: calc(var(--frame-row) * -240px - 120px);
                }
            }

            .emblem {
                position: relative;
                width: 96px;
                height: 96px;
                image-rendering: pixelated;
            }

            /* A shut node draws its emblem as a flat silhouette in the
               cairn's grey — one sprite, one filter, no second file. */
            .marker-shut .emblem {
                filter: brightness(0) invert(0.45);
            }

            .emblem-placeholder {
                position: relative;
                display: grid;
                place-items: center;
                width: 48px;
                height: 48px;
                border-radius: 50%;
                background: hsl(var(--hue), 45%, 55%);
                font-size: 36px;
                line-height: 1;
                color: #fff;
            }

            .marker-shut .emblem-placeholder {
                margin-top: 18px;
                background: #4a4d52;
                color: #9aa0a6;
            }

            /* Current: a small standing flag beside the ring. */
            .flag,
            .flag-art {
                position: absolute;
                right: -12px;
                top: -24px;
            }

            .flag {
                width: 36px;
                height: 60px;
                background:
                    linear-gradient(#e8e0c8, #e8e0c8) 0 0 / 6px 100% no-repeat,
                    linear-gradient(#e53935, #e53935) 6px 0 / 30px 24px no-repeat;
            }

            .flag-art {
                width: 72px;
                height: 96px;
                image-rendering: pixelated;
            }

            /* ── Chrome ── */

            .nodes {
                position: absolute;
                inset: 0;
                margin: 0;
                padding: 0;
                list-style: none;
                /* The list covers the box so its rows can sit anywhere on
                   it; only the rows take pointer input. */
                pointer-events: none;
            }

            .node-slot {
                position: absolute;
                transform: translate(-50%, -50%);
                pointer-events: auto;
            }

            .node {
                position: relative;
                width: 100%;
                height: 100%;
                padding: 0;
                margin: 0;
                background: transparent;
                border: 0;
                border-radius: 50%;
                color: inherit;
                font: inherit;
                cursor: pointer;
                touch-action: manipulation;
            }

            /* The cursor: the one focus idiom, gold, drawn inside the hit
               box so it never lands on the label. On the ROW rather than on
               :focus alone, so a tap or a pad move that left DOM focus
               elsewhere still shows where the cursor is. */
            .node:focus,
            .node-slot.pmd-cursor-active .node {
                outline: calc(2px * var(--ui-font-scale, 1)) solid var(--pmd-gold, #ffd76a);
                outline-offset: calc(-1px * var(--ui-font-scale, 1));
            }

            /* Label plates (§8): white on an opaque panel, so the contrast
               is the plate's and not the painting's. Positioned against the
               hit box on the side the node table declares. Screen text in
               design space: font sizes only take the font scale. */
            .node-label {
                position: absolute;
                left: 50%;
                top: calc(100% + 6px);
                transform: translateX(-50%);
                padding: 6px 12px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 over --hud-panel-bg is >= 4.4:1
                   (WCAG 1.4.11); --hud-panel-border, at 0.28, is only 2.4:1. */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                white-space: nowrap;
                pointer-events: none;
            }

            .node-label.above {
                top: auto;
                bottom: calc(100% + 6px);
            }

            .node.shut .node-label {
                color: #d8d8d8;
            }

            /* Below fit 0.75 labels would collide; only the cursor keeps
               one, and the card carries every word at every fit (§3.2). */
            .node-label.quiet {
                visibility: hidden;
            }

            .card {
                position: absolute;
                box-sizing: border-box;
                padding: 12px 18px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                border: 3px solid rgba(255, 255, 255, 0.5);
                border-radius: 9px;
                pointer-events: none;
            }

            .card p {
                margin: 0;
                white-space: nowrap;
                /* Stated: the separators and the arrows in these lines are
                   glyphs the game font lacks, so 0.625 would clip them. */
                line-height: 1.2;
            }

            .card-name {
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #ffd76a);
                margin-bottom: 6px;
            }

            .card-line {
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .card-status.shut {
                color: var(--pmd-gold-bright, #ffe082);
            }

            .card-hints {
                margin-top: 6px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }

            .close {
                position: absolute;
                top: 24px;
                right: 24px;
                min-width: calc(16px * var(--ui-font-scale, 1));
                min-height: calc(16px * var(--ui-font-scale, 1));
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            @media (prefers-reduced-motion: reduce) {
                .strip,
                .marker.framed {
                    animation: none;
                }

                /* The next road stops travelling and is simply brighter. */
                .road-next {
                    animation: none;
                    stroke: var(--pmd-gold-bright, #ffe082);
                }

                .stage {
                    transition: none;
                }

                .reveal,
                .loading-pulse i {
                    animation: none;
                }

                .loading-pulse i {
                    opacity: 0.6;
                }
            }
        `,
    ],
})
export class WorldMapOverlayComponent {
    protected readonly map = inject(WorldMapService);
    private readonly art = inject(WorldMapArtService);
    private readonly dialogs = inject(DialogService);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly raidSchedule = inject(RaidScheduleService);
    private readonly save = inject(SaveService);
    private readonly sceneService = inject(SceneService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly stage = WORLD_MAP;
    protected readonly artKeys = WORLD_MAP_ART;

    private readonly list = viewChild(PmdCursorListDirective);

    /**
     * Bumped on every open; served once the list exists to take focus. A
     * counter rather than a flag, so a reopen is a new request.
     */
    private readonly focusRequest = signal(0);
    private focusServed = 0;

    /** See `WorldMapArtView`; settled once per open by `revealArt`. */
    protected readonly artView = signal<WorldMapArtView>('loading');
    /** The reveal came after a wait, so it fades in (an instant one does not). */
    protected readonly revealFade = signal(false);
    /** What this open draws, frozen at the reveal. */
    private readonly artShown = signal<WorldMapArtUrls>({});
    private artTimer: ReturnType<typeof setTimeout> | undefined;

    /** The region panel is up — see `openPanel` for why it lags the dialog. */
    protected readonly panelOpen = signal(false);
    private readonly raidClaimed = signal(false);

    /** The design box this overlay covers, measured (CSS cannot divide). */
    private readonly boxW = signal<number>(WORLD_MAP.stageW);
    private readonly boxH = signal<number>(WORLD_MAP.stageH);

    protected readonly fit = computed(() => worldMapFit(this.boxW(), this.boxH()));
    private readonly offset = computed(() => worldMapOffset(this.boxW(), this.boxH()));

    protected readonly stageTransform = computed(() => {
        const { x, y } = this.offset();
        return `translate(${x}px, ${y}px) scale(${this.fit()})`;
    });

    /** The hit box in design px: the emblem's 120, fitted (§6.3). */
    protected readonly hitPx = computed(() => WORLD_MAP.hitBox * this.fit());

    // ─── the scene we are standing in ───

    private readonly scene = toSignal(this.sceneService.getSceneChanges());
    private lastSceneKey = this.sceneService.getCurrentScene()?.scene?.key;

    // ─── nodes ───

    private readonly specialsOpen = computed(() => this.progress.isCleared('tiny-woods'));
    private readonly currentRegion = computed(() => worldMapCurrentRegion(this.progress));

    /**
     * Every node the map shows, in focus order. The Pit and the Raid appear
     * once the first dungeon proves the loop — exactly when their rows did.
     */
    protected readonly nodes = computed<WorldMapNodeView[]>(() => {
        const out: WorldMapNodeView[] = [];
        for (const def of WORLD_MAP_NODES) {
            if (def.kind === 'pit') {
                if (this.specialsOpen()) out.push(this.pitView(def));
            } else if (def.kind === 'raid') {
                if (this.specialsOpen()) out.push(this.raidView(def));
            } else {
                out.push(this.regionView(def));
            }
        }
        return out;
    });

    /** The node under the cursor — what the card states. */
    protected readonly focused = computed<WorldMapNodeView | null>(() => {
        const nodes = this.nodes();
        const cursor = this.list()?.cursor() ?? 0;
        return nodes[Math.min(cursor, nodes.length - 1)] ?? null;
    });

    private regionView(def: WorldMapNodeDef): WorldMapNodeView {
        const region = getRegion(def.id)!;
        const ids = dungeonIdsInRegion(def.id);
        const state = worldMapRegionState(def.id, ids, this.progress);
        const current = def.id === this.currentRegion();
        const routes = threadsInRegion(def.id).length;
        const name = this.t(`${region.keyBase}.name`);
        if (state === 'shut') {
            return {
                id: def.id,
                def,
                short: this.t(`${region.keyBase}.short`),
                name,
                state,
                current,
                band: this.t('dungeon_select.region_band_shut'),
                progress: this.t(`${region.keyBase}.rumour`),
                status: lockReasonLabel(this.progression.whyRegionLocked(def.id), (key, params) =>
                    this.t(key, params),
                ),
            };
        }
        const open = ids.filter(id => this.progress.isUnlocked(id)).length;
        const progressParts = [this.t('dungeon_select.group_open', { open, total: ids.length })];
        if (routes > 0) progressParts.push(this.t('world_map.routes', { count: routes }));
        return {
            id: def.id,
            def,
            short: this.t(`${region.keyBase}.short`),
            name,
            state,
            current,
            band: `${this.t('dungeon_select.region_band')} · ${this.t('dungeon_select.tier_range', {
                min: region.tierRange[0],
                max: region.tierRange[1],
            })}`,
            progress: progressParts.join(' · '),
            status: current
                ? this.t('world_map.state.current')
                : state === 'cleared'
                  ? this.t('world_map.state.cleared')
                  : '',
        };
    }

    private pitView(def: WorldMapNodeDef): WorldMapNodeView {
        return {
            id: def.id,
            def,
            short: this.t('world_map.short.pit'),
            name: PIT_NAME,
            state: 'open',
            current: false,
            band: this.t('dungeon_select.pit_band'),
            progress: this.t('dungeon_select.pit_blurb', {
                level: PIT_ENTRY_LEVEL,
                interval: PIT_BOSS_INTERVAL,
            }),
            status: '',
        };
    }

    private raidView(def: WorldMapNodeDef): WorldMapNodeView {
        const claimed = this.raidClaimed();
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        return {
            id: def.id,
            def,
            short: this.t('world_map.short.raid'),
            name: `${week.raid.boss} Raid`,
            state: 'open',
            current: false,
            // The level wall is on the card, not only one press in: "you
            // can't check the level" was the report (2026-09-24).
            band: `${this.t(claimed ? 'dungeon_select.raid_band_claimed' : 'dungeon_select.raid_band')} · ${this.t(
                'dungeon_select.level_range',
                { min: raidEnemyLevel(1), max: raidEnemyLevel(RAID_FLOORS), boss: raidBossLevel() },
            )}`,
            progress: this.t(
                claimed ? 'dungeon_select.raid_blurb_claimed' : 'dungeon_select.raid_blurb_unclaimed',
                { floors: RAID_FLOORS },
            ),
            status: '',
        };
    }

    /**
     * The hidden completion of a node's accessible name (§8): the visible
     * short label comes first in the name, then this — so a screen reader
     * hears the whole fact on focus and never needs the card.
     */
    protected accessibleDetail(node: WorldMapNodeView): string {
        const details = [node.band, node.progress, node.status].filter(Boolean).join('. ');
        return this.t('world_map.node_name', { name: node.name, details });
    }

    // ─── the art layer ───

    /** A road's curve: a mid-point control pushed off the chord, so it bends. */
    private curve(from: { x: number; y: number }, to: { x: number; y: number }): string {
        const mx = (from.x + to.x) / 2;
        const my = (from.y + to.y) / 2;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const cx = Math.round(mx - dy * 0.15);
        const cy = Math.round(my + dx * 0.15);
        return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
    }

    /** Every road, derived (§2.1), with the state its stroke draws (§4.5). */
    protected readonly roads = computed<RoadView[]>(() => {
        const current = this.currentRegion();
        const out: RoadView[] = [];
        const square = WORLD_MAP.squareAnchor;
        // The road starts where the player is standing: the square, then out
        // to the first region and — once they are open — the Pit and Raid.
        for (const node of this.nodes()) {
            if (node.def.kind === 'region' && node.id !== 'the-hometown-wilds') continue;
            out.push({ id: `home:${node.id}`, d: this.curve(square, node.def), state: 'home' });
        }
        for (const edge of worldMapEdges()) {
            const from = getWorldMapNode(edge.from);
            const to = getWorldMapNode(edge.to);
            if (!from || !to) continue;
            const arrived = this.progress.isRegionArrived(edge.to);
            const state: RoadView['state'] = arrived
                ? 'arrived'
                : edge.from === current
                  ? 'next'
                  : 'shut';
            out.push({ id: `${edge.from}>${edge.to}`, d: this.curve(from, to), state });
        }
        for (const node of this.nodes()) {
            const spur = node.def.spur;
            if (!spur) continue;
            const end = { x: node.def.x + spur[0], y: node.def.y + spur[1] };
            out.push({ id: `spur:${node.id}`, d: `M ${node.def.x} ${node.def.y} L ${end.x} ${end.y}`, state: 'spur' });
        }
        return out;
    });

    protected readonly spurPips = computed(() =>
        WORLD_MAP_NODES.filter(def => !!def.spur).map(def => ({
            id: def.id,
            x: def.x + def.spur![0],
            y: def.y + def.spur![1],
        })),
    );

    /** The placeholder continent: a blob under every node… */
    protected readonly landBlobs = computed(() =>
        WORLD_MAP_NODES.map(def => ({
            id: def.id,
            x: def.x,
            y: def.y,
            r: def.kind === 'region' ? 150 : 96,
        })),
    );

    /** …joined along every road, so the land is wherever the road goes. */
    protected readonly landRoads = computed(() =>
        worldMapEdges().flatMap(edge => {
            const from = getWorldMapNode(edge.from);
            const to = getWorldMapNode(edge.to);
            return from && to ? [{ id: `${edge.from}>${edge.to}`, d: this.curve(from, to) }] : [];
        }),
    );

    /** The URL this open draws for an art key, or null — the placeholder. */
    protected shown(path: string): string | null {
        return this.artShown()[path] ?? null;
    }

    protected readonly frameUrl = computed(() => this.shown(WORLD_MAP_ART.nodeFrame));

    /**
     * The animated strips that have loaded (§4.4), in stage px. A strip that
     * has not is simply not mounted — the backdrop paints sea and sky under
     * it, so a missing one is never a hole.
     */
    protected readonly strips = computed(() => {
        const scale = WORLD_MAP.stageW / WORLD_MAP.artW;
        return (['sea', 'sky'] as const).flatMap(key => {
            const url = this.shown(WORLD_MAP_ART[key]);
            if (!url) return [];
            const strip = WORLD_MAP_STRIPS[key];
            return [
                {
                    key,
                    url,
                    x: strip.x * scale,
                    y: strip.y * scale,
                    w: strip.w * scale,
                    h: strip.h * scale,
                    travel: `${-strip.h * scale * strip.frames}px`,
                    duration: `${strip.frames / strip.fps}s`,
                    steps: `steps(${strip.frames})`,
                },
            ];
        });
    });

    protected emblemUrl(node: WorldMapNodeView): string | null {
        return this.shown(worldMapEmblemPath(node.def.emblemKey));
    }

    protected frameRow(node: WorldMapNodeView): number {
        return FRAME_ROW[node.state];
    }

    /** Placeholder emblem: the Pit and Raid keep their glyphs (§2.3). */
    protected glyph(node: WorldMapNodeView): string {
        if (node.def.kind === 'pit') return '∞';
        if (node.def.kind === 'raid') return '✦';
        return '';
    }

    /** A per-node hue for the placeholder disc — decoration, never state. */
    protected hue(node: WorldMapNodeView): number {
        return (WORLD_MAP_NODES.indexOf(node.def) * 29) % 360;
    }

    // ─── chrome geometry ───

    protected chromeX(node: WorldMapNodeView): number {
        return node.def.x * this.fit() + this.offset().x;
    }

    protected chromeY(node: WorldMapNodeView): number {
        return node.def.y * this.fit() + this.offset().y;
    }

    /**
     * A mouse hover moves the cursor, so the card follows the pointer; a
     * touch does not (doc 29 §3.4) — its pointerdown already did, on the
     * way to opening the node.
     */
    protected hover(event: PointerEvent, list: PmdCursorListDirective<WorldMapNodeView>, index: number): void {
        if (event.pointerType === 'mouse') list.pointTo(index);
    }

    protected showLabel(active: boolean): boolean {
        return active || this.fit() >= WORLD_MAP.labelFitFloor;
    }

    /** The design box's --ui-scale, measured alongside the box itself. */
    private readonly uiScale = signal(1);
    /**
     * How much of the chat pill's clearance the box's own bottom-right
     * corner still owes, in real px: all of it when the box reaches the
     * screen's corner, none when a letterboxed canvas leaves the pill below
     * or beside it (the pill is fixed to the VIEWPORT, not to this box).
     */
    private readonly pillOwed = signal<number>(WORLD_MAP.pillClearance);

    /**
     * Under half the design canvas on screen, the text (floored for
     * legibility) is twice the size it is authored at relative to the stage,
     * and a full card covers the road's far end. The hint row goes first: it
     * is the one line that is a convenience rather than a fact, and a screen
     * that small is a touch screen more often than not.
     */
    protected readonly compactCard = computed(() => this.fit() * this.uiScale() < 0.5);

    /** Where the card goes — on the stage, or in the letterbox under it. */
    protected readonly cardPlacement = computed(() =>
        worldMapCardPlacement(this.boxW(), this.boxH(), this.uiScale(), this.pillOwed()),
    );

    /**
     * The card's box. On the stage it is exactly its reserved rect's width
     * (its lines pan, so it never grows sideways onto a node) and grows
     * UPWARD from the rect's bottom edge with the text preference, since it
     * is chrome and its words must be free to.
     */
    protected readonly cardStyle = computed(() => {
        const place = this.cardPlacement();
        if (place.dock === 'below') {
            return { left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px` };
        }
        return {
            left: `${place.left}px`,
            bottom: `${place.bottom}px`,
            width: `${place.width}px`,
            'min-height': `${place.minHeight}px`,
        };
    });

    protected readonly title = computed(() => this.t('world_map.title'));
    protected readonly closeLabel = computed(() => this.t('world_map.close'));
    protected readonly loadingLabel = computed(() => this.t('world_map.loading'));
    protected readonly listLabel = computed(() =>
        this.t('world_map.list', { total: this.nodes().length }),
    );
    protected readonly hints = computed(() =>
        [
            this.t('world_map.hint.open'),
            this.t('world_map.hint.back'),
            this.t('world_map.hint.move'),
            this.t('world_map.hint.road'),
        ].join(' · '),
    );

    constructor() {
        // Measure the design box: the fit is a ratio of two lengths, which
        // CSS cannot compute. Layout sizes, so the wrapper's transform does
        // not enter into it — these ARE design px.
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => this.measure());
        observer?.observe(this.host.nativeElement);
        this.destroyRef.onDestroy(() => observer?.disconnect());

        // On every open: settle what the art layer draws, refresh the web (a
        // gate is where the answer is asked for, and it can only ADD doors),
        // load the raid claim, and put the cursor on "you are here" (§6.2 —
        // the screen opens where you actually are).
        effect(() => {
            if (!this.map.isOpen()) {
                untracked(() => this.resetArt());
                return;
            }
            untracked(() => {
                this.beginArt();
                void this.progression.refresh();
                void this.loadRaidClaim();
                this.focusRequest.update(n => n + 1);
            });
        });
        // The painting settled while this open was still waiting on it.
        effect(() => {
            const status = this.art.status();
            if (status === 'ready' || status === 'missing') untracked(() => this.revealArt(true));
        });
        afterRenderEffect(() => {
            const list = this.list();
            const request = this.focusRequest();
            if (!list || request === this.focusServed) return;
            untracked(() => {
                this.focusServed = request;
                this.measure();
                const index = this.nodes().findIndex(node => node.current);
                list.moveTo(Math.max(0, index));
                list.focusCursor();
            });
        });

        // A scene handoff takes the map down (a party member started a run,
        // say): it must not float over the next scene. Seeded, like the Tab
        // menu's, so the first run of the effect is not mistaken for one.
        effect(() => {
            const key = this.scene()?.scene?.key;
            untracked(() => {
                if (key === this.lastSceneKey) return;
                this.lastSceneKey = key;
                if (this.map.isOpen()) this.map.close(undefined);
            });
        });

        for (const [action, button] of Object.entries(PAD_BUTTONS)) {
            this.gamepad.registerAction(action, { gamepad: { buttons: [button] } });
        }
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || !this.ownsInput()) return;
                switch (event.action) {
                    case PAD.UP:
                        this.go('up');
                        break;
                    case PAD.DOWN:
                        this.go('down');
                        break;
                    case PAD.LEFT:
                        this.go('left');
                        break;
                    case PAD.RIGHT:
                        this.go('right');
                        break;
                    case PAD.FIRST:
                        this.edge(-1);
                        break;
                    case PAD.LAST:
                        this.edge(1);
                        break;
                    case PAD.CONFIRM:
                        this.activateCursor();
                        break;
                    case PAD.BACK:
                        this.close();
                        break;
                }
            });
        // PgUp/PgDn and LT/RT turn the road's list while the map owns input,
        // whether or not focus has reached a node yet (`PageOwnerService`).
        const unpage = inject(PageOwnerService).holdOverlay({
            element: this.host.nativeElement,
            live: () => this.ownsInput(),
        });

        this.destroyRef.onDestroy(() => {
            clearTimeout(this.artTimer);
            unpage();
            for (const action of Object.keys(PAD_BUTTONS)) this.gamepad.unregisterAction(action);
            if (this.map.isOpen()) this.map.close(undefined);
        });
    }

    /**
     * An open starts in `loading` unless the painting has already settled
     * (the usual case: the square preloaded it), and waits at most
     * `worldMapArtWaitMs` for it before opening on the placeholder.
     */
    private beginArt(): void {
        this.resetArt();
        this.art.ensureLoaded();
        if (this.art.status() === 'loading') {
            this.artTimer = setTimeout(() => this.revealArt(true), BALANCE.worldMapArtWaitMs);
        } else {
            this.revealArt(false);
        }
    }

    /** Once per open: freeze what has decoded, and show the map. */
    private revealArt(fade: boolean): void {
        if (!this.map.isOpen() || this.artView() !== 'loading') return;
        clearTimeout(this.artTimer);
        const shown = this.art.snapshot();
        this.artShown.set(shown);
        this.revealFade.set(fade);
        this.artView.set(shown[WORLD_MAP_ART.backdrop] ? 'ready' : 'fallback');
    }

    private resetArt(): void {
        clearTimeout(this.artTimer);
        this.artView.set('loading');
        this.revealFade.set(false);
    }

    private measure(): void {
        const element = this.host.nativeElement;
        const w = element.clientWidth;
        const h = element.clientHeight;
        // Closed (display: none) measures 0 — keep the last real box.
        if (w > 0 && h > 0) {
            this.boxW.set(w);
            this.boxH.set(h);
            // Layout px against rendered px: the wrapper's transform is the
            // only thing between them, so this IS --ui-scale — read off the
            // box rather than parsed back out of a custom property.
            const rect = element.getBoundingClientRect();
            if (rect.width > 0) this.uiScale.set(rect.width / w);
            const view = element.ownerDocument.defaultView;
            if (view) {
                const below = view.innerHeight - rect.bottom;
                const beside = view.innerWidth - rect.right;
                // The pill is ~120 real px wide; a box that stops further
                // than that from the right edge never shares a corner with it.
                this.pillOwed.set(
                    beside > 120 ? 0 : Math.max(0, WORLD_MAP.pillClearance - below),
                );
            }
        }
    }

    /**
     * Is this press ours? Only while the map is up, and never while a dialog
     * is — the region panel owns every key while it is open (§6.2), and for
     * one macrotask after it closes (see `openPanel`).
     */
    private ownsInput(): boolean {
        return this.map.isOpen() && !this.panelOpen() && !this.dialogs.hasOpenDialogs();
    }

    /**
     * The keyboard: every arrow (and the walker's WASD) moves to the nearest
     * node that way on screen, Tab/Shift+Tab step along the road, Home/End
     * jump to its ends, Enter/Space open the node under the cursor, Escape
     * goes back to the square.
     *
     * Home/End usually never arrive here — the cursor list handles them on a
     * focused row and stops the event; the arrows it passes (`pass-all`).
     * Tab at either end of the road is not ours either: it leaves the road
     * the browser's way, to the close button, so the road never traps focus.
     * Every key this handles is prevented, which
     * also keeps the Tab menu (which skips a prevented Escape) from hearing
     * the same Escape as "open the menu", and Phaser (listening on window,
     * and skipping a prevented event) from hearing Enter as "open the gate",
     * the moment the map is gone.
     */
    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        if (!this.ownsInput()) return;
        const target = event.target as HTMLElement | null;
        if (target && (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable)) {
            return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const direction = KEY_DIRECTION[event.key];
        if (direction !== undefined) {
            this.go(direction);
        } else if (event.key === 'Tab') {
            if (!this.alongRoad(event.shiftKey ? -1 : 1)) return;
        } else if (event.key === 'Home' || event.key === 'End') {
            this.edge(event.key === 'Home' ? -1 : 1);
        } else if (event.key === 'Enter' || event.key === ' ') {
            // Prevented below, so a focused node's native click never
            // doubles this; the close button keeps its own activation.
            if (target?.closest('.close')) return;
            this.activateCursor();
        } else if (event.key === 'Escape') {
            this.close();
        } else {
            return;
        }
        event.preventDefault();
    }

    /** An arrow: the nearest node that way on screen, or nowhere (no wrap). */
    private go(direction: NavDirection): void {
        const list = this.list();
        if (!list) return;
        // Focus left the road (a tap on the close button, a click on the
        // scrim's edge): the first press ENTERS it at the cursor rather than
        // stepping past it — the home editor's rule.
        if (!list.holdsFocus()) {
            list.focusCursor();
            return;
        }
        const next = nearestInDirection(
            this.nodes().map(node => node.def),
            list.cursor(),
            direction,
        );
        if (next !== null) list.stepTo(next);
    }

    /**
     * Tab: one node along the road. False — and the press left to the
     * browser — when focus is not on the road or the road ends that way.
     */
    private alongRoad(delta: -1 | 1): boolean {
        const list = this.list();
        if (!list?.holdsFocus()) return false;
        const next = list.cursor() + delta;
        if (next < 0 || next >= this.nodes().length) return false;
        list.moveCursor(delta);
        return true;
    }

    private edge(direction: -1 | 1): void {
        const list = this.list();
        if (!list) return;
        if (!list.holdsFocus()) list.focusCursor();
        list.toEdge(direction);
    }

    private activateCursor(): void {
        // No node is drawn yet, so Enter has nothing it could mean.
        if (this.artView() === 'loading') return;
        const node = this.focused();
        if (node) this.activate(node);
    }

    /**
     * One activation path for every node: tap, click, Enter and pad A. It
     * only ever OPENS something — a region's list, or the Pit's or the
     * Raid's info pane — and never enters a run by itself.
     */
    protected activate(node: WorldMapNodeView): void {
        if (!this.ownsInput()) return;
        if (node.def.kind === 'pit' || node.def.kind === 'raid') {
            this.openPanel(node, { entry: node.def.kind });
            return;
        }
        this.openPanel(node, { regionId: node.id });
    }

    /**
     * The second level (§7): the gate's list scoped to this region — or,
     * for the Pit and the Raid, their info pane — docked on the side AWAY
     * from the node so the node stays in view.
     *
     * `panelOpen` drops a macrotask AFTER the dialog closes, not with it.
     * The press that closes the panel (B, Escape) is still being dispatched
     * when the dialog count falls to zero — the dialog bridge and the CDK
     * both answer before this component's own listeners do — and without
     * the lag that same press would reach here too and close the map
     * behind the panel it just closed.
     */
    private openPanel(node: WorldMapNodeView, data: DungeonSelectDialogData): void {
        this.soundFx.play('menuConfirm', { volume: UI_SFX_VOLUME.menuNav });
        this.panelOpen.set(true);
        const dockRight = node.def.x < WORLD_MAP.stageW / 2;
        const ref = this.dialogs.open<DungeonSelectDialogComponent, DungeonSelectDialogData>(
            DungeonSelectDialogComponent,
            {
                data,
                panelClass: dockRight ? 'pmd-dialog-pane--dock-right' : 'pmd-dialog-pane--dock-left',
            },
        );
        ref.closed.subscribe(result => {
            const def = result as DungeonDef | undefined;
            if (def) {
                this.panelOpen.set(false);
                this.finish(def);
                return;
            }
            setTimeout(() => this.panelOpen.set(false));
        });
    }

    /** Back to the square with nothing chosen. */
    protected close(): void {
        if (!this.map.isOpen()) return;
        this.soundFx.play('menuCancel', { volume: UI_SFX_VOLUME.menuNav });
        this.map.close(undefined);
    }

    private finish(def: DungeonDef): void {
        this.map.close(def);
    }

    private async loadRaidClaim(): Promise<void> {
        try {
            const week = await this.raidSchedule.resolve();
            this.raidClaimed.set(await this.save.hasClaimedRaid(week.weekKey));
        } catch {
            /* the node still shows; it just cannot say "claimed" */
        }
    }

    private t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
