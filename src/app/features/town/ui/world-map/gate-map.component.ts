import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    afterRenderEffect,
    computed,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibProgressBarComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { WorldMapArtService, type WorldMapArtUrls } from '../../services/world-map-art.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pitName } from '../../../../shared/config/pit-config';
import { dungeonIdsInRegion, getRegion } from '../../../../shared/config/regions/regions.config';
import type { WorldMapNodeDef, WorldMapNodeState } from '../../../../shared/config/town/world-map.config';
import {
    WORLD_MAP,
    WORLD_MAP_ART,
    WORLD_MAP_MARKER,
    WORLD_MAP_NODES,
    WORLD_MAP_STRIPS,
    getWorldMapNode,
    worldMapCurrentRegion,
    worldMapEdges,
    worldMapFit,
    worldMapFurthestRegion,
    worldMapMarkerPlace,
    worldMapOffset,
    worldMapRegionState,
    worldMapRoadCurve,
} from '../../../../shared/config/town/world-map.config';
import { nearestInDirection, type NavDirection } from '../../../../shared/lib/input/nearest-in-direction';
import { onReducedMotionChange, prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { lockReasonLabel } from '../../../story/lib/progression/lock-reason-label';
import { WorldMapHereService } from '../../services/world-map-here.service';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { RegionIconComponent } from '../../../../shared/components/region-icon/region-icon.component';
import { StoryRouteLayerComponent } from './story-route-layer.component';
import type { StoryLayerView } from './story-layer';
import {
    requestCountsSpoken,
    type PlaceRequestCounts,
} from '../../../dungeon/ui/dialog/set-out-dialog/detail/place-requests';

/** Stage px per source px of the painting. */
const ART_SCALE = WORLD_MAP.stageW / WORLD_MAP.artW;

/** A region of the painting, in stage px. */
const onStage = (region: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }) => ({
    x: region.x * ART_SCALE,
    y: region.y * ART_SCALE,
    w: region.w * ART_SCALE,
    h: region.h * ART_SCALE,
});

/** One node of the map, resolved for the template. */
export interface GateMapNode {
    readonly id: string;
    readonly def: WorldMapNodeDef;
    /** The plate's short label (doc 41 §11 Q3). */
    readonly short: string;
    /** The full name: the accessible name's start. */
    readonly name: string;
    readonly state: WorldMapNodeState;
    /** "You are here" (§5): the arrow and its word point at it. */
    readonly current: boolean;
    /** The state in words, so it is never the marker's shape alone (1.4.1). */
    readonly status: string;
}

interface RoadView {
    readonly id: string;
    readonly d: string;
    readonly state: 'arrived' | 'shut' | 'next' | 'spur' | 'home';
}

/** The arrows: each points where it points on screen (doc 41 §6.1). */
const KEY_DIRECTION: Readonly<Record<string, NavDirection>> = {
    ArrowLeft: 'left',
    ArrowUp: 'up',
    ArrowRight: 'right',
    ArrowDown: 'down',
};

/** Frames per state in node-frame.png: locked, open, cleared (doc 41 §4.3). */
const FRAME_ROW: Readonly<Record<WorldMapNodeState, number>> = { shut: 0, open: 1, cleared: 2 };

/** Node hit boxes never shrink under WCAG 2.2's 24 px target (2.5.8). */
const MIN_HIT_PX = 24;

/**
 * The world map as the gate's Map view (doc 69 §9, decided 2026-11-03 after
 * the owner's playtest: "one surface"). The doc 41 painting, its roads and
 * its region nodes (each the animated `app-region-icon`), the story route
 * and its beacons, fitted into whatever box the gate gives it.
 *
 * It replaces the full-screen world map overlay and that overlay's own
 * dungeon dialog: the gate's list and detail ARE the second level now. So
 * this component only answers two things:
 *
 * - **`cursorChange`**: the node under the cursor (focus, an arrow, a mouse
 *   hover), and "you are here" when the map opens with no node from the
 *   gate. The gate's detail pane follows it, the way the list's cursor
 *   drives it. Selection, never activation.
 * - **`choose`**: a node activated (click, Enter, Space, pad A). The gate
 *   scopes its list to that region (or opens the Pit's, the Raid's or a
 *   seeded run's row).
 *
 * The cursor is CONTROLLED (`cursor` input): the gate owns which node is
 * selected, so switching views keeps it. Focus is never moved here: the
 * view toggle keeps focus, and Tab reaches the node under the cursor (the
 * roving tab stop) like any list.
 *
 * Keyboard and pad: the nodes are an `appPmdCursorList` in road order (the
 * DOM, Tab and screen-reader order), whose arrows go where they point on
 * screen (`nearestInDirection`); an arrow with nothing that way is left to
 * the dialog's walk, so Left from the westmost node reaches the rail rather
 * than trapping focus. Home/End are the road's ends.
 *
 * Art: one picture per open, as the overlay had it (owner 2026-10-13): a
 * dim panel with the loading line and bar (`aria-busy` on the host) while
 * the stage waits its frame and the painting decodes, then the painting (or
 * the CSS placeholder after `worldMapArtWaitMs`), frozen, so nothing swaps
 * in under the player's eyes. The node buttons are there from the first
 * frame, so the keyboard never waits on the art. Every fact the art draws is also in words: in each
 * node's accessible name and in the polite story summary line.
 */
@Component({
    selector: 'app-gate-map',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibProgressBarComponent, PmdCursorListDirective, PmdCursorRowDirective, RegionIconComponent, StoryRouteLayerComponent],
    host: {
        '[style.--map-fit]': 'fit()',
        '[class.still]': 'still()',
        '[attr.aria-busy]': "drawn() ? null : 'true'",
        '(keydown)': 'onKeydown($event)',
    },
    template: `
        @if (drawn(); as shown) {
        <div class="stage" aria-hidden="true" [style.transform]="stageTransform()">
            @if (shown[artKeys.backdrop]; as backdrop) {
            <img class="backdrop" [src]="backdrop" alt="" />
            } @else {
            <div class="placeholder-sky"></div>
            }
            @if (sky(); as sky) {
            <div
                class="sky"
                [style.left.px]="sky.x"
                [style.top.px]="sky.y"
                [style.width.px]="sky.w"
                [style.height.px]="sky.h"
                [style.--sky-sheet]="sky.sheet"
                [style.animation-duration]="sky.duration">
                @for (layer of sky.layers; track layer.row) {
                <div
                    class="clouds"
                    [style.width.px]="sky.w + layer.travel"
                    [style.left.px]="-layer.travel"
                    [style.background-position]="layer.position"
                    [style.background-size]="sky.sheetSize"
                    [style.--cloud-travel]="layer.travel + 'px'"
                    [style.animation-timing-function]="layer.steps"></div>
                }
            </div>
            }
            @if (sea(); as strip) {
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
            <svg class="roads" [attr.viewBox]="'0 0 ' + stage.stageW + ' ' + stage.stageH" [attr.width]="stage.stageW" [attr.height]="stage.stageH">
                @if (!shown[artKeys.backdrop]) {
                <g class="land">
                    @for (blob of landBlobs; track blob.id) {
                    <circle [attr.cx]="blob.x" [attr.cy]="blob.y" [attr.r]="blob.r" />
                    } @for (road of landRoads; track road.id) {
                    <path [attr.d]="road.d" />
                    }
                </g>
                }
                @for (road of roads(); track road.id) {
                <path [class]="'road road-' + road.state" [attr.d]="road.d" />
                }
                <!-- The next road's highlight: a bright dash running from the
                     arrived end to the shut one, over the same curve. Under
                     reduced motion the road itself is brighter instead. -->
                @if (!still()) {
                @for (road of roads(); track road.id) {
                @if (road.state === 'next') {
                <path class="road-highlight" pathLength="100" [attr.d]="road.d" />
                }
                }
                }
            </svg>
            <div class="square" [style.left.px]="stage.squareAnchor.x" [style.top.px]="stage.squareAnchor.y"></div>
            @for (node of nodes(); track node.id) {
            <div
                [class]="'marker marker-' + node.state"
                [class.scoped]="node.id === scope()"
                [class.framed]="!!frameUrl()"
                [attr.data-node]="node.id"
                [style.left.px]="node.def.x"
                [style.top.px]="node.def.y"
                [style.--frame-row]="frameRow(node)"
                [style.background-image]="frameUrl() ? 'url(' + frameUrl() + ')' : null">
                <span class="emblem"><app-region-icon [region]="node.def.emblemKey" [size]="48" /></span>
                @if (requests().get(node.id); as pins) {
                <!-- Requests here, story first: a gold "!" for a story quest,
                     a sheet for the board's and the taken ones. Shape and
                     glyph differ, not just colour (1.4.1); the node's name
                     says the same in words. -->
                <span class="pins">
                    @if (pins.story > 0) {
                    <span class="pin pin-story" data-pin="story">!{{ pins.story }}</span>
                    }
                    @if (pins.board + pins.taken > 0) {
                    <span class="pin pin-board" data-pin="board">▤{{ pins.board + pins.taken }}</span>
                    }
                </span>
                }
            </div>
            }
            @if (youAreHere(); as at) {
            <div class="here" [style.left.px]="at.x" [style.top.px]="at.y" [style.transform-origin]="at.origin" [style.transform]="at.turn" [attr.data-node]="at.id">
                @if (markerArt(); as art) {
                <span
                    class="party-marker"
                    [style.background-image]="'url(' + art.url + ')'"
                    [style.background-size]="art.sheet"
                    [style.--marker-travel]="art.travel"
                    [style.animation-duration]="art.duration"
                    [style.animation-timing-function]="art.steps"></span>
                } @else {
                <span class="arrow"></span>
                }
            </div>
            }
        </div>
        @if (story(); as view) {
        <app-story-route-layer [view]="view" [transform]="stageTransform()" [still]="still()" />
        }
        } @else {
        <div class="stage stage-loading" aria-hidden="true" [style.transform]="stageTransform()"></div>
        }
        <!-- The loading state, in real px over the panel: the scene curtain's
             line and lib-progress-bar. The status region stays mounted so the
             line is announced (politely) and its going is quiet. -->
        <div class="loading" role="status">
            @if (!drawn()) {
            <p class="loading-line">{{ t('world_map.loading') }}</p>
            @if (!still()) {
            <lib-progress-bar class="loading-bar" mode="indeterminate" [ariaLabel]="t('world_map.loading')" />
            }
            }
        </div>

        <!-- The marker's word, upright at the arrow's tail and under the name
             plates. Hidden from a screen reader: the node's own name says
             "You are here". -->
        @if (drawn() && youAreHere(); as at) {
        <span class="you" aria-hidden="true" [style.left.px]="at.wordX" [style.top.px]="at.wordY" [style.transform]="at.wordShift">{{
            t('world_map.you')
        }}</span>
        }

        <ul
            class="nodes"
            [appPmdCursorList]="nodes()"
            [pageSize]="nodes().length"
            arrowsOut="pass-all"
            #list="appPmdCursorList"
            [ariaLabel]="t('world_map.list', { total: nodes().length })">
            @for (slot of list.window(); track slot.item.id) { @let node = slot.item;
            <li
                [appPmdCursorRow]="slot"
                class="node-slot"
                [style.left.px]="chromeX(node)"
                [style.top.px]="chromeY(node)"
                [style.width.px]="hitPx()"
                [style.height.px]="hitPx()">
                <!-- Enabled when shut (doc 41 §5): a shut region still
                     scopes the list, where its rumour and reasons live. The
                     visible label is in the name (2.5.3). -->
                <button
                    type="button"
                    class="node"
                    [attr.data-node]="node.id"
                    [attr.aria-current]="node.current ? 'location' : null"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    (focus)="point(list, slot.index)"
                    (pointerenter)="hover($event, list, slot.index)"
                    (click)="activate(list, slot.index)">
                    <span class="node-label" [class.above]="node.def.label === 'above'" [class.quiet]="!labelShown(node, slot.active)">{{
                        node.short
                    }}</span
                    ><span class="sr-only">{{ accessibleDetail(node) }}</span>
                </button>
            </li>
            }
        </ul>
        <p class="sr-only" aria-live="polite" data-gate-map-summary>{{ story()?.summary ?? '' }}</p>
    `,
    styles: [
        `
            :host {
                position: relative;
                display: block;
                overflow: hidden;
                border-radius: 4px;
                background: #0b0d1a;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }

            .stage {
                position: absolute;
                left: 0;
                top: 0;
                width: 1920px;
                height: 1080px;
                transform-origin: 0 0;
                overflow: hidden;
                background: #1d3b5c;
            }

            .backdrop {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .stage-loading {
                background: #14263a;
            }

            .loading {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 8px;
                pointer-events: none;
            }

            .loading:empty {
                display: none;
            }

            .loading-line {
                margin: 0;
                padding: 2px 8px;
                background: rgba(8, 10, 20, 0.92);
                border-radius: 3px;
                font-size: 12px;
                line-height: 1.2;
            }

            /* The scene curtain's bar, at the panel's size. */
            .loading-bar {
                --lib-pb-color: var(--pmd-gold, #e8b848);
                --lib-pb-track: var(--pmd-panel-bg);
                width: min(160px, 60%);
                height: 6px;
                border: 1px solid var(--pmd-gold, #e8b848);
                border-radius: 0;
            }

            .placeholder-sky {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                height: 252px;
                background: linear-gradient(#2a3f73, rgba(29, 59, 92, 0));
            }

            .strip {
                position: absolute;
                image-rendering: pixelated;
                background-repeat: no-repeat;
                background-size: 100% auto;
                animation-name: gate-map-strip;
                animation-iteration-count: infinite;
            }

            @keyframes gate-map-strip {
                from {
                    background-position: 0 0;
                }
                to {
                    background-position: 0 var(--strip-travel);
                }
            }

            /* The sheet's first row is the open sky: the ground the clouds
               drift over, and the mask that keeps them off the land. */
            .sky {
                position: absolute;
                overflow: hidden;
                image-rendering: pixelated;
                background: var(--sky-sheet) 0 0 / 100% auto no-repeat;
                mask: var(--sky-sheet) 0 0 / 100% auto no-repeat;
            }

            /* Moved whole, by transform, so a cloud never changes shape. */
            .clouds {
                position: absolute;
                top: 0;
                height: 100%;
                background-image: var(--sky-sheet), var(--sky-sheet);
                background-repeat: no-repeat;
                animation-name: gate-map-drift;
                animation-duration: inherit;
                animation-iteration-count: infinite;
            }

            @keyframes gate-map-drift {
                to {
                    transform: translateX(var(--cloud-travel));
                }
            }

            .roads {
                position: absolute;
                left: 0;
                top: 0;
                shape-rendering: crispEdges;
            }

            .land circle {
                fill: #56733f;
            }

            .land path {
                fill: none;
                stroke: #56733f;
                stroke-width: 240;
                stroke-linecap: round;
            }

            /* Roads differ in dash as well as colour (1.4.1). */
            .road {
                fill: none;
                stroke-linecap: square;
                stroke-width: 18;
                stroke-dasharray: 18 18;
            }

            .road-arrived,
            .road-home,
            .road-next {
                stroke: var(--pmd-gold, #ffd76a);
            }

            .road-highlight {
                fill: none;
                stroke: #fffbe6;
                stroke-width: 18;
                /* On a path measured as 100: one dash, and a gap as long as
                   the road, so there is only ever one of it. */
                stroke-dasharray: 14 100;
                stroke-dashoffset: 14;
                animation: gate-map-next-road 2s linear infinite;
            }

            /* One whole dash-and-gap a lap, so the repeat has no seam. */
            @keyframes gate-map-next-road {
                to {
                    stroke-dashoffset: -100;
                }
            }

            .road-shut {
                stroke: #9aa0a6;
                stroke-opacity: 0.45;
                stroke-dasharray: 9 18;
            }

            .road-spur {
                stroke: #9aa0a6;
                stroke-width: 9;
                stroke-dasharray: 9 9;
            }

            .square {
                position: absolute;
                width: 60px;
                height: 48px;
                transform: translate(-50%, -50%);
                background: #c98b4f;
                border: 6px solid #6b3f22;
                clip-path: polygon(50% 0, 100% 40%, 100% 100%, 0 100%, 0 40%);
            }

            /* Node markers (doc 41 §5): state in SHAPE as well as colour. */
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

            .marker-shut::before {
                top: 24px;
                background: #6f737a;
                border: 6px solid #3f4247;
                border-radius: 42% 42% 12% 12%;
            }

            .marker-open::before,
            .marker-cleared::before {
                background: #6d4c2f;
                border: 12px solid #c8a050;
                border-radius: 50%;
            }

            .marker-cleared::after {
                content: '';
                position: absolute;
                top: -6px;
                left: 50%;
                width: 42px;
                height: 42px;
                transform: translateX(-50%);
                background: var(--pmd-gold, #ffd76a);
                clip-path: polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%);
            }

            .marker.framed::before,
            .marker.framed::after {
                display: none;
            }

            .marker.framed {
                background-repeat: no-repeat;
                background-size: 720px 120px;
                image-rendering: pixelated;
                background-position-x: calc(var(--frame-row) * -240px);
                animation: gate-map-idle 0.5s steps(1) infinite;
            }

            @keyframes gate-map-idle {
                50% {
                    background-position-x: calc(var(--frame-row) * -240px - 120px);
                }
            }

            /* The region the list is scoped to: a solid ring around it. */
            .marker.scoped {
                outline: 12px solid #fff;
                outline-offset: 6px;
                border-radius: 50%;
            }

            .emblem {
                position: relative;
                display: grid;
                place-items: center;
                width: 96px;
                height: 96px;
            }

            .emblem app-region-icon {
                transform: scale(2);
            }

            .marker-shut .emblem {
                filter: brightness(0) invert(0.45);
            }

            /* "You are here": one 72x96 frame, turned about the arrow's tip. */
            .here {
                position: absolute;
                width: 72px;
                height: 96px;
            }

            .party-marker {
                position: absolute;
                inset: 0;
                background-repeat: no-repeat;
                image-rendering: pixelated;
                animation-name: gate-map-marker;
                animation-iteration-count: infinite;
            }

            @keyframes gate-map-marker {
                from {
                    background-position: 0 0;
                }
                to {
                    background-position: var(--marker-travel) 0;
                }
            }

            /* The arrow in CSS, at the art's own size, until the art has
               loaded: the rim is on the box, the red on the clipped shape. */
            .arrow {
                position: absolute;
                inset: 0;
                filter: drop-shadow(3px 0 0 #f8f8e8) drop-shadow(-3px 0 0 #f8f8e8) drop-shadow(0 3px 0 #f8f8e8) drop-shadow(0 -3px 0 #f8f8e8);
            }

            .arrow::before {
                content: '';
                position: absolute;
                inset: 0;
                background: #f03848;
                clip-path: polygon(21px 6px, 51px 6px, 51px 51px, 69px 51px, 36px 87px, 3px 51px, 21px 51px);
            }

            /* Request pins, top left of the marker (the arrow never is). */
            /* Stage px: the map is fitted at about a third, so these are big. */
            .pins {
                position: absolute;
                left: -60px;
                top: -36px;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
            }

            .pin {
                padding: 4px 12px;
                border: 6px solid #3a230e;
                font-size: 48px;
                line-height: 1;
                white-space: nowrap;
            }

            .pin-story {
                border-radius: 30px;
                background: var(--pmd-gold, #ffd76a);
                color: #3a230e;
            }

            .pin-board {
                background: #e8e0c8;
                color: #2a2f45;
            }

            /* ── Chrome: real px over the fitted stage ── */

            .nodes {
                position: absolute;
                inset: 0;
                margin: 0;
                padding: 0;
                list-style: none;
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

            .node-slot.pmd-cursor-active .node {
                outline: 2px solid var(--pmd-gold-bright, #ffe082);
                outline-offset: 1px;
            }

            /* Label plates: white on an opaque panel, so the contrast is the
               plate's and not the painting's. */
            .node-label {
                position: absolute;
                left: 50%;
                top: calc(100% + 2px);
                transform: translateX(-50%);
                padding: 1px 5px;
                background: rgba(8, 10, 20, 0.92);
                border: 1px solid rgba(255, 255, 255, 0.6);
                border-radius: 3px;
                font-size: 10px;
                line-height: 1.2;
                white-space: nowrap;
                pointer-events: none;
                z-index: 1;
            }

            .node-label.above {
                top: auto;
                bottom: calc(100% + 2px);
            }

            .node-label.quiet {
                visibility: hidden;
            }

            /* 16px is the game font's own grid. Red on its own light rim
               (5.5:1), so the contrast is the rim's and not the painting's. */
            .you {
                position: absolute;
                color: #c8102e;
                font-size: 16px;
                font-weight: bold;
                line-height: 0.75;
                white-space: nowrap;
                -webkit-text-stroke: 3px #f8f8e8;
                paint-order: stroke fill;
                filter: drop-shadow(0 0 0.5px #393142);
                pointer-events: none;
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

            /* Reduced motion, from still() alone: the in-game setting wins over
               the OS in either direction, which a media query here would
               break. The sea, node idle and the party marker hold frame 0; the
               drifting clouds are not drawn (the painting has them, still);
               the next road is brighter in place of its traveling highlight. */
            :host(.still) .strip,
            :host(.still) .marker.framed,
            :host(.still) .party-marker {
                animation-name: none;
            }

            :host(.still) .road-next {
                stroke: #fffbe6;
            }
        `,
    ],
})
export class GateMapComponent {
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly art = inject(WorldMapArtService);
    private readonly here = inject(WorldMapHereService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** The story route, beacons and party flags (decoration; facts in words below). */
    readonly story = input<StoryLayerView | null>(null);
    /** The node the gate has selected (controlled); null puts it on "you are here", announced through `cursorChange`. */
    readonly cursor = input<string | null>(null);
    /** The region the gate's list is scoped to, ringed on the map. */
    readonly scope = input<string | null>(null);
    /** Whether the Pit, the Raid and the seeded runs are open (their nodes show then). */
    readonly specials = input(false);
    /** The seeded runs' status lines, for their nodes' names (doc 87 §4.4). */
    readonly seededStatus = input<{ readonly daily?: string; readonly weekly?: string }>({});
    /** The week's raid's name, for its node. */
    readonly raidName = input('');
    /** Region node → requests in its open places (the pins; said in each node's name too). */
    readonly requests = input<ReadonlyMap<string, PlaceRequestCounts>>(new Map());

    /** The node under the cursor changed (selection). */
    readonly cursorChange = output<string>();
    /** A node was activated. */
    readonly choose = output<string>();

    protected readonly stage = WORLD_MAP;
    protected readonly artKeys = WORLD_MAP_ART;

    private readonly list = viewChild(PmdCursorListDirective);

    // ─── fit ───

    private readonly boxW = signal(0);
    private readonly boxH = signal(0);
    protected readonly fit = computed(() => worldMapFit(this.boxW(), this.boxH()));
    private readonly offset = computed(() => worldMapOffset(this.boxW(), this.boxH()));
    protected readonly stageTransform = computed(() => {
        const { x, y } = this.offset();
        return `translate(${x}px, ${y}px) scale(${this.fit()})`;
    });
    protected readonly hitPx = computed(() => Math.max(MIN_HIT_PX, WORLD_MAP.hitBox * this.fit()));

    // ─── art: one picture per open ───

    private readonly waited = signal(false);
    private frozen: WorldMapArtUrls | null = null;

    /** What this open draws, or null while the painting is still decoding. */
    protected readonly artShown = computed<WorldMapArtUrls | null>(() => {
        const status = this.art.status();
        const settled = status === 'ready' || status === 'missing' || this.waited();
        if (!settled) return null;
        // Frozen at the first settle: a strip that decodes later waits for
        // the next open rather than popping in.
        this.frozen ??= this.art.snapshot();
        return this.frozen;
    });

    /**
     * The painted stage waits one frame after the map mounts (owner playtest
     * 2026-11-04: "the app becomes unresponsive" while it loaded). Pressing
     * Map then paints the panel, its loading line and the node buttons at
     * once, and the markers, icons and story route fill in on the next frame
     * instead of holding the press's frame hostage.
     */
    private readonly staged = signal(false);

    /** What the stage draws now, or null while it is loading (the loading state). */
    protected readonly drawn = computed<WorldMapArtUrls | null>(() => (this.staged() ? this.artShown() : null));

    /**
     * Reduced motion (the in-game setting or the OS), for every animation on
     * the map: the loading bar is left out (its line stays), and the `still`
     * class holds the rest.
     */
    protected readonly still = signal(prefersReducedMotion());

    protected readonly frameUrl = computed(() => this.drawn()?.[WORLD_MAP_ART.nodeFrame] ?? null);

    protected readonly sea = computed(() => {
        const strip = WORLD_MAP_STRIPS.sea;
        const url = this.drawn()?.[strip.file];
        if (!url) return null;
        return {
            ...onStage(strip),
            url,
            travel: `${-strip.h * ART_SCALE * strip.frames}px`,
            duration: `${strip.frames / strip.fps}s`,
            steps: `steps(${strip.frames})`,
        };
    });

    /**
     * The drifting clouds. Under reduced motion they are left out: at rest
     * they are the painting again, pixel for pixel, so the painting is the
     * still picture.
     */
    protected readonly sky = computed(() => {
        const drift = WORLD_MAP_STRIPS.sky;
        const url = this.drawn()?.[drift.file];
        if (!url || this.still()) return null;
        const box = onStage(drift);
        return {
            ...box,
            sheet: `url(${url})`,
            sheetSize: `${box.w}px`,
            duration: `${drift.loopSeconds}s`,
            layers: drift.periods.map((period, i) => {
                const travel = period * ART_SCALE;
                const y = -(i + 1) * box.h;
                // Two copies a loop apart. One step is one stage px.
                return { row: i + 1, travel, position: `0 ${y}px, ${travel}px ${y}px`, steps: `steps(${travel})` };
            }),
        };
    });

    /** The party marker's art, or null: the same arrow in CSS stands in its place. */
    protected readonly markerArt = computed(() => {
        const url = this.drawn()?.[WORLD_MAP_MARKER.file];
        if (!url) return null;
        const { w, h, frames, fps } = WORLD_MAP_MARKER;
        return {
            url,
            sheet: `${w * ART_SCALE * frames}px ${h * ART_SCALE}px`,
            travel: `${-w * ART_SCALE * frames}px`,
            duration: `${frames / fps}s`,
            steps: `steps(${frames})`,
        };
    });

    // ─── nodes ───

    /**
     * "You are here": the region the player last set out to, else the
     * furthest one (`worldMapCurrentRegion`), so a replay of an early
     * region is marked there.
     */
    private readonly currentRegion = computed(() => worldMapCurrentRegion(this.progress, this.here.region()));
    /** The head of the road, where the next road starts (doc 41 §4), wherever the player stands. */
    private readonly furthestRegion = computed(() => worldMapFurthestRegion(this.progress));

    /** Every node, in road order (the DOM, Tab and screen-reader order). */
    protected readonly nodes = computed<GateMapNode[]>(() => {
        const out: GateMapNode[] = [];
        for (const def of WORLD_MAP_NODES) {
            if (def.kind !== 'region') {
                if (!this.specials()) continue;
                out.push(this.specialNode(def));
                continue;
            }
            out.push(this.regionNode(def));
        }
        return out;
    });

    /**
     * The Pit, the Raid and the seeded runs (doc 87 §4.4): always open once
     * shown. A seeded node says where today's attempt or this week's best
     * stands (`seededStatus`), in its name as its row does.
     */
    private specialNode(def: WorldMapNodeDef): GateMapNode {
        const short: Record<Exclude<WorldMapNodeDef['kind'], 'region'>, string> = {
            pit: 'world_map.short.pit',
            raid: 'world_map.short.raid',
            daily: 'world_map.short.daily',
            weekly: 'world_map.short.weekly',
        };
        const kind = def.kind as Exclude<WorldMapNodeDef['kind'], 'region'>;
        const name =
            kind === 'pit'
                ? pitName(key => this.t(key))
                : kind === 'raid'
                  ? this.raidName()
                  : this.t(kind === 'daily' ? 'dungeon.seeded.name.daily' : 'dungeon.seeded.name.weekly');
        const status = kind === 'daily' || kind === 'weekly' ? (this.seededStatus()[kind] ?? '') : '';
        return { id: def.id, def, short: this.t(short[kind]), name, state: 'open', current: false, status };
    }

    private regionNode(def: WorldMapNodeDef): GateMapNode {
        const region = getRegion(def.id);
        const state = worldMapRegionState(def.id, dungeonIdsInRegion(def.id), this.progress);
        const current = def.id === this.currentRegion();
        const status =
            state === 'shut'
                ? lockReasonLabel(this.progression.whyRegionLocked(def.id), (key, params) => this.t(key, params))
                : current
                  ? this.t('world_map.state.current')
                  : state === 'cleared'
                    ? this.t('world_map.state.cleared')
                    : this.t('dungeon_select.region_band');
        return {
            id: def.id,
            def,
            short: region ? this.t(`${region.keyBase}.short`) : def.id,
            name: region ? this.t(`${region.keyBase}.name`) : def.id,
            state,
            current,
            status,
        };
    }

    /** The index the cursor should be on: the gate's node, else "you are here". */
    private readonly wantedIndex = computed(() => {
        const nodes = this.nodes();
        const id = this.cursor() ?? this.currentRegion();
        return Math.max(0, nodes.findIndex(node => node.id === id));
    });

    /** The arrow's frame on the stage and its word over it (`worldMapMarkerPlace`), on the current node. */
    protected readonly youAreHere = computed(() => {
        const node = this.nodes().find(candidate => candidate.current);
        if (!node) return null;
        const place = worldMapMarkerPlace(node.def, this.fit(), this.hitPx());
        const tip = { x: WORLD_MAP_MARKER.tip.x * ART_SCALE, y: WORLD_MAP_MARKER.tip.y * ART_SCALE };
        return {
            id: node.id,
            x: node.def.x + place.tip.x - tip.x,
            y: node.def.y + place.tip.y - tip.y,
            origin: `${tip.x}px ${tip.y}px`,
            turn: `rotate(${place.turn}deg)`,
            wordX: this.chromeX(node) + place.word.x * this.fit(),
            wordY: this.chromeY(node) + place.word.y * this.fit(),
            wordShift: place.word.shift,
        };
    });

    // ─── roads ───

    protected readonly roads = computed<RoadView[]>(() => {
        const furthest = this.furthestRegion();
        const out: RoadView[] = [];
        for (const node of this.nodes()) {
            if (node.def.kind === 'region' && node.id !== 'the-hometown-wilds') continue;
            out.push({ id: `home:${node.id}`, d: worldMapRoadCurve(WORLD_MAP.squareAnchor, node.def), state: 'home' });
        }
        for (const edge of worldMapEdges()) {
            const from = getWorldMapNode(edge.from);
            const to = getWorldMapNode(edge.to);
            if (!from || !to) continue;
            const state: RoadView['state'] = this.progress.isRegionArrived(edge.to)
                ? 'arrived'
                : edge.from === furthest
                  ? 'next'
                  : 'shut';
            out.push({ id: `${edge.from}>${edge.to}`, d: worldMapRoadCurve(from, to), state });
        }
        for (const node of this.nodes()) {
            const spur = node.def.spur;
            if (!spur) continue;
            out.push({
                id: `spur:${node.id}`,
                d: `M ${node.def.x} ${node.def.y} L ${node.def.x + spur[0]} ${node.def.y + spur[1]}`,
                state: 'spur',
            });
        }
        return out;
    });

    protected readonly landBlobs = WORLD_MAP_NODES.map(def => ({
        id: def.id,
        x: def.x,
        y: def.y,
        r: def.kind === 'region' ? 150 : 96,
    }));

    protected readonly landRoads = worldMapEdges().flatMap(edge => {
        const from = getWorldMapNode(edge.from);
        const to = getWorldMapNode(edge.to);
        return from && to ? [{ id: `${edge.from}>${edge.to}`, d: worldMapRoadCurve(from, to) }] : [];
    });

    constructor() {
        this.art.ensureLoaded();
        const timer = setTimeout(() => this.waited.set(true), BALANCE.worldMapArtWaitMs);
        let frame: number | null = null;
        const view0 = this.host.nativeElement.ownerDocument.defaultView;
        afterNextRender(() => {
            // After the first paint, not just the first render: rAF fires
            // before that frame paints, so wait one more for the stage.
            const raf = (cb: FrameRequestCallback): number => view0!.requestAnimationFrame(cb);
            if (typeof view0?.requestAnimationFrame !== 'function') {
                this.staged.set(true);
                return;
            }
            frame = raf(() => {
                frame = raf(() => {
                    frame = null;
                    this.staged.set(true);
                });
            });
        });
        const stopMotion = onReducedMotionChange(() => this.still.set(prefersReducedMotion()));

        const view = this.host.nativeElement.ownerDocument.defaultView;
        const Observer = view?.ResizeObserver;
        const observer = Observer
            ? new Observer(() => {
                  const element = this.host.nativeElement;
                  this.boxW.set(element.clientWidth);
                  this.boxH.set(element.clientHeight);
              })
            : null;
        observer?.observe(this.host.nativeElement);

        // Keep the list's cursor on the gate's node. Guarded on a change, so
        // it settles in one pass: moving the cursor re-renders, and the next
        // run finds them equal. `moveTo` is silent and never takes focus.
        // With no node from the gate the cursor sits on "you are here", and
        // that is announced as the selection, so the gate's detail is the
        // region the map rings rather than a guess of the gate's own.
        afterRenderEffect(() => {
            const list = this.list();
            const index = this.wantedIndex();
            if (!list) return;
            untracked(() => {
                if (list.cursor() !== index) list.moveTo(index);
                if (this.cursor() === null) this.emitCursor(index);
            });
        });

        inject(DestroyRef).onDestroy(() => {
            clearTimeout(timer);
            if (frame !== null) view0?.cancelAnimationFrame?.(frame);
            stopMotion();
            observer?.disconnect();
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected frameRow(node: GateMapNode): number {
        return FRAME_ROW[node.state];
    }

    protected chromeX(node: GateMapNode): number {
        return node.def.x * this.fit() + this.offset().x;
    }

    protected chromeY(node: GateMapNode): number {
        return node.def.y * this.fit() + this.offset().y;
    }

    /**
     * A plate shows for the node under the cursor, "you are here" and the
     * scoped region; the rest would collide at the gate's size, and each
     * one's name is in its button's accessible name all the same.
     */
    protected labelShown(node: GateMapNode, active: boolean): boolean {
        return active || node.current || node.id === this.scope() || this.fit() >= WORLD_MAP.labelFitFloor;
    }

    /** The hidden completion of a node's name: the visible plate is its start (2.5.3). */
    protected accessibleDetail(node: GateMapNode): string {
        const story = this.story()?.nodeFacts.get(node.id) ?? '';
        const spoken = requestCountsSpoken((key, params) => this.t(key, params), this.requests().get(node.id));
        const requests = spoken ? this.t('world_map.node_requests', { requests: spoken }) : '';
        // The story facts end their own sentences, so they go last.
        const details = [node.status, requests, story].filter(Boolean).join('. ');
        return this.t('world_map.node_name', { name: node.name, details });
    }

    /** Focus (Tab, a click) moved onto a node: select it, nothing else. */
    protected point(list: PmdCursorListDirective<GateMapNode>, index: number): void {
        list.pointTo(index);
        this.emitCursor(index);
    }

    /** A mouse hover selects; a touch does not (doc 29 §3.4), its tap activates. */
    protected hover(event: PointerEvent, list: PmdCursorListDirective<GateMapNode>, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.point(list, index);
    }

    protected activate(list: PmdCursorListDirective<GateMapNode>, index: number): void {
        list.pointTo(index);
        const node = this.nodes()[index];
        if (!node) return;
        this.emitCursor(index);
        this.choose.emit(node.id);
    }

    /**
     * Arrows go to the nearest node that way on screen. With nothing that
     * way the press is left alone, so the dialog's walk takes it (no trap).
     */
    protected onKeydown(event: KeyboardEvent): void {
        const direction = KEY_DIRECTION[event.key];
        const list = this.list();
        if (!(event.target as Element | null)?.closest?.('.nodes')) return;
        if (!direction || !list || event.altKey || event.ctrlKey || event.metaKey) return;
        const next = nearestInDirection(
            this.nodes().map(node => node.def),
            list.cursor(),
            direction,
        );
        if (next === null) return;
        event.preventDefault();
        event.stopPropagation();
        list.stepTo(next);
        this.emitCursor(next);
    }

    private emitCursor(index: number): void {
        const node = this.nodes()[index];
        if (node && node.id !== this.cursor()) this.cursorChange.emit(node.id);
    }
}
