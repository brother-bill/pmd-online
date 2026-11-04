import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { typeChipColours } from '../../config/type-colours.config';
import { TYPE_ICON_ORDER, TypeIconSheetService, typeIconCell } from './type-icon-sheet.service';

/** One glyph: its path on a 16-unit grid, and how its holes are cut. */
export interface TypeGlyph {
    readonly d: string;
    readonly rule: 'nonzero' | 'evenodd';
}

/**
 * A small original glyph per Pokémon type (owner 2026-11-04: "Pokemon had
 * logos for each ability type I think too which would be nice"). Drawn for
 * this game on a 16-unit grid, not traced from the series' marks: a ring for
 * Normal, a flame, a drop, a leaf, a bolt, a snowflake, a fist, bubbles, a
 * mound, a wing, an eye, a beetle, a boulder, a ghost, a scale, a crescent,
 * a nut and a sparkle. Every type in `TYPE_COLOURS` has one (the spec holds
 * that), and anything else gets the question mark.
 */
export const TYPE_GLYPHS: Readonly<Record<string, TypeGlyph>> = {
    Normal: {
        d: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2Zm0 2.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6ZM8 6.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z',
        rule: 'evenodd',
    },
    Fire: {
        d: 'M8 1c.6 2.4 4.5 4.4 4.5 8.4a4.5 4.5 0 0 1-9 0c0-1.8.9-3 1.9-3.9-.1 1.4.5 2.4 1.4 2.8C6.4 5.9 7.4 3.6 8 1Zm0 8.2c-.9.9-1.6 1.7-1.6 2.7a1.6 1.6 0 0 0 3.2 0c0-1-.7-1.8-1.6-2.7Z',
        rule: 'evenodd',
    },
    Water: {
        d: 'M8 1.5c2.2 3 4.5 5.6 4.5 8.4a4.5 4.5 0 0 1-9 0C3.5 7.1 5.8 4.5 8 1.5ZM5.6 10a2.4 2.4 0 0 0 2.2 2.6V11.4A1.2 1.2 0 0 1 6.8 10H5.6Z',
        rule: 'evenodd',
    },
    Grass: {
        d: 'M13.5 2.5C7 2.5 3 5.5 3 10c0 1.2.3 2.2.8 3L2.5 14.3l.9.9 1.3-1.3c.8.5 1.8.8 3 .8 4.5 0 6.8-4.5 5.8-12.2ZM5.4 12.4l5.1-5.6.8.7-5.1 5.6-.8-.7Z',
        rule: 'evenodd',
    },
    Electric: { d: 'M9.5 1 3 9h4l-1.5 6L13 7H9l.5-6Z', rule: 'nonzero' },
    Ice: {
        d: 'M7.2 1h1.6v14H7.2V1ZM1.8 5.2l.8-1.4 11.6 6.7-.8 1.4L1.8 5.2Zm11.6-1.4.8 1.4-11.6 6.7-.8-1.4 11.6-6.7Z',
        rule: 'nonzero',
    },
    Fighting: {
        d: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h7A1.5 1.5 0 0 1 13 5.5v5A3.5 3.5 0 0 1 9.5 14h-3A3.5 3.5 0 0 1 3 10.5v-5Zm1.7.2v2h2v-2h-2Zm2.8 0v2h2v-2h-2Zm2.8 0v2h1.6v-2h-1.6ZM4.7 9.5v1.2h5.6V9.5H4.7Z',
        rule: 'evenodd',
    },
    Poison: {
        d: 'M6 6a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm5.5-3.3a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Zm1 6.9a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Z',
        rule: 'nonzero',
    },
    Ground: { d: 'M1 13 6 4l2.5 4L10 6l5 7H1Zm3.2-2.2h7.6l-.7-1H4.9l-.7 1Z', rule: 'evenodd' },
    Flying: {
        d: 'M1.5 10C4 4 9 2 14.5 2.5c-1 1.2-2 1.8-3.2 2.1 1 .2 1.7.1 2.6-.2-.9 1.4-2 2.2-3.4 2.5.9.2 1.6.2 2.4 0C11.7 9 9.5 10.5 6.5 10.5c-1.8 0-3.4.6-5 2V10Z',
        rule: 'nonzero',
    },
    Psychic: {
        d: 'M8 3.5c3.2 0 5.6 2 7 4.5-1.4 2.5-3.8 4.5-7 4.5S2.4 10.5 1 8c1.4-2.5 3.8-4.5 7-4.5Zm0 1.8a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4Zm0 1.5a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z',
        rule: 'evenodd',
    },
    Bug: {
        d: 'M8 4.5c2.5 0 4 2 4 5s-1.5 5-4 5-4-2-4-5 1.5-5 4-5Zm-.5 2v7h1v-7h-1ZM5.2 1.5l1.9 2.6-.8.6-1.9-2.6.8-.6Zm5.6 0 .8.6-1.9 2.6-.8-.6 1.9-2.6Z',
        rule: 'evenodd',
    },
    Rock: { d: 'M5 2.5h6L14.5 7l-2 6.5h-9l-2-6.5L5 2.5Zm.8 1.6L3.3 7.3l3.4.9 1.8-4.1H5.8Zm4.6.3L8.6 8.4l4 .3-2.2-4.3Z', rule: 'evenodd' },
    Ghost: {
        d: 'M8 1.5a5 5 0 0 1 5 5V14l-1.7-1.3L9.7 14 8 12.7 6.3 14l-1.6-1.3L3 14V6.5a5 5 0 0 1 5-5ZM6 5.5a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z',
        rule: 'evenodd',
    },
    Dragon: { d: 'M8 1 14 8l-6 7-6-7 6-7Zm0 3.3L4.6 8 8 11.7 11.4 8 8 4.3Zm0 2.2L9.3 8 8 9.5 6.7 8 8 6.5Z', rule: 'evenodd' },
    Dark: { d: 'M10 1.5a6.5 6.5 0 1 0 4.5 11.2A5.2 5.2 0 0 1 10 1.5Z', rule: 'nonzero' },
    Steel: { d: 'M8 1.5l5.6 3.25v6.5L8 14.5l-5.6-3.25v-6.5L8 1.5Zm0 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z', rule: 'evenodd' },
    Fairy: {
        d: 'M8 1c.5 3.3 1.7 4.5 5 5-3.3.5-4.5 1.7-5 5-.5-3.3-1.7-4.5-5-5 3.3-.5 4.5-1.7 5-5Zm4.5 8.5c.2 1.4.7 1.9 2 2-1.3.2-1.8.7-2 2-.2-1.3-.7-1.8-2-2 1.3-.1 1.8-.6 2-2Z',
        rule: 'nonzero',
    },
};

/** A type the table does not list (`???`): a question mark. */
export const TYPE_GLYPH_UNKNOWN: TypeGlyph = {
    d: 'M6 5.5a2 2 0 1 1 3 1.7c-.8.5-1.3 1-1.3 2v.5h1.6v-.3c0-.5.3-.8.9-1.2A3.6 3.6 0 1 0 4.4 5.5H6Zm1.7 6h1.6v1.6H7.7v-1.6Z',
    rule: 'nonzero',
};

/**
 * A type's icon. Once the pixel strip has loaded (`TypeIconSheetService`,
 * art pass 2) it is the type's 16×16 pixel icon, drawn crisp with a gold
 * under-edge for the HUD; until then, or if it never loads, the vector
 * glyph in a round badge of the type's own colour (the chip's fill and
 * lettering, `typeChipColours`, so the glyph holds 4.5:1 on it).
 * Always decoration beside the type's name, which says it in words
 * (WCAG 1.4.1); the host is `aria-hidden`. Sized in `em` off its parent's
 * font, or by `--type-icon-size`.
 */
@Component({
    selector: 'app-type-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        class: 'type-icon',
        '[attr.data-type]': 'type()',
        '[class.pixel]': 'sheet.ready()',
        '[style.background]': 'sheet.ready() ? null : colours().fill',
        '[style.color]': 'colours().ink',
    },
    template: `
        @if (sheet.ready()) {
            <span
                class="px"
                [style.background-image]="'url(' + sheet.url + ')'"
                [style.background-size]="cells * 100 + '% 100%'"
                [style.background-position]="position()"
            ></span>
        } @else {
            <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
                <path fill="currentColor" [attr.fill-rule]="glyph().rule" [attr.d]="glyph().d" />
            </svg>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: none;
                box-sizing: border-box;
                width: var(--type-icon-size, 1.3em);
                height: var(--type-icon-size, 1.3em);
                border-radius: 50%;
                /* A light rim, so a dark type's badge (Dark, Ghost) still has
                   an edge on the night-blue card it sits on */
                box-shadow:
                    0 0 0 1px rgba(255, 255, 255, 0.55),
                    inset 0 -0.08em 0 rgba(0, 0, 0, 0.25);
                line-height: 1;
            }

            svg {
                display: block;
                width: 68%;
                height: 68%;
            }

            /* The pixel icon: no badge (the art carries its own outline),
               a touch larger than the badge so its 16 pixels stay whole
               at the HUD's base scale, and a gold under-edge */
            :host(.pixel) {
                width: var(--type-icon-pixel-size, calc(var(--type-icon-size, 1.3em) * 1.25));
                height: var(--type-icon-pixel-size, calc(var(--type-icon-size, 1.3em) * 1.25));
                border-radius: 0;
                box-shadow: none;
                filter: drop-shadow(0 1px 0 rgba(255, 215, 106, 0.55));
            }

            .px {
                display: block;
                width: 100%;
                height: 100%;
                background-repeat: no-repeat;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class TypeIconComponent {
    protected readonly sheet = inject(TypeIconSheetService);
    protected readonly cells = TYPE_ICON_ORDER.length;
    readonly type = input.required<string>();
    /** The type's cell on the strip, as a background position (0% first, 100% last). */
    protected readonly position = computed(() => `${(typeIconCell(this.type()) / (TYPE_ICON_ORDER.length - 1)) * 100}% 0`);
    protected readonly colours = computed(() => typeChipColours(this.type()));
    protected readonly glyph = computed(() => TYPE_GLYPHS[this.type()] ?? TYPE_GLYPH_UNKNOWN);
}
