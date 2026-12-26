import { ChangeDetectionStrategy, Component, computed, effect, inject, input, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import type { EmoteStrip } from '../emote-preview/emote-preview-art.service';

/**
 * One looping sprite strip, fit to the box it is put in: the view is the
 * box every frame is painted in (`EmoteStrip.bounds`), so the highest point
 * of a hop and the widest of a flinch are inside it at any size. `room` is
 * the least the view shows, in sprite pixels, so a small body is not blown
 * up past its neighbors. Reduced motion holds the frame `still` names, until
 * the player asks for it to `play`.
 */
@Component({
    selector: 'app-emote-strip',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <svg
            aria-hidden="true"
            focusable="false"
            [attr.viewBox]="view()"
            [attr.preserveAspectRatio]="ground() ? 'xMidYMax meet' : 'xMidYMid meet'">
            @if (ground()) {
            <ellipse
                class="ground"
                [attr.cx]="strip().frameW / 2"
                [attr.cy]="strip().frameH / 2"
                rx="11"
                ry="3" />
            }
            <!-- One frame's window; the sheet slides behind it. -->
            <svg class="window" [attr.width]="strip().frameW" [attr.height]="strip().frameH">
                <image
                    #film
                    [attr.href]="strip().url"
                    [attr.width]="strip().sheetW"
                    [attr.height]="strip().sheetH"
                    [style.transform]="at(stillIndex())" />
            </svg>
        </svg>
    `,
    styles: [
        `
            :host {
                display: block;
                min-width: 0;
                min-height: 0;
            }

            :host > svg {
                display: block;
                width: 100%;
                height: 100%;
                overflow: hidden;
            }

            image {
                image-rendering: pixelated;
            }

            .ground {
                fill: rgba(0, 0, 0, 0.35);
            }
        `,
    ],
})
export class EmoteStripComponent {
    private readonly ui = inject(UiSettingsService);

    readonly strip = input.required<EmoteStrip>();
    /** The least width and height shown, in sprite pixels. */
    readonly room = input(0);
    /** Stand it on a shadow, at the bottom of the box. */
    readonly ground = input(false);
    /** The frame shown while nothing loops; the middle one unless told. */
    readonly still = input<number | null>(null);

    /** Asked for by the player: it plays under reduced motion too. */
    readonly play = input(false);

    private readonly film = viewChild.required<ElementRef<SVGImageElement>>('film');

    protected readonly view = computed(() => {
        const { bounds, frameW, frameH } = this.strip();
        const pad = 1;
        let left = bounds.x - pad, right = bounds.x + bounds.w + pad;
        let top = bounds.y - pad, bottom = bounds.y + bounds.h + pad;
        if (this.ground()) {
            left = Math.min(left, frameW / 2 - 11);
            right = Math.max(right, frameW / 2 + 11);
            bottom = Math.max(bottom, frameH / 2 + 3);
        }
        const w = Math.max(right - left, this.room());
        const h = Math.max(bottom - top, this.room());
        left -= (w - (right - left)) / 2;
        top -= this.ground() ? h - (bottom - top) : (h - (bottom - top)) / 2;
        return `${left} ${top} ${w} ${h}`;
    });

    protected readonly stillIndex = computed(() => this.still() ?? Math.floor(this.strip().durations.length / 2));

    constructor() {
        // One keyframe a frame, so SpriteCollab's uneven durations hold. The
        // step is each keyframe's: on the whole run it held the first frame
        // to the end of every loop, and no emote ever moved.
        effect(onCleanup => {
            const el = this.film().nativeElement;
            const { durations } = this.strip();
            if ((this.ui.reduceMotion() && !this.play()) || durations.length < 2 || typeof el.animate !== 'function') return;
            const total = durations.reduce((sum, ticks) => sum + ticks, 0);
            let ticks = 0;
            const frames: Keyframe[] = durations.map((length, i) => {
                const frame = { transform: this.at(i), offset: ticks / total, easing: 'steps(1, end)' };
                ticks += length;
                return frame;
            });
            frames.push({ transform: this.at(durations.length - 1), offset: 1 });
            const run = el.animate(frames, {
                duration: (total / 60) * 1000,
                iterations: Infinity,
            });
            onCleanup(() => run.cancel());
        });
    }

    protected at(index: number): string {
        return `translate(${-index * this.strip().frameW}px, 0px)`;
    }
}
