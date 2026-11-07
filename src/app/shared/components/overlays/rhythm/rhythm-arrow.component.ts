import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { RhythmLane } from '../../../config/rhythm.config';

/** How each lane turns the one drawn (up) arrow, in degrees about its centre. */
const LANE_TURN: Readonly<Record<RhythmLane, number>> = {
    left: -90,
    down: 180,
    up: 0,
    right: 90,
};

/**
 * The Stadium's arrow (doc 72 §5): one chunky up-arrow drawn as vector art
 * in a 100x100 box and turned per lane, so a note, its receptor, the legend
 * and a friend's preview all show the SAME shape at any size, centred on the
 * box's own middle — which is what lets the highway centre a note on its
 * receptor exactly (both are this box, both translated by half of it).
 *
 * Layers, back to front: a dark outline (the ink line every piece of the
 * game's sprite art has), the lane-coloured body, a light left half and a
 * shaded right half of the stem (one light source, top left), and a glint
 * on the head. The receptor look swaps the body for a dark socket ringed in
 * the lane colour, so a note landing in it reads as "filled in".
 *
 * A falling note also casts a shadow (`shadow`): the ink shape again, 4
 * units straight down the SCREEN (outside the lane's turn) at 55% black.
 * It is drawn here rather than as a CSS `drop-shadow`, which re-filtered
 * every note's layer on every frame it moved (owner report 2026-11-06).
 *
 * Decorative: the host is aria-hidden, and whatever holds it carries the
 * name (a receptor's aria-label, a legend row's text).
 */
@Component({
    selector: 'app-rhythm-arrow',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        '[attr.data-look]': 'look()',
    },
    template: `
        <svg viewBox="0 0 100 100" focusable="false">
            @if (shadow()) {
                <g class="drop" [attr.transform]="dropTurn()">
                    <polygon [attr.points]="shape" />
                </g>
            }
            <g [attr.transform]="turn()">
                <polygon class="ink" [attr.points]="shape" />
                <polygon class="body" [attr.points]="shape" />
                <polygon class="light" points="50,8 8,50 33,50 33,92 50,92" />
                <polygon class="shade" points="50,50 67,50 67,92 50,92" />
                <polygon class="glint" points="48,18 48,28 26,46 18,46" />
            </g>
        </svg>
    `,
    styles: [
        `
            :host {
                display: block;
                width: 100%;
                height: 100%;
                color: var(--rh-lane, #fff);
            }
            svg {
                display: block;
                width: 100%;
                height: 100%;
                overflow: visible;
            }
            polygon {
                stroke-linejoin: round;
            }
            /* One group opacity over fill and stroke, so where they overlap
               is not darker than the rest. */
            .drop {
                opacity: 0.55;
            }
            .drop polygon {
                fill: #000;
                stroke: #000;
                stroke-width: 12;
            }
            .ink {
                fill: #0c1022;
                stroke: #0c1022;
                stroke-width: 12;
            }
            .body {
                fill: currentColor;
                stroke: currentColor;
                stroke-width: 2;
            }
            .light {
                fill: #fff;
                opacity: 0.2;
            }
            .shade {
                fill: #000;
                opacity: 0.2;
            }
            .glint {
                fill: #fff;
                opacity: 0.55;
            }
            /* The receptor: a dark socket ringed in the lane colour. */
            :host([data-look='receptor']) .body {
                fill: rgba(12, 16, 34, 0.82);
                stroke-width: 6;
            }
            :host([data-look='receptor']) .light,
            :host([data-look='receptor']) .shade {
                display: none;
            }
            :host([data-look='receptor']) .glint {
                opacity: 0.18;
            }
        `,
    ],
})
export class RhythmArrowComponent {
    readonly lane = input.required<RhythmLane>();
    /** `note`: the solid arrow that falls. `receptor`: the socket it lands in. */
    readonly look = input<'note' | 'receptor'>('note');
    /** Cast the falling note's shadow (see the class doc). */
    readonly shadow = input(false);

    /** The up arrow: head from (6,50) to (94,50) with its point at the top, stem 34 wide. */
    protected readonly shape = '50,8 92,50 67,50 67,92 33,92 33,50 8,50';

    protected readonly turn = computed(() => `rotate(${LANE_TURN[this.lane()]} 50 50)`);
    /** The shadow: straight down the screen first, then turned like the arrow. */
    protected readonly dropTurn = computed(() => `translate(0 4) ${this.turn()}`);
}
