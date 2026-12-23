import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { hasItemIcon } from '../../lib/items/item-icon';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { RegisteredSealComponent } from '../registered-seal/registered-seal.component';

/** What a held item looks like on a cell: none, a held one, or one stuck on. */
export type PokemonIconHeld = 'none' | 'held' | 'stuck';

/**
 * One Pokémon as a box cell's FACE: its portrait, a level badge, and a
 * marker for each fact a mainline box shows on the icon itself (doc 29 §6f).
 *
 * - **Lv** — bottom right, the number that decides between two of a species.
 *   Only when `level` is given: an adopter that prints the level beside the
 *   face (the Set Out footer, under the name) leaves it out, so the badge
 *   never hides the portrait to say the same thing twice (owner 2026-11-10).
 * - **Held item** — bottom left: the item's own picture when the adopter
 *   says which one (`heldItem`), a gem when it does not or the picture will
 *   not load. The 🔒 marks one a Sticky Trap glued on (doc 30 §1.4, the
 *   bag's marker), over the picture when there is one.
 * - **Guild seal** — top right, the rosette (`app-registered-seal`,
 *   glyph only). A different SHAPE from nothing, not a tint.
 * - **Party slot** — top left, a word chip (`LEAD`, `P1`), and ✨ beside it
 *   for a shiny, then ★ for a favorite (starred at Chansey, schema v13).
 * - **Copies** — right edge, between the seal and the level: ×N, how many of
 *   this Pokémon there are. Only when the adopter gives `copies` and there
 *   are two or more (Chansey's Duplicates filter).
 * - **Selected to set free** — a ✓ over the portrait and a dashed frame.
 * - **Cannot be set free** — an ⚓ over the portrait, for the story's two
 *   anchors while the adopter is choosing who to release.
 *
 * Every marker is a glyph or a word, never colour alone (WCAG 1.4.1), and
 * every one of them is `aria-hidden`: the face is a picture of facts the
 * cell's OWN accessible name already states in words, so a screen reader
 * hears them once, from the button that takes focus. That is why this is
 * the face and not the cell — the focusable control, its `ngGridCellWidget`
 * and its label stay in the adopter's template, where the grid can see them.
 *
 * Sized by its container (100% × 100%): the adopter's fixed cell is what
 * the icon grid measures (doc 29 §6c), so the face must never size itself.
 *
 * The first adopter was the register's box. Every Pokémon icon is drawn by
 * this one now: the three older hand-rolled faces adopted it on 2026-12-13
 * (`home-residents-dialog`, `travelling-pokemon-pane`,
 * `partner-select-dialog`). A large detail-pane portrait beside a name is
 * not an icon and keeps its own `<img>`.
 */
@Component({
    selector: 'app-pokemon-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, RegisteredSealComponent],
    host: {
        'aria-hidden': 'true',
        '[class.selected]': 'selected()',
    },
    template: `
        @if (portraitUrl(); as url) {
        <img class="art" [src]="url" alt="" />
        } @else {
        <span class="art placeholder">?</span>
        }
        @if (slot() || shiny() || favorite()) {
        <span class="corner top-left">
            @if (slot()) {
            <span class="slot">{{ slot() }}</span>
            }
            @if (shiny()) {
            <span class="shiny">✨</span>
            }
            @if (favorite()) {
            <span class="favorite">★</span>
            }
        </span>
        }
        @if (registered()) {
        <app-registered-seal class="corner top-right" [registered]="true" [glyphOnly]="true" />
        }
        @if (held() !== 'none') {
        <span class="corner bottom-left held" [class.stuck]="held() === 'stuck'">
            @if (held() === 'stuck') {
            <span class="lock">🔒</span>
            }
            @if (heldArt(); as id) {
            <app-item-icon class="held-art" [itemId]="id" (failed)="artFailed.set(true)" />
            } @else if (held() !== 'stuck') {
            <svg class="gem" viewBox="0 0 10 10" width="10" height="10" focusable="false">
                <path d="M5 0.6 L9.4 5 L5 9.4 L0.6 5 Z" fill="currentColor" />
                <path d="M5 2.6 L7.4 5 L5 7.4 L2.6 5 Z" fill="rgba(0, 0, 0, 0.45)" />
            </svg>
            }
        </span>
        }
        @if (level() !== null) {
        <span class="level">{{ levelText() }}</span>
        }
        @if (selected()) {
        <span class="check">✓</span>
        } @else if (anchored()) {
        <span class="check anchor">⚓</span>
        }
        <!-- After the ✓, so its shade does not dim the count while marking. -->
        @if ((copies() ?? 1) > 1) {
        <span class="copies">×{{ copies() }}</span>
        }
    `,
    styles: [
        `
            :host {
                position: relative;
                display: block;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                /* Explicit, for the reason ui-scale.config.ts gives: a pane
                   re-rounds 'normal' at every used size. The badges are a
                   handful of px tall and that rounding is their whole box. */
                line-height: 1.1;
            }

            .art {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .art.placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                opacity: 0.45;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .corner {
                position: absolute;
                display: flex;
                align-items: center;
                gap: 1px;
            }

            .top-left {
                top: 0;
                left: 0;
            }

            .top-right {
                top: 1px;
                right: 1px;
            }

            .bottom-left {
                bottom: 0;
                left: 1px;
            }

            .slot {
                padding: 0 2px;
                background: rgba(0, 0, 0, 0.7);
                border-radius: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(7px * var(--ui-font-scale, 1)));
                letter-spacing: 0.04em;
                color: var(--pmd-info);
            }

            .shiny {
                font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1)));
            }

            /* Gold on a dark halo: the star sits on whatever the portrait
               has in that corner, light or dark. */
            .favorite {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright);
                text-shadow:
                    0 0 1px #000,
                    0 0 2px #000;
            }

            .held {
                font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright);
            }

            /* The lock sits on top of the picture, not beside it: a row of
               both would reach the level badge in the other corner. */
            .held.stuck {
                flex-direction: column;
                align-items: flex-start;
            }

            /* The level badge's backing, so the sprite reads on any portrait. */
            .held-art {
                width: calc(16px * var(--ui-font-scale, 1));
                height: calc(16px * var(--ui-font-scale, 1));
                background: rgba(0, 0, 0, 0.65);
                border-radius: 2px;
            }

            .gem {
                width: calc(8px * var(--ui-font-scale, 1));
                height: calc(8px * var(--ui-font-scale, 1));
            }

            /* The level rides the icon rather than taking a line of its own,
               as home-residents' .level does. */
            .level {
                position: absolute;
                right: 1px;
                bottom: 0;
                padding: 0 1px;
                background: rgba(0, 0, 0, 0.65);
                border-radius: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1)));
                color: #ffe082;
            }

            /* The one edge no corner marker reaches: the seal is above it, the
               level below, and a stuck item's lock climbs the LEFT side. */
            .copies {
                position: absolute;
                top: 50%;
                right: 1px;
                transform: translateY(-50%);
                padding: 0 1px;
                background: rgba(0, 0, 0, 0.75);
                border-radius: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
                color: #fff;
            }

            /* Selected: a glyph over the portrait AND a dashed frame, so the
               state survives a colour-blind eye and a greyscale screen. */
            :host(.selected) {
                outline: 2px dashed var(--pmd-warn);
                outline-offset: -2px;
            }

            .check {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(0, 0, 0, 0.35);
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--pmd-warn);
            }

            .check.anchor {
                color: rgba(255, 255, 255, 0.85);
            }
        `,
    ],
})
export class PokemonIconComponent {
    /** The species portrait; absent (still loading, or no art) draws a "?". */
    readonly portraitUrl = input<string | undefined>(undefined);
    /** The badge's level; null draws no badge (the adopter states it in words). */
    readonly level = input<number | null>(null);
    private readonly trans = inject(TranslationService);

    /** The level badge in the player's language ("Lv12", "Nv12"). */
    protected levelText(): string {
        return String(this.trans.instant('common_units.level_compact', { level: this.level() }));
    }
    readonly shiny = input(false);
    readonly held = input<PokemonIconHeld>('none');
    /** Which item `held` is about, so the marker is its picture; null draws the gem. */
    readonly heldItem = input<string | null>(null);
    /** No link of this item's picture loaded; asked again when the item changes. */
    protected readonly artFailed = linkedSignal({ source: this.heldItem, computation: () => false });
    protected readonly heldArt = computed(() => {
        const id = this.heldItem();
        return id && !this.artFailed() && hasItemIcon(id) ? id : null;
    });
    readonly registered = input(false);
    /** Starred at Chansey (schema v13): a ★ in the top-left corner. */
    readonly favorite = input(false);
    /** How many of this Pokémon there are; null, or just the one, draws no badge. */
    readonly copies = input<number | null>(null);
    /** A party chip (`LEAD`, `P1`); empty for a Pokémon in the box. */
    readonly slot = input('');
    /** Marked to be set free (the register's select mode). */
    readonly selected = input(false);
    /** Refused a selection — the hero and partner anchor the story. */
    readonly anchored = input(false);
}
