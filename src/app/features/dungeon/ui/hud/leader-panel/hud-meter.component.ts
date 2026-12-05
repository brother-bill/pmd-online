import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { clamp } from '../../../../../shared/lib/util/clamp';

/** What a meter measures: HP steps through three tones, belly and EXP have their own. */
export type HudMeterKind = 'hp' | 'belly' | 'exp';

/** The fill's tone, one of `_dungeon-hud-chrome.scss`'s `$fill-tones`. */
export type HudMeterTone = 'ok' | 'warn' | 'low' | 'belly' | 'exp';

/**
 * A meter's warning, over its own tone: the belly's below the EoS lines
 * (`BALANCE.bellyWarningBelow`), `warn` below the first, `low` below the
 * second and empty. It draws HP's patterns (hatched, segmented) and marks
 * the number with one or two "!", so it never rests on color (WCAG 1.4.1).
 */
export type HudMeterAlert = 'warn' | 'low';

/** HP at or under this percent is `warn`; at or under `HP_LOW_PERCENT`, `low`. */
export const HP_WARN_PERCENT = 50;
export const HP_LOW_PERCENT = 25;

export function hudMeterTone(kind: HudMeterKind, percent: number): HudMeterTone {
    if (kind === 'belly') return 'belly';
    if (kind === 'exp') return 'exp';
    if (percent <= HP_LOW_PERCENT) return 'low';
    if (percent <= HP_WARN_PERCENT) return 'warn';
    return 'ok';
}

/**
 * One dungeon-HUD meter (layout B of #3114): the key and the number on one
 * line, a rounded bar under them. The number is never painted ON the coloured fill (white on the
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
    host: {
        role: 'img',
        '[attr.aria-label]': 'label()',
        '[attr.data-tone]': 'tone()',
        '[attr.data-layout]': 'layout()',
        '[attr.data-alert]': 'alert()',
    },
    template: `
        <span class="key" aria-hidden="true">{{ key() }}</span>
        <span class="track" aria-hidden="true"
            ><span class="fill" [class]="'tone-' + tone()" [style.width.%]="percent()"></span
        ></span>
        <span class="value" aria-hidden="true"
            >@if (alert(); as level) {<span class="alert-mark">{{ level === 'low' ? '!!' : '!' }}</span>}{{
                display() ?? value() + '/' + max()
            }}</span
        >
    `,
    styles: [
        `
            @use '../dungeon-hud-chrome' as chrome;

            /* Two rows: the key and the number over a full-width rounded
               track (owner 2026-11-03). The old three columns squeezed the
               track to a sliver whenever the key and the number were wide
               (the EXP bar read as a 2px stub at 1080p). */
            :host {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-areas:
                    'key value'
                    'track track';
                align-items: baseline;
                column-gap: 8px;
                row-gap: 3px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            /* Inline (owner 2026-11-04, the party panel): key, bar and
               number on ONE line, so a panel of members stays short and
               every member's bar starts and ends at the same x (the key
               and the number keep fixed widths). */
            :host([data-layout='inline']) {
                grid-template-columns: var(--dhud-meter-key-w, 1.6em) minmax(0, 1fr) var(--dhud-meter-value-w, 4.6ch);
                grid-template-areas: 'key track value';
                align-items: center;
                column-gap: 6px;
                row-gap: 0;
            }

            /* Bar only (a collapsed panel's thin bar under a face): the
               reading stays in the host's role="img" name. */
            :host([data-layout='bar']) {
                grid-template-columns: minmax(0, 1fr);
                grid-template-areas: 'track';
                row-gap: 0;
            }

            :host([data-layout='bar']) .key,
            :host([data-layout='bar']) .value {
                display: none;
            }

            .key {
                grid-area: key;
                color: var(--dhud-text-dim);
                white-space: nowrap;
            }

            .value {
                grid-area: value;
                text-align: right;
                font-variant-numeric: tabular-nums;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--dhud-text);
                white-space: nowrap;
            }

            /* A warned meter (the belly below a hunger line): the number
               in the warning color, after one or two marks that say it
               without color. No gap after the marks: a warned belly is
               under 20, so "!19/100" and "!!9/100" are no wider than the
               "100/100" the panel's value column is sized for. */
            :host([data-alert]) .value {
                color: var(--pmd-warn);
            }

            .track {
                grid-area: track;
                @include chrome.bar-track(var(--dhud-meter-track, 8px));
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

            .fill.tone-exp {
                @include chrome.bar-tone(exp);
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
    /** `stack`: key and number over the bar; `inline`: all three on one line; `bar`: the bar alone. */
    readonly layout = input<'stack' | 'inline' | 'bar'>('stack');
    /** What the number column shows instead of `value/max` ("10%" for EXP). */
    readonly display = input<string | null>(null);
    /** A warning over the meter's own tone (`HudMeterAlert`), or null for none. */
    readonly alert = input<HudMeterAlert | null>(null);

    protected readonly percent = computed(() => {
        const max = this.max();
        return max > 0 ? clamp(Math.round((this.value() / max) * 100), 0, 100) : 0;
    });

    protected readonly tone = computed<HudMeterTone>(() => this.alert() ?? hudMeterTone(this.kind(), this.percent()));
}
