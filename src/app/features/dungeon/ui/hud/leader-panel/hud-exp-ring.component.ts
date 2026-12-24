import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { XpToNextLevel } from '../../../../../shared/lib/xp-engine/xp-engine';

/** How much of the ring is filled, 0 to 100. The top level (`null`) is a full ring. */
export function expRingPercent(exp: XpToNextLevel | null): number {
    return exp ? (exp.into / exp.span) * 100 : 100;
}

/**
 * The ring's accessible name: the one line that says the number, for the
 * leader and for every partner. `t` is the caller's translator.
 */
export function expRingLabel(exp: XpToNextLevel | null, t: (key: string, params?: object) => string): string {
    return exp
        ? t('dungeon.hud.exp.aria', { remaining: exp.remaining, level: exp.next })
        : t('dungeon.hud.exp.max_aria');
}

/**
 * EXP toward the next level, as a ring round a portrait (owner 2026-12-24:
 * "an outline around your portrait that fills up as you have XP"). It starts
 * at the top and fills clockwise, starts again on a level up, and is full at
 * the top level.
 *
 * The leader's portrait and every partner's wear it. It lies over the
 * consumer's box (the chrome's `ringed-face`), `--dhud-exp-ring-out` past its
 * edge, so it takes no room of its own: the panel lost its EXP bar for space.
 *
 * `role="img"` named by `label`, which carries the number, so the fill is
 * never the only way to read it. Design space.
 */
@Component({
    selector: 'app-dungeon-hud-exp-ring',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'img', '[attr.aria-label]': 'label()' },
    template: `
        <!-- Keyed on the level: a new level is a new ring, so the fill
             starts over rather than sweeping backward from full. -->
        @for (ring of rings(); track ring.level) {
        <svg aria-hidden="true">
            <circle class="rail" cx="50%" cy="50%" />
            <!-- pathLength makes the dash a percentage at any size -->
            <circle class="fill" cx="50%" cy="50%" pathLength="100" [style.stroke-dashoffset]="100 - ring.percent" />
        </svg>
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: calc(-1 * var(--dhud-exp-ring-out, 5px));
                pointer-events: none;
            }

            svg {
                display: block;
                width: 100%;
                height: 100%;
                /* The fill starts at the top, not at three o'clock */
                transform: rotate(-90deg);
            }

            circle {
                fill: none;
                /* Inside the box by half the stroke, so nothing is cut */
                r: calc(50% - var(--dhud-exp-ring-w, 4px) / 2);
                stroke-width: var(--dhud-exp-ring-w, 4px);
            }

            .rail {
                stroke: var(--dhud-track);
            }

            .fill {
                stroke: var(--dhud-exp);
                stroke-dasharray: 100;
                /* --ui-motion-shift is 0 when the OS or Settings asks for
                   less motion: the fill is then simply at its new place. */
                transition: stroke-dashoffset calc(0.3s * var(--ui-motion-shift, 1)) ease;
            }
        `,
    ],
})
export class DungeonHudExpRingComponent {
    /** `xpToNextLevel`'s answer: null at the top level. */
    readonly exp = input.required<XpToNextLevel | null>();
    /** The accessible name, with the number in it. */
    readonly label = input.required<string>();

    protected readonly rings = computed(() => {
        const exp = this.exp();
        return [{ level: exp?.level ?? 0, percent: expRingPercent(exp) }];
    });
}
