import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { getRegion } from '../../config/regions/regions.config';
import { onReducedMotionChange, prefersReducedMotion } from '../../lib/motion/reduced-motion';
import { REGION_ICON_ART } from './region-icon.art';
import {
    REGION_ICON_SPECIAL_IDS,
    parseRuns,
    type RegionIconId,
    type RegionIconRect,
    type RegionIconSize,
} from './region-icon.types';

/** One colour of a layer, every run of it in a single path. */
export interface DrawnPath {
    readonly fill: string;
    readonly d: string;
}

interface DrawnLayer {
    readonly name: string;
    readonly rects: readonly RegionIconRect[];
    /** What the template draws: one `<path>` per colour, not one `<rect>` per run. */
    readonly paths: readonly DrawnPath[];
}

/**
 * A layer's runs as one path per colour. Each run is a 1-unit-tall box
 * (`M x y h w v 1 h -w z`), so the picture is cell for cell the one the
 * rects drew, under the same `crispEdges`.
 *
 * Why (the gate's Map view, owner playtest 2026-11-04: "the app becomes
 * unresponsive"): a `<rect>` per run was ~115 elements an icon, four bound
 * attributes each. The map draws a dozen icons at once, so opening it
 * created 2,332 SVG elements in one frame, the bulk of that frame's work.
 * As paths it is a handful per icon.
 */
export function runsToPaths(rects: readonly RegionIconRect[]): DrawnPath[] {
    const byFill = new Map<string, string[]>();
    for (const r of rects) {
        let parts = byFill.get(r.fill);
        if (!parts) byFill.set(r.fill, (parts = []));
        parts.push(`M${r.x} ${r.y}h${r.w}v1h-${r.w}z`);
    }
    return [...byFill].map(([fill, parts]) => ({ fill, d: parts.join('') }));
}

/** Parsed once per icon: every instance of an icon shares its rects and paths. */
const drawn = new Map<RegionIconId, readonly DrawnLayer[]>();
export function regionIconLayers(id: RegionIconId): readonly DrawnLayer[] {
    let layers = drawn.get(id);
    if (!layers) {
        const art = REGION_ICON_ART[id];
        layers = art.layers.map(layer => {
            const rects = parseRuns(layer.runs, art.palette);
            return { name: layer.name, rects, paths: runsToPaths(rects) };
        });
        drawn.set(id, layers);
    }
    return layers;
}

/** The i18n key naming a non-region icon; a region is named by its own `keyBase`. */
const SPECIAL_NAME_KEYS: Readonly<Record<(typeof REGION_ICON_SPECIAL_IDS)[number], string>> = {
    pit: 'story.regionIcon.pit',
    raid: 'story.regionIcon.raid',
    daily: 'story.regionIcon.daily',
    weekly: 'story.regionIcon.weekly',
    camp: 'story.regionIcon.camp',
};

function isSpecialIcon(id: RegionIconId): id is (typeof REGION_ICON_SPECIAL_IDS)[number] {
    return (REGION_ICON_SPECIAL_IDS as readonly string[]).includes(id);
}

/**
 * One region's icon (doc 69 §8.2, ticket F5): a small animated pixel-art
 * picture, inline SVG on a 32-unit grid with `shape-rendering: crispEdges` (one
 * path per colour per layer, `runsToPaths`),
 * so it is sharp at every `--ui-magnification` and needs no CDN art.
 *
 * - **Sizes** 16 / 24 / 32 / 48 px (`size`). Real px: the same component
 *   sits in design space (the HUD) and in a zoomed CDK pane (the gate), and
 *   both scale it for free.
 * - **Motion**: each icon loops a 1.5-3s animation on its own layers (waves
 *   lap on the Sealed Coast, the Riven Hours' hand stutters, …). It holds its
 *   first frame under reduced motion, the in-game setting or the OS one,
 *   whichever `prefersReducedMotion()` says, and follows a change live.
 * - **Accessibility**: `decorative` (the default) is for an icon beside the
 *   region's name, where it is `aria-hidden`. Standing alone, pass
 *   `[decorative]="false"`: it becomes `role="img"` named by the region (or
 *   by `label`). Colour never carries the meaning: every icon has its own
 *   silhouette and reads apart from the rest in greyscale (the spec checks).
 */
@Component({
    selector: 'app-region-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <svg
            class="icon"
            viewBox="0 0 32 32"
            [attr.width]="size()"
            [attr.height]="size()"
            [attr.data-icon]="region()"
            [attr.data-anim]="anim()"
            [class.still]="still()"
            [attr.role]="decorative() ? null : 'img'"
            [attr.aria-label]="decorative() ? null : name()"
            [attr.aria-hidden]="decorative() ? 'true' : null"
            focusable="false">
            @for (layer of layers(); track layer.name) {
            <g [attr.class]="'layer layer-' + layer.name">
                @for (p of layer.paths; track p.fill) {
                <path [attr.d]="p.d" [attr.fill]="p.fill" />
                }
            </g>
            }
        </svg>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
                line-height: 0;
            }

            .icon {
                display: block;
                shape-rendering: crispEdges;
                overflow: visible;
            }

            .layer {
                animation-iteration-count: infinite;
                animation-fill-mode: both;
            }

            /* Second frames of a two-frame loop: hidden until the loop shows them. */
            .layer-hand-b,
            .layer-flame-b,
            .layer-fire-b {
                opacity: 0;
            }

            .layer-glow {
                opacity: 0.45;
            }

            /* Reduced motion: the first frame, held. */
            .still .layer {
                animation: none !important;
            }

            /* Hometown Wilds: the pines lean in the wind. */
            [data-anim='sway'] .layer-sway {
                animation: ri-sway 2.4s steps(1) infinite;
            }

            /* Sealed Coast: the foam laps at the shingle; the seal glints. */
            [data-anim='waves'] .layer-waves {
                animation: ri-lap 2s steps(1) infinite;
            }
            [data-anim='waves'] .layer-seal {
                animation: ri-glint 3s steps(1) infinite;
            }

            /* Spine of the Sky: a wind streak crosses; the cloud band drifts. */
            [data-anim='wind'] .layer-wind {
                animation: ri-streak 2.2s steps(6) infinite;
            }
            [data-anim='wind'] .layer-cloud {
                animation: ri-drift 3s steps(1) infinite;
            }

            /* Riven Hours: the hand ticks forward, then stutters back. */
            [data-anim='tick'] .layer-hand-a {
                animation: ri-tick-a 2.4s steps(1) infinite;
            }
            [data-anim='tick'] .layer-hand-b {
                animation: ri-tick-b 2.4s steps(1) infinite;
            }

            /* Northern Reach: snow falls. */
            [data-anim='snow'] .layer-snow {
                animation: ri-fall 2s steps(4) infinite;
            }

            /* Lantern Marches: the flame flickers; the glow breathes. */
            [data-anim='flicker'] .layer-flame-a {
                animation: ri-frame-a 0.6s steps(1) infinite;
            }
            [data-anim='flicker'] .layer-flame-b {
                animation: ri-frame-b 0.6s steps(1) infinite;
            }
            [data-anim='flicker'] .layer-glow {
                animation: ri-breathe 2s ease-in-out infinite;
            }

            /* Riftfall Isles: the island bobs; crumbs fall off the bottom. */
            [data-anim='bob'] .layer-isle {
                animation: ri-bob 2s steps(1) infinite;
            }
            [data-anim='bob'] .layer-crumbs {
                animation: ri-fall 1.6s steps(4) infinite;
            }

            /* Sunless Span: the overcast slides; the sun dims under it. */
            [data-anim='overcast'] .layer-cloud {
                animation: ri-drift 3s steps(1) infinite;
            }
            [data-anim='overcast'] .layer-sun {
                animation: ri-dim 3s steps(1) infinite;
            }

            /* Hollow Crown: a glint walks round the ring; the heart pulses. */
            [data-anim='orbit'] [class*='layer-glint-'] {
                opacity: 0;
                animation: ri-orbit 2.5s steps(1) infinite;
            }
            [data-anim='orbit'] .layer-glint-1 {
                animation-delay: 0.5s;
            }
            [data-anim='orbit'] .layer-glint-2 {
                animation-delay: 1s;
            }
            [data-anim='orbit'] .layer-glint-3 {
                animation-delay: 1.5s;
            }
            [data-anim='orbit'] .layer-glint-4 {
                animation-delay: 2s;
            }
            [data-anim='orbit'] .layer-heart {
                animation: ri-glint 2.5s steps(1) infinite;
            }

            /* World's Edge: the void's stars twinkle; the torn edge flutters. */
            [data-anim='twinkle'] .layer-stars {
                animation: ri-glint 1.8s steps(1) infinite;
            }
            [data-anim='twinkle'] .layer-curl {
                animation: ri-frame-b 1.2s steps(1) infinite;
            }

            /* The Pit: an ember glow rises and sinks in the shaft. */
            [data-anim='ember'] .layer-glow {
                animation: ri-breathe 1.6s ease-in-out infinite;
            }

            /* Raid: the star flares; the tail shimmers. */
            [data-anim='flare'] .layer-core {
                animation: ri-glint 1.5s steps(1) infinite;
            }
            [data-anim='flare'] .layer-tail {
                animation: ri-dim 1.5s steps(1) infinite;
            }

            /* Base Camp: the fire flickers; smoke rises and thins. */
            [data-anim='campfire'] .layer-fire-a {
                animation: ri-frame-a 0.5s steps(1) infinite;
            }
            [data-anim='campfire'] .layer-fire-b {
                animation: ri-frame-b 0.5s steps(1) infinite;
            }
            [data-anim='campfire'] .layer-smoke {
                animation: ri-rise 2.4s steps(4) infinite;
            }

            @keyframes ri-sway {
                0% { transform: translateX(0); }
                50% { transform: translateX(1px); }
            }
            @keyframes ri-lap {
                0% { transform: translateX(0); }
                50% { transform: translateX(-2px); }
            }
            @keyframes ri-drift {
                0% { transform: translateX(0); }
                50% { transform: translateX(1px); }
            }
            @keyframes ri-streak {
                0% { transform: translateX(-6px); opacity: 0; }
                20% { opacity: 1; }
                80% { opacity: 1; }
                100% { transform: translateX(6px); opacity: 0; }
            }
            @keyframes ri-tick-a {
                0% { opacity: 1; }
                40% { opacity: 0; }
                55% { opacity: 1; }
                75% { opacity: 0; }
                80% { opacity: 1; }
            }
            @keyframes ri-tick-b {
                0% { opacity: 0; }
                40% { opacity: 1; }
                55% { opacity: 0; }
                75% { opacity: 1; }
                80% { opacity: 0; }
            }
            @keyframes ri-fall {
                0% { transform: translateY(0); opacity: 1; }
                75% { opacity: 1; }
                100% { transform: translateY(4px); opacity: 0; }
            }
            @keyframes ri-rise {
                0% { transform: translateY(0); opacity: 1; }
                100% { transform: translateY(-4px); opacity: 0; }
            }
            @keyframes ri-frame-a {
                0% { opacity: 1; }
                50% { opacity: 0; }
            }
            @keyframes ri-frame-b {
                0% { opacity: 0; }
                50% { opacity: 1; }
            }
            @keyframes ri-glint {
                0% { opacity: 1; }
                60% { opacity: 0.4; }
                80% { opacity: 1; }
            }
            @keyframes ri-dim {
                0% { opacity: 1; }
                50% { opacity: 0.75; }
            }
            @keyframes ri-breathe {
                0%,
                100% { opacity: 0.35; }
                50% { opacity: 0.7; }
            }
            @keyframes ri-bob {
                0% { transform: translateY(0); }
                50% { transform: translateY(-1px); }
            }
            @keyframes ri-orbit {
                0% { opacity: 1; }
                20% { opacity: 0; }
            }
        `,
    ],
})
export class RegionIconComponent {
    private readonly trans = inject(TranslationService);

    /** Which icon. */
    readonly region = input.required<RegionIconId>();
    /** Drawn size in px. */
    readonly size = input<RegionIconSize>(24);
    /** True beside the region's name (hidden from screen readers); false when the icon stands alone. */
    readonly decorative = input(true);
    /** A name to use instead of the region's own, when standing alone. */
    readonly label = input<string | null>(null);

    private readonly reduced = signal(prefersReducedMotion());
    protected readonly still = this.reduced.asReadonly();

    protected readonly layers = computed(() => regionIconLayers(this.region()));
    protected readonly anim = computed(() => REGION_ICON_ART[this.region()].anim);
    protected readonly name = computed(() => this.label() ?? this.regionName(this.region()));

    constructor() {
        const stop = onReducedMotionChange(() => this.reduced.set(prefersReducedMotion()));
        inject(DestroyRef).onDestroy(stop);
    }

    private regionName(id: RegionIconId): string {
        if (isSpecialIcon(id)) return String(this.trans.instant(SPECIAL_NAME_KEYS[id]));
        const def = getRegion(id);
        return def ? String(this.trans.instant(`${def.keyBase}.name`)) : id;
    }
}
