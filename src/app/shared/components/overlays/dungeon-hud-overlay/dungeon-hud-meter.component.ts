import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * One HUD meter (#3114): key, bar, number, in three columns, so the number is
 * never painted ON the coloured fill (white on #4caf50 was 2.8:1) and every
 * bar in the family starts at the same x. The leader's HP and belly, each AI
 * ally's HP and each teammate's HP in the rail are all this, which is what
 * makes the two team-bar looks one.
 *
 * The bar is decoration for the eye; the element is `role="img"` named by
 * `label`, so a screen reader hears "HP 14 of 19" once instead of three
 * fragments. Design space: fonts x `--ui-font-scale`, colours from the
 * overlay's `--dhud-*` tokens.
 */
@Component({
    selector: 'app-dungeon-hud-meter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'img', '[attr.aria-label]': 'label()' },
    template: `
        <span class="key" aria-hidden="true">{{ key() }}</span>
        <span class="track" aria-hidden="true"
            ><span
                class="fill"
                [class.belly]="kind() === 'belly'"
                [class.mid]="kind() === 'hp' && percent() <= 50 && percent() > 25"
                [class.low]="kind() === 'hp' && percent() <= 25"
                [style.width.%]="percent()"></span
        ></span>
        <span class="value" aria-hidden="true">{{ value() }}/{{ max() }}</span>
    `,
    styles: [
        `
            :host {
                display: grid;
                grid-template-columns: var(--dhud-meter-key, 3.4em) 1fr auto;
                align-items: center;
                gap: 8px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .key {
                color: var(--dhud-text-dim);
                white-space: nowrap;
            }

            .value {
                min-width: 5ch;
                text-align: right;
                font-variant-numeric: tabular-nums;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--dhud-text);
                white-space: nowrap;
            }

            .track {
                position: relative;
                display: block;
                height: calc(var(--dhud-meter-height, 5px) * var(--ui-font-scale, 1));
                background: var(--dhud-track);
                border: 1px solid var(--dhud-track-edge);
                border-radius: 3px;
                overflow: hidden;
            }

            .fill {
                position: absolute;
                inset: 0 auto 0 0;
                background: var(--dhud-hp);
                transition: width 0.3s ease;
            }

            .fill.mid {
                background: var(--dhud-hp-mid);
            }

            .fill.low {
                background: var(--dhud-hp-low);
            }

            .fill.belly {
                background: var(--dhud-belly);
            }

            @media (prefers-reduced-motion: reduce) {
                .fill {
                    transition: none;
                }
            }
        `,
    ],
})
export class DungeonHudMeterComponent {
    readonly key = input.required<string>();
    readonly value = input.required<number>();
    readonly max = input.required<number>();
    readonly kind = input<'hp' | 'belly'>('hp');
    readonly label = input.required<string>();

    protected readonly percent = computed(() => {
        const max = this.max();
        return max > 0 ? Math.max(0, Math.min(100, Math.round((this.value() / max) * 100))) : 0;
    });
}
