import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { StoryLayerView } from './story-layer';

/**
 * The story layer's art (doc 69 §9, ticket R3), drawn in the map's stage
 * space under the same transform as the painting: the route,
 * beacons and party flags. `aria-hidden`: every fact here is also in the
 * chrome's summary line and the nodes' accessible names (`story-layer.ts`).
 * It takes no pointer input; the node buttons over it do.
 */
@Component({
    selector: 'app-story-route-layer',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[style.transform]': 'transform()' },
    template: `
        @if (view(); as v) {
            <svg class="route" viewBox="0 0 1920 1080" width="1920" height="1080">
                @for (segment of v.segments; track segment.act) {
                    <path [class]="'segment segment-' + segment.state" [attr.d]="segment.d" />
                }
                @for (beacon of v.beacons; track beacon.regionId) {
                    <g class="beacon" [class.bright]="beacon.bright" [attr.data-beacon]="beacon.regionId">
                        <circle class="halo" [attr.cx]="beacon.x" [attr.cy]="beacon.y" r="66" />
                        <circle class="core" [attr.cx]="beacon.x + 44" [attr.cy]="beacon.y + 40" r="12" />
                    </g>
                }
            </svg>
            @for (flag of v.flags; track flag.id) {
                <div class="flag" [style.left.px]="flag.x" [style.top.px]="flag.y" [attr.data-flag]="flag.id">
                    <span class="pole"></span><span class="cloth"></span>
                    <span class="flag-name">{{ flag.name }}</span>
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                left: 0;
                top: 0;
                width: 1920px;
                height: 1080px;
                transform-origin: 0 0;
                pointer-events: none;
                overflow: hidden;
            }

            .route {
                position: absolute;
                inset: 0;
            }

            /* Subtle by design (owner 2026-11-03): a thin dotted trail under
               the roads, not a second road. */
            .segment {
                fill: none;
                stroke-width: 8;
                opacity: 0.7;
                stroke-linecap: round;
                stroke-linejoin: round;
                stroke-dasharray: 2 22;
            }

            .segment-done {
                stroke: #c9b37a;
            }

            .segment-current {
                stroke: #ffe08a;
                stroke-width: 10;
            }

            .segment-locked {
                stroke: rgba(220, 224, 230, 0.45);
            }

            .halo {
                fill: none;
                stroke: rgba(255, 224, 138, 0.45);
                stroke-width: 6;
            }

            .core {
                fill: #b9a25e;
                stroke: #2a1d08;
                stroke-width: 3;
            }

            .beacon.bright .halo {
                stroke: #ffe08a;
                animation: story-beacon 1.6s ease-in-out infinite;
            }

            .beacon.bright .core {
                fill: #ffe08a;
            }

            @keyframes story-beacon {
                50% {
                    stroke-opacity: 0.25;
                }
            }

            .flag {
                position: absolute;
                width: 24px;
                height: 48px;
            }

            .pole {
                position: absolute;
                left: 0;
                top: 0;
                width: 4px;
                height: 48px;
                background: #3b2a12;
            }

            .cloth {
                position: absolute;
                left: 4px;
                top: 2px;
                width: 22px;
                height: 14px;
                background: #e85a4f;
                border: 2px solid #3b2a12;
            }

            .flag-name {
                position: absolute;
                left: 0;
                top: 50px;
                padding: 1px 6px;
                border-radius: 4px;
                background: rgba(20, 22, 30, 0.82);
                color: #fff;
                font-size: 16px;
                line-height: 1.2;
                white-space: nowrap;
            }

            @media (prefers-reduced-motion: reduce) {
                .beacon.bright .halo {
                    animation: none;
                }
            }
        `,
    ],
})
export class StoryRouteLayerComponent {
    readonly view = input<StoryLayerView | null>(null);
    /** The stage's own transform: the layer draws in the painting's coordinates. */
    readonly transform = input('');
}
