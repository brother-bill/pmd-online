import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { AssetService } from '../../../../core/services/asset.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { onReducedMotionChange, prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { FLOWER_STRIP_FRAME_COUNT } from '../../lib/flower-strip';
import {
    PLANTING_GUIDE_FURNITURE,
    plantingTimelapseArt,
    plantingTimelapseFrames,
    stripFramePosition,
} from '../../lib/planting-timelapse';
import type { PlantingTimelapseFrame } from '../../lib/planting-timelapse';
import { WATERING } from '../../lib/watering';

/** The watered frame's glint, cut from the `WATERING.sparkleParticle` sheet as CSS. */
interface SparkleArt {
    readonly image: string;
    readonly size: string;
}

/**
 * A small looping time-lapse of one flower bed (#4607): the dirt mound, the
 * sprout, the bud, the bloom, then the bloom watered. Drawn in the DOM from
 * the garden's own stage strips, the way the editor palette draws a bed
 * (`flowerEditorThumb`): the base strip's frame, and the white petals strip's
 * same frame multiplied by the bed's color and masked to its own pixels. The
 * watered frame adds the dark soil and the sheet the plot sparkles a watered
 * bloom with (`WATERING.sparkleParticle`, frame 0, held), or a small drawn
 * star where the particle manifest is not in yet.
 *
 * Accessibility:
 * - every frame is a `role="img"` named by its own description, with a
 *   visible caption (stage and hours, from `plantingTimelapseFrames`);
 * - the loop runs `5 × BALANCE.gardenGuideFrameMs`, past WCAG 2.2.2's five
 *   seconds, so it carries a Pause (`aria-pressed` while paused);
 * - under reduced motion (the OS setting or the game's own) nothing moves:
 *   the five frames stand in one still row, and there is nothing to pause.
 *
 * Standalone, with no dialog of its own: the planting guide shows it, and
 * the wiki's flowers page is meant to show the same one.
 */
@Component({
    selector: 'app-planting-timelapse',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, NgTemplateOutlet],
    template: `
        <ng-template #art let-frame>
            <span
                class="art"
                role="img"
                [class.watered]="frame.watered"
                [attr.aria-label]="description(frame)">
                <span
                    class="layer base"
                    aria-hidden="true"
                    [style.background-image]="baseUrl()"
                    [style.background-position-x]="position(frame)"></span>
                @if (frame.watered) {
                    <span class="soil" aria-hidden="true"></span>
                }
                @if (frame.petals) {
                    <span
                        class="layer petals"
                        aria-hidden="true"
                        [style.background-image]="petalsUrl()"
                        [style.mask-image]="petalsUrl()"
                        [style.background-color]="tint()"
                        [style.background-position-x]="position(frame)"
                        [style.mask-position]="position(frame) + ' 0'"></span>
                }
                @if (frame.watered) {
                    @if (sparkle(); as glint) {
                        <span
                            class="glint"
                            aria-hidden="true"
                            [style.background-image]="glint.image"
                            [style.background-size]="glint.size"></span>
                    } @else {
                        <span class="star" aria-hidden="true"></span>
                    }
                }
            </span>
        </ng-template>

        <figure class="timelapse" [class.still]="still()" [attr.aria-label]="t('story.home.garden.guide.timelapse.label')">
            @if (still()) {
                <ol class="row">
                    @for (frame of frames(); track frame.id) {
                        <li class="frame">
                            <ng-container *ngTemplateOutlet="art; context: { $implicit: frame }" />
                            <span class="caption">{{ caption(frame) }}</span>
                        </li>
                    }
                </ol>
            } @else {
                <div class="stage">
                    @if (current(); as frame) {
                        <ng-container *ngTemplateOutlet="art; context: { $implicit: frame }" />
                        <p class="caption">{{ caption(frame) }}</p>
                    }
                </div>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="pause"
                    [attr.aria-pressed]="paused()"
                    (click)="togglePause()">
                    {{ t('story.home.garden.guide.timelapse.pause') }}
                </button>
            }
        </figure>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .timelapse {
                margin: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
            }

            .stage {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
            }

            .row {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                justify-content: center;
                gap: 8px;
            }

            .frame {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                width: 72px;
            }

            .art {
                position: relative;
                display: block;
                width: 96px;
                height: 96px;
                overflow: hidden;
                image-rendering: pixelated;
            }

            .still .art {
                width: 64px;
                height: 64px;
            }

            .layer {
                position: absolute;
                inset: 0;
                background-repeat: no-repeat;
                background-size: 500% 100%;
                background-position-y: 0;
            }

            .petals {
                background-blend-mode: multiply;
                mask-size: 500% 100%;
                mask-repeat: no-repeat;
            }

            /* Damp soil: a dark patch multiplied over the mound at the
               plant's feet, as a watered bed's soil darkens on the plot. */
            .soil {
                position: absolute;
                left: 18%;
                right: 18%;
                bottom: 6%;
                height: 16%;
                border-radius: 50%;
                background: rgb(58 36 20 / 0.7);
                mix-blend-mode: multiply;
            }

            .glint {
                position: absolute;
                right: 6%;
                top: 8%;
                width: 40%;
                height: 40%;
                background-repeat: no-repeat;
                background-position: 0 0;
            }

            /* The fallback sparkle: the plot's radiant star, in its colors. */
            .star {
                position: absolute;
                right: 14%;
                top: 14%;
                width: 22%;
                height: 22%;
                background: #ffe27a;
                clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%);
            }

            .caption {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                text-align: center;
            }

            .pause {
                padding: 6px 16px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
        `,
    ],
})
export class PlantingTimelapseComponent {
    /** Which bed to grow: a flower bed's furniture row. Defaults to the daisy's seed row. */
    readonly furnitureId = input(PLANTING_GUIDE_FURNITURE);

    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly particles = inject(ParticleLoaderService);

    protected readonly frames = computed(() => plantingTimelapseFrames(this.furnitureId()));
    private readonly art = computed(() => plantingTimelapseArt(this.furnitureId()));
    protected readonly baseUrl = computed(() => this.cssUrl(`objects/${this.art().base}.png`));
    protected readonly petalsUrl = computed(() => this.cssUrl(`objects/${this.art().petals}.png`));
    protected readonly tint = computed(() => `#${this.art().tint.toString(16).padStart(6, '0')}`);

    /** The frame on show while the loop runs. */
    readonly index = signal(0);
    /** The player pressed Pause. */
    readonly paused = signal(false);
    /** Reduced motion: the still row, no loop and no Pause. */
    readonly still = signal(prefersReducedMotion());

    protected readonly current = computed(() => this.frames()[this.index() % this.frames().length]);

    /** Read once: the hub has loaded the particle manifest before any shop or plot opens this. */
    protected readonly sparkle = signal<SparkleArt | null>(this.sparkleArt());

    constructor() {
        const stopMotion = onReducedMotionChange(() => this.still.set(prefersReducedMotion()));
        inject(DestroyRef).onDestroy(stopMotion);
        effect(onCleanup => {
            if (this.still() || this.paused()) return;
            const count = this.frames().length;
            const timer = setInterval(() => this.index.update(at => (at + 1) % count), BALANCE.gardenGuideFrameMs);
            onCleanup(() => clearInterval(timer));
        });
    }

    togglePause(): void {
        this.paused.update(paused => !paused);
    }

    protected caption(frame: PlantingTimelapseFrame): string {
        return this.t(`story.home.garden.guide.frame.${frame.id}.caption`, { hours: String(frame.hours) });
    }

    protected description(frame: PlantingTimelapseFrame): string {
        return this.t(`story.home.garden.guide.frame.${frame.id}.description`, { hours: String(frame.hours) });
    }

    protected position(frame: PlantingTimelapseFrame): string {
        return stripFramePosition(frame.stripIndex, FLOWER_STRIP_FRAME_COUNT);
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private cssUrl(path: string): string {
        return `url("${this.assets.getAssetUrl(path)}")`;
    }

    private sparkleArt(): SparkleArt | null {
        const sheet = this.particles.sheet(WATERING.sparkleParticle);
        if (!sheet || sheet.frames_per_row < 1 || sheet.rows < 1) return null;
        return {
            // The sheet's CDN path, as `particleSheetPath` spells it. Not imported:
            // `shared/lib/three` is reached only from lazy 3D features
            // (`lakeside-chunk.spec.ts`), and this dialog is in the eager app.
            image: this.cssUrl(`particle/${sheet.image}`),
            size: `${sheet.frames_per_row * 100}% ${sheet.rows * 100}%`,
        };
    }
}
