import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { clamp } from '../../../../lib/util/clamp';

/** What a meter measures: HP steps through three tones, belly has its own. */
export type HudMeterKind = 'hp' | 'belly';

/** The fill's tone, one of `_dungeon-hud-chrome.scss`'s `$fill-tones`. */
export type HudMeterTone = 'ok' | 'warn' | 'low' | 'belly';

/** HP at or under this percent is `warn`; at or under `HP_LOW_PERCENT`, `low`. */
export const HP_WARN_PERCENT = 50;
export const HP_LOW_PERCENT = 25;

export function hudMeterTone(kind: HudMeterKind, percent: number): HudMeterTone {
    if (kind === 'belly') return 'belly';
    if (percent <= HP_LOW_PERCENT) return 'low';
    if (percent <= HP_WARN_PERCENT) return 'warn';
    return 'ok';
}

/**
 * One dungeon-HUD meter (layout B of #3114): key, bar, number, in three
 * columns. The number is never painted ON the coloured fill (white on the
 * old #4caf50 was 2.8:1); it is plain text on the panel beside the track.
 * The leader's HP and belly and every AI ally's HP are this, and so is a
 * teammate's HP in the rail, which is what makes the team bars one look.
 *
 * HP's three states differ by more than colour (WCAG 1.4.1): full health is
 * a solid fill, `warn` is hatched and `low` is cut into segments, so a
 * player who cannot tell the green from the orange still reads the step.
 *
 * The element is `role="img"` named by `label`, so a screen reader hears
 * "HP 14 of 19" once instead of three fragments. Design space: fonts times
 * --ui-font-scale, colours from the --dhud-* tokens.
 */
@Component({
    selector: 'app-dungeon-hud-meter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'img', '[attr.aria-label]': 'label()', '[attr.data-tone]': 'tone()' },
    template: `
        <span class="key" aria-hidden="true">{{ key() }}</span>
        <span class="track" aria-hidden="true"
            ><span class="fill" [class]="'tone-' + tone()" [style.width.%]="percent()"></span
        ></span>
        <span class="value" aria-hidden="true">{{ value() }}/{{ max() }}</span>
    `,
    styles: [
        `
            @use '../dungeon-hud-chrome' as chrome;

            /* The key column hugs its word, so the bar takes the room; a
               stack of meters that wants their bars to line up sets
               --dhud-meter-key to one width for all of them */
            :host {
                display: grid;
                grid-template-columns: var(--dhud-meter-key, auto) minmax(0, 1fr) auto;
                align-items: center;
                gap: 8px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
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
                @include chrome.bar-track(7px);
            }

            .fill {
                @include chrome.bar-fill(ok);
            }

            .fill.tone-warn {
                @include chrome.bar-tone(warn);
                background-image: repeating-linear-gradient(
                    135deg,
                    transparent 0 calc(3px * var(--ui-font-scale, 1)),
                    rgba(0, 0, 0, 0.35) calc(3px * var(--ui-font-scale, 1)) calc(5px * var(--ui-font-scale, 1))
                );
            }

            .fill.tone-low {
                @include chrome.bar-tone(low);
                background-image: repeating-linear-gradient(
                    90deg,
                    transparent 0 calc(4px * var(--ui-font-scale, 1)),
                    rgba(0, 0, 0, 0.6) calc(4px * var(--ui-font-scale, 1)) calc(6px * var(--ui-font-scale, 1))
                );
            }

            .fill.tone-belly {
                @include chrome.bar-tone(belly);
            }
        `,
    ],
})
export class DungeonHudMeterComponent {
    /** The short word beside the bar ("HP", "Belly"), already translated. */
    readonly key = input.required<string>();
    readonly value = input.required<number>();
    readonly max = input.required<number>();
    readonly kind = input<HudMeterKind>('hp');
    /** The whole reading for assistive tech ("HP 14 of 19"), translated. */
    readonly label = input.required<string>();

    protected readonly percent = computed(() => {
        const max = this.max();
        return max > 0 ? clamp(Math.round((this.value() / max) * 100), 0, 100) : 0;
    });

    protected readonly tone = computed(() => hudMeterTone(this.kind(), this.percent()));
}
