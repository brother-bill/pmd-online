import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { documentLocale } from '../../lib/util/intl-locale';

/** What the purse line says, seen and heard. */
export interface PokePurseText {
    readonly carried: string;
    readonly carriedAria: string;
    /** Null when nothing is banked: the line then shows the carried amount alone. */
    readonly banked: string | null;
    readonly bankedAria: string | null;
}

type Translate = (key: string, params: Record<string, string>) => string;

/** A whole, non-negative amount: a missing or broken field reads as 0, never NaN. */
function wholePoke(value: number | null | undefined): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function groupDigits(value: number, lang: string): string {
    try {
        return value.toLocaleString(lang || 'en');
    } catch {
        return value.toLocaleString('en');
    }
}

/**
 * The purse line's words: "Carried 1,240 P" on screen and "Carried: 1,240
 * Poké" to a screen reader, plus the same pair for the Persian Bank when
 * anything is banked. Digits are grouped the way the page's language writes
 * them, as the bank and the casino do.
 */
export function pokePurseText(
    t: Translate,
    lang: string,
    carried: number | null | undefined,
    banked: number | null | undefined,
): PokePurseText {
    const carriedAmount = groupDigits(wholePoke(carried), lang);
    const bankedValue = wholePoke(banked);
    const bankedAmount = bankedValue > 0 ? groupDigits(bankedValue, lang) : null;
    return {
        carried: t('purse.carried', { amount: carriedAmount }),
        carriedAria: t('purse.aria.carried', { amount: carriedAmount }),
        banked: bankedAmount === null ? null : t('purse.banked', { amount: bankedAmount }),
        bankedAria: bankedAmount === null ? null : t('purse.aria.banked', { amount: bankedAmount }),
    };
}

/**
 * The Poké a player is carrying, and what is safe in the Persian Bank, in a
 * menu's title strip: the hub's Tab / Escape menu beside the team rank, and
 * the dungeon's Actions menu (Discord feedback 2026-12-04: "it is hard to
 * even notice if you have money"). Carried Poké is what a collapse takes;
 * banked Poké is not, so the bank half is shown only when it holds any.
 *
 * Not interactive. The visible "1,240 P" is `aria-hidden` and a screen
 * reader hears the spelled-out "Carried: 1,240 Poké" instead, as the bag's
 * slot counter does. No glyph the game font lacks (a bag, a dot): the two
 * halves are spaced apart, so the title's line box stays the font's own.
 * Sized in `em` off the text it sits in, so it magnifies with its host in
 * design space and screen space alike.
 */
@Component({
    selector: 'app-poke-purse',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @let text = purse();
        <span class="purse-part" data-testid="purse-carried">
            <span aria-hidden="true">{{ text.carried }}</span>
            <span class="sr-only">{{ text.carriedAria }}</span>
        </span>
        @if (text.banked; as banked) {
        <span class="purse-part" data-testid="purse-banked">
            <span aria-hidden="true">{{ banked }}</span>
            <span class="sr-only">{{ text.bankedAria }}</span>
        </span>
        }
    `,
    styles: [
        `
            /* Each half stays on one line; the two may stack where a
               title row is short of room. */
            :host {
                display: inline-flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                align-items: baseline;
                column-gap: 0.75em;
                font-variant-numeric: tabular-nums;
            }

            .purse-part {
                white-space: nowrap;
            }
        `,
    ],
})
export class PokePurseComponent {
    /** Poké on hand: a collapse takes all of it. */
    readonly carried = input<number | null | undefined>(0);
    /** Poké in the Persian Bank; hidden at 0. */
    readonly banked = input<number | null | undefined>(0);

    private readonly trans = inject(TranslationService);
    private readonly doc = inject(DOCUMENT);

    protected readonly purse = computed(() =>
        pokePurseText(
            (key, params) => String(this.trans.instant(key, params)),
            documentLocale(this.doc),
            this.carried(),
            this.banked(),
        ),
    );
}
