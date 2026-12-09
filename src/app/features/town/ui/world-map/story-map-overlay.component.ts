import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { RegionIconComponent } from '../../../../shared/components/region-icon/region-icon.component';
import {
    WORLD_MAP,
    WORLD_MAP_ART,
    WORLD_MAP_NODES,
    getWorldMapNode,
    worldMapEdges,
    worldMapFit,
    worldMapRoadCurve,
} from '../../../../shared/config/town/world-map.config';
import { onReducedMotionChange, prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import {
    STORY_MAP_TITLE_KEYS,
    resolveStoryMap,
    storyMapPlaceKey,
    storyMapSummary,
    type StoryMapPlace,
    type StoryMapView,
} from '../../lib/story-map/story-map';
import { StoryMapService } from '../../services/story-map.service';
import { WorldMapArtService } from '../../services/world-map-art.service';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';

/**
 * How much of the design box the map's sheet may take. The parchment sits at
 * the top and the story box keeps the bottom: at 0.46 of the height the frame
 * (title plate and border included) ends near 58% of the screen, above a
 * three-line box on a desktop (measured at 1280x720 and 1920x1080, 2026-11-29).
 */
const FRAME_SHARE = { w: 0.7, h: 0.46 } as const;
/** The fade a map leaves on (ms); reduced motion leaves at once. */
const LEAVE_MS = 260;

let routeMaskIds = 0;

/**
 * A cutscene's map (`story-map.ts`): the world map's painting, roads and
 * region emblems (doc 41's art, `WorldMapArtService`), on a parchment over
 * the scene, with the view's marks on it. The story box stays on top (it is
 * a dialog pane, above the HUD overlay this sits in), so the dialogue goes
 * on over the map, and the map neither takes focus nor any input: the box
 * is still what Enter, Space, the pad's A and a tap advance, and skipping
 * the scene takes the map with it.
 *
 * Design space (inside `.overlay-wrapper`): authored on the 1920x1080 stage
 * and fitted to the design box with `worldMapFit`, leaving the bottom of
 * the screen to the box. Text is a design-space font size times
 * `--ui-font-scale`. Labels and pins sit in an unscaled layer over the
 * fitted stage, so a name never shrinks with the map.
 *
 * Motion: the parchment unrolls downward as it comes up, the route draws
 * itself, gray spreads or pulls back; under reduced motion each mark is
 * simply in its final state, and the map comes and goes without a fade.
 *
 * Every mark is also in words: the summary line is announced politely as a
 * map comes up or changes (WCAG 1.1.1), and the art itself is aria-hidden.
 */
@Component({
    selector: 'app-story-map-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RegionIconComponent],
    host: {
        '[class.still]': 'still()',
        '[style.--story-map-fit]': 'fit()',
    },
    template: `
        @if (shown(); as view) {
        <div class="frame" aria-hidden="true" [class.leaving]="leaving()" [attr.data-story-map]="view.id">
            <div class="title-plate">{{ t(titleKey(view)) }}</div>
            <div class="map-area" [style.width.px]="stageW()" [style.height.px]="stageH()">
                <div class="sheet">
                    <div class="stage">
                        @if (backdropUrl(); as backdrop) {
                        <img class="backdrop" [src]="backdrop" alt="" />
                        } @else {
                        <div class="placeholder-sea"></div>
                        }
                        <svg class="ink" [attr.viewBox]="'0 0 ' + stage.stageW + ' ' + stage.stageH" [attr.width]="stage.stageW" [attr.height]="stage.stageH">
                            @if (!backdropUrl()) {
                            <g class="land">
                                @for (blob of landBlobs; track blob.id) {
                                <circle [attr.cx]="blob.x" [attr.cy]="blob.y" r="150" />
                                }
                            </g>
                            }
                            @for (road of roads; track road.id) {
                            <path class="road" [attr.d]="road.d" />
                            }
                            @if (resolved().route; as route) {
                            <mask [attr.id]="maskId" maskUnits="userSpaceOnUse" x="0" y="0" [attr.width]="stage.stageW" [attr.height]="stage.stageH">
                                <!-- Keyed on the path, so a new route draws itself again and the same one stays drawn. -->
                                @for (d of [route]; track d) {
                                <path class="route-reveal" [attr.d]="d" pathLength="1" />
                                }
                            </mask>
                            <path class="route route-under" [attr.d]="route" />
                            <path class="route" data-route [attr.d]="route" [attr.mask]="'url(#' + maskId + ')'" />
                            }
                        </svg>
                        @for (patch of resolved().gray; track patch.id + patch.motion) {
                        <div
                            [class]="'gray gray-' + patch.motion"
                            [attr.data-gray]="patch.motion + ':' + patch.id"
                            [style.left.px]="patch.x"
                            [style.top.px]="patch.y"
                            [style.width.px]="patch.r * 2"
                            [style.height.px]="patch.r * 2"></div>
                        }
                        <div class="square" [style.left.px]="stage.squareAnchor.x" [style.top.px]="stage.squareAnchor.y"></div>
                        @for (node of emblems; track node.id) {
                        <span class="emblem" [class.lit]="isLit(node.id)" [style.left.px]="node.x" [style.top.px]="node.y">
                            <app-region-icon [region]="node.emblemKey" [size]="48" />
                        </span>
                        }
                    </div>
                </div>
                <!-- Unscaled: names and pins keep their size whatever the fit. -->
                <div class="marks">
                    @for (ring of resolved().highlights; track ring.id) {
                    <span class="ring" [attr.data-highlight]="ring.id" [style.left.px]="ring.x * fit()" [style.top.px]="ring.y * fit()"></span>
                    }
                    @for (pin of resolved().pins; track pin.id + pin.kind) {
                    <span [class]="'pin pin-' + pin.kind" [attr.data-pin]="pin.kind + ':' + pin.id" [style.left.px]="pin.x * fit()" [style.top.px]="pin.y * fit()">
                        @if (pin.kind === 'unknown') {
                        ?
                        }
                    </span>
                    }
                    @for (label of labels(); track label.id) {
                    <span class="name" [style.left.px]="label.x * fit()" [style.top.px]="label.y * fit()">{{ label.text }}</span>
                    }
                </div>
                @if (resolved().closeUp; as closeUp) {
                @if (!closeUpFailed().has(closeUp.painting)) {
                <figure class="close-up" [attr.data-close-up]="closeUp.place">
                    <img [src]="paintingUrl(closeUp.painting)" alt="" (error)="markCloseUpFailed(closeUp.painting)" />
                    <figcaption>{{ placeName(closeUp.place) }}</figcaption>
                </figure>
                }
                }
            </div>
        </div>
        }
        <p class="sr-only" aria-live="polite" data-story-map-summary>{{ summary() }}</p>
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                --parchment: #e9d6a8;
                --parchment-edge: #b98d55;
                --ink: #5a3a1c;
                --ink-red: #a8322a;
            }

            .frame {
                position: absolute;
                left: 50%;
                top: 3%;
                transform: translateX(-50%);
                box-sizing: border-box;
                padding: 18px 18px 22px;
                background: var(--parchment);
                border: 6px solid var(--parchment-edge);
                border-radius: 10px;
                box-shadow:
                    0 0 0 4px var(--ink),
                    0 18px 40px rgba(0, 0, 0, 0.55),
                    inset 0 0 60px rgba(120, 80, 30, 0.35);
                display: flex;
                flex-direction: column;
                align-items: center;
                animation: story-map-unroll 480ms ease-out both;
            }

            .frame.leaving {
                animation: story-map-leave ${LEAVE_MS}ms ease-in both;
            }

            @keyframes story-map-unroll {
                from {
                    clip-path: inset(0 0 100% 0);
                    opacity: 0.4;
                }
                to {
                    clip-path: inset(0 0 0 0);
                    opacity: 1;
                }
            }

            @keyframes story-map-leave {
                from {
                    opacity: 1;
                }
                to {
                    opacity: 0;
                }
            }

            .title-plate {
                margin: 0 0 10px;
                padding: 4px 22px;
                color: var(--ink);
                font-size: calc(13px * var(--ui-font-scale, 3));
                line-height: 0.9;
                border-bottom: 3px solid var(--parchment-edge);
                white-space: nowrap;
            }

            .map-area {
                position: relative;
            }

            .sheet {
                position: absolute;
                inset: 0;
                overflow: hidden;
                outline: 3px solid var(--ink);
            }

            .stage {
                position: absolute;
                left: 0;
                top: 0;
                width: 1920px;
                height: 1080px;
                transform-origin: 0 0;
                transform: scale(var(--story-map-fit, 0.6));
                background: #b9a679;
            }

            .backdrop {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                /* The painting, aged to the parchment it is drawn on. */
                filter: sepia(0.35) saturate(0.85);
            }

            .placeholder-sea {
                position: absolute;
                inset: 0;
                background: #9fb0a0;
            }

            .ink {
                position: absolute;
                left: 0;
                top: 0;
            }

            .land circle {
                fill: #cdb47e;
            }

            .road {
                fill: none;
                stroke: var(--ink);
                stroke-opacity: 0.45;
                stroke-width: 9;
                stroke-dasharray: 9 18;
            }

            /* Alakazam's hand: a dotted red line, drawn from its start to its end. */
            .route {
                fill: none;
                stroke: var(--ink-red);
                stroke-width: 18;
                stroke-linecap: round;
                stroke-dasharray: 2 30;
            }

            .route-under {
                stroke: #fff4d6;
                stroke-width: 30;
                stroke-opacity: 0.35;
                stroke-dasharray: none;
            }

            .route-reveal {
                fill: none;
                stroke: #fff;
                stroke-width: 60;
                stroke-dasharray: 1;
                stroke-dashoffset: 1;
                animation: story-map-draw 1600ms ease-in-out 420ms forwards;
            }

            @keyframes story-map-draw {
                to {
                    stroke-dashoffset: 0;
                }
            }

            /* The quiet: the painting under it loses its color. */
            .gray {
                position: absolute;
                transform: translate(-50%, -50%);
                border-radius: 50%;
                background: radial-gradient(circle, rgba(128, 128, 134, 0.75) 0 48%, rgba(128, 128, 134, 0) 70%);
                -webkit-backdrop-filter: grayscale(1);
                backdrop-filter: grayscale(1);
                -webkit-mask-image: radial-gradient(circle, #000 0 52%, transparent 70%);
                mask-image: radial-gradient(circle, #000 0 52%, transparent 70%);
            }

            .gray-spread {
                animation: story-map-spread 1800ms ease-out 300ms both;
            }

            .gray-recede {
                animation: story-map-recede 1800ms ease-in-out 400ms both;
            }

            @keyframes story-map-spread {
                from {
                    transform: translate(-50%, -50%) scale(0.25);
                    opacity: 0;
                }
                to {
                    transform: translate(-50%, -50%) scale(1);
                    opacity: 1;
                }
            }

            @keyframes story-map-recede {
                from {
                    transform: translate(-50%, -50%) scale(1);
                    opacity: 1;
                }
                to {
                    transform: translate(-50%, -50%) scale(0.2);
                    opacity: 0;
                }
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

            .emblem {
                position: absolute;
                transform: translate(-50%, -50%);
                display: grid;
                place-items: center;
                width: 84px;
                height: 84px;
                border-radius: 50%;
                background: rgba(233, 214, 168, 0.85);
                border: 6px solid var(--ink);
            }

            .emblem.lit {
                border-color: var(--pmd-gold, #e8b848);
            }

            .marks {
                position: absolute;
                inset: 0;
            }

            .ring {
                position: absolute;
                width: calc(130px * var(--story-map-fit, 0.6));
                height: calc(130px * var(--story-map-fit, 0.6));
                transform: translate(-50%, -50%);
                border-radius: 50%;
                border: 6px solid var(--pmd-gold, #e8b848);
                box-shadow: 0 0 0 3px var(--ink);
                animation: story-map-pulse 1400ms ease-in-out infinite alternate;
            }

            @keyframes story-map-pulse {
                from {
                    transform: translate(-50%, -50%) scale(1);
                }
                to {
                    transform: translate(-50%, -50%) scale(1.12);
                }
            }

            .pin {
                position: absolute;
                display: grid;
                place-items: center;
                color: var(--ink);
                font-size: calc(10px * var(--ui-font-scale, 3));
                line-height: 1;
            }

            /* Where the team is: a gold flag on a pole. */
            .pin-here {
                width: 36px;
                height: 54px;
                transform: translate(-10%, -120%);
                background: linear-gradient(var(--ink), var(--ink)) 0 0 / 5px 100% no-repeat;
            }

            .pin-here::after {
                content: '';
                position: absolute;
                left: 5px;
                top: 0;
                width: 30px;
                height: 22px;
                background: var(--pmd-gold, #e8b848);
                border: 3px solid var(--ink);
                clip-path: polygon(0 0, 100% 50%, 0 100%);
            }

            /* Where it is going: a red pin with a point. */
            .pin-goal {
                width: 30px;
                height: 30px;
                transform: translate(-50%, -150%) rotate(45deg);
                background: var(--ink-red);
                border: 4px solid var(--ink);
                border-radius: 50% 50% 0 50%;
            }

            /* The blank corner: a question mark nobody has answered. */
            .pin-unknown {
                width: 58px;
                height: 58px;
                transform: translate(-50%, -50%);
                background: var(--parchment);
                border: 5px dashed var(--ink);
                border-radius: 50%;
                animation: story-map-pulse 1400ms ease-in-out infinite alternate;
            }

            .name {
                position: absolute;
                transform: translate(-50%, 42px);
                padding: 2px 10px;
                background: rgba(233, 214, 168, 0.95);
                border: 3px solid var(--ink);
                border-radius: 4px;
                color: var(--ink);
                font-size: calc(8px * var(--ui-font-scale, 3));
                line-height: 1;
                white-space: nowrap;
            }

            .close-up {
                position: absolute;
                /* The top corner: the story box covers the bottom of the screen. */
                right: -36px;
                top: -54px;
                width: 34%;
                margin: 0;
                padding: 8px 8px 4px;
                background: var(--parchment);
                border: 5px solid var(--ink);
                box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);
                transform: rotate(2deg);
                animation: story-map-pin-in 420ms ease-out 500ms both;
            }

            .close-up img {
                display: block;
                width: 100%;
                aspect-ratio: 16 / 9;
                object-fit: cover;
                image-rendering: pixelated;
            }

            .close-up figcaption {
                padding-top: 4px;
                text-align: center;
                color: var(--ink);
                font-size: calc(8px * var(--ui-font-scale, 3));
                line-height: 1;
            }

            @keyframes story-map-pin-in {
                from {
                    opacity: 0;
                    transform: rotate(2deg) translateY(-24px);
                }
                to {
                    opacity: 1;
                    transform: rotate(2deg);
                }
            }

            /* Reduced motion: every mark in its final state, nothing moves. */
            :host(.still) .frame,
            :host(.still) .frame.leaving,
            :host(.still) .ring,
            :host(.still) .pin-unknown,
            :host(.still) .gray-spread,
            :host(.still) .close-up {
                animation: none;
            }

            :host(.still) .route-reveal {
                animation: none;
                stroke-dashoffset: 0;
            }

            :host(.still) .gray-recede {
                animation: none;
                opacity: 0;
            }
        `,
    ],
})
export class StoryMapOverlayComponent {
    private readonly maps = inject(StoryMapService);
    private readonly art = inject(WorldMapArtService);
    private readonly assets = inject(AssetService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly stage = WORLD_MAP;
    protected readonly maskId = `story-map-route-${++routeMaskIds}`;

    /** What is drawn: the service's view, held on through the fade it leaves on. */
    protected readonly shown = signal<StoryMapView | null>(null);
    protected readonly leaving = signal(false);
    protected readonly still = signal(prefersReducedMotion());
    private readonly boxW = signal<number>(WORLD_MAP.stageW);
    private readonly boxH = signal<number>(WORLD_MAP.stageH);
    protected readonly closeUpFailed = signal<ReadonlySet<string>>(new Set());

    /** The stage's scale inside the parchment. */
    protected readonly fit = computed(() => worldMapFit(this.boxW() * FRAME_SHARE.w, this.boxH() * FRAME_SHARE.h));
    protected readonly stageW = computed(() => Math.round(WORLD_MAP.stageW * this.fit()));
    protected readonly stageH = computed(() => Math.round(WORLD_MAP.stageH * this.fit()));

    protected readonly resolved = computed(() => {
        const view = this.shown();
        return view ? resolveStoryMap(view) : resolveStoryMap({ id: 'none', title: 'alakazam' });
    });

    protected readonly labels = computed(() => {
        const view = this.shown();
        if (!view) return [];
        const named = [...(view.highlight ?? []), ...(view.pins ?? []).map(pin => pin.at)];
        return this.resolved()
            .highlights.concat(this.resolved().pins)
            .filter((point, i, all) => all.findIndex(other => other.id === point.id) === i && named.includes(point.id))
            .map(point => ({ id: point.id, x: point.x, y: point.y, text: this.placeName(point.id) }));
    });

    protected readonly summary = computed(() => {
        const view = this.shown();
        if (!view || this.leaving()) return '';
        return storyMapSummary(view, {
            name: place => this.placeName(place),
            title: title => this.t(STORY_MAP_TITLE_KEYS[title]),
            list: names => this.list(names),
        })
            .map(sentence => this.t(sentence.key, sentence.params))
            .join(' ');
    });

    protected readonly landBlobs = WORLD_MAP_NODES.filter(node => node.kind === 'region');
    protected readonly emblems = WORLD_MAP_NODES.filter(node => node.kind === 'region');
    protected readonly roads = [
        { id: 'home', d: worldMapRoadCurve(WORLD_MAP.squareAnchor, getWorldMapNode('the-hometown-wilds')!) },
        ...worldMapEdges().flatMap(edge => {
            const from = getWorldMapNode(edge.from);
            const to = getWorldMapNode(edge.to);
            return from && to ? [{ id: `${edge.from}>${edge.to}`, d: worldMapRoadCurve(from, to) }] : [];
        }),
    ];

    constructor() {
        const destroyRef = inject(DestroyRef);
        let leaveTimer: ReturnType<typeof setTimeout> | null = null;
        const clearLeave = () => {
            if (leaveTimer !== null) clearTimeout(leaveTimer);
            leaveTimer = null;
        };
        effect(() => {
            const next = this.maps.view();
            untracked(() => {
                if (next) {
                    clearLeave();
                    this.art.ensureLoaded();
                    this.still.set(prefersReducedMotion());
                    this.leaving.set(false);
                    this.shown.set(next);
                    return;
                }
                if (!this.shown() || leaveTimer !== null) return;
                if (prefersReducedMotion()) {
                    this.shown.set(null);
                    return;
                }
                this.leaving.set(true);
                leaveTimer = setTimeout(() => {
                    leaveTimer = null;
                    this.leaving.set(false);
                    this.shown.set(null);
                }, LEAVE_MS);
            });
        });
        const stopMotion = onReducedMotionChange(() => this.still.set(prefersReducedMotion()));

        const view = this.host.nativeElement.ownerDocument.defaultView;
        const Observer = view?.ResizeObserver;
        const observer = Observer
            ? new Observer(() => {
                  const element = this.host.nativeElement;
                  if (element.clientWidth > 0) this.boxW.set(element.clientWidth);
                  if (element.clientHeight > 0) this.boxH.set(element.clientHeight);
              })
            : null;
        observer?.observe(this.host.nativeElement);
        destroyRef.onDestroy(() => {
            clearLeave();
            stopMotion();
            observer?.disconnect();
        });
    }

    protected backdropUrl(): string | null {
        return this.art.url(WORLD_MAP_ART.backdrop);
    }

    protected paintingUrl(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    protected markCloseUpFailed(path: string): void {
        this.closeUpFailed.update(failed => new Set([...failed, path]));
    }

    protected isLit(id: string): boolean {
        const view = this.shown();
        return !!view && ((view.highlight ?? []) as readonly string[]).includes(id);
    }

    protected titleKey(view: StoryMapView): string {
        return STORY_MAP_TITLE_KEYS[view.title];
    }

    protected placeName(place: StoryMapPlace): string {
        return this.t(storyMapPlaceKey(place));
    }

    protected t(key: string, params?: Record<string, string>): string {
        return String(this.trans.instant(key, params));
    }

    private list(names: readonly string[]): string {
        const lang = documentLocale(this.host.nativeElement.ownerDocument);
        try {
            return new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(names);
        } catch {
            return names.join(', ');
        }
    }
}
