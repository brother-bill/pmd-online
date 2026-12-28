import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { hasItemIcon } from '../../lib/items/item-icon';
import { itemNameText } from '../../lib/items/item-name';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import type { PortraitSubject } from '../../lib/portraits/species-portrait';
import { ItemIconComponent } from '../item-icon/item-icon.component';
import { PokemonIconComponent } from '../pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../species-art-note/species-art-cache';

/** One thing on a side of a trade, as the header lists it. */
export type TradeSummaryLine =
    /** A pile from the bag: its icon and "Oran Berry ×3". */
    | { readonly kind: 'item'; readonly itemId: string; readonly qty: number }
    /**
     * A Pokémon: its portrait and "Eevee, Lv. 12" (or just the species when
     * the level is not known). `portrait` is that Pokémon's own face
     * (`portraitOf`), so a shiny on the table shows its shiny portrait.
     */
    | {
          readonly kind: 'pokemon';
          readonly species: string;
          readonly level: number | null;
          readonly portrait: PortraitSubject;
      }
    /** A piece of the packs' home, or a wall or a floor of it: the packs' own picture and "Chair ×2". */
    | { readonly kind: 'piece'; readonly name: string; readonly picture: string | null; readonly qty: number }
    /** Money, with the shop header's coin: "💰 500 Poké". */
    | { readonly kind: 'poke'; readonly amount: number }
    /** A line the caller has already written, such as "3 more items". */
    | { readonly kind: 'count'; readonly label: string };

/**
 * Where the trade stands. The TEXT is what the player reads, already in
 * their language; the tone adds a glyph and a color beside it, never instead
 * of it (WCAG 1.4.1).
 */
export type TradeSummaryTone = 'idle' | 'waiting' | 'ready' | 'done' | 'refused';

export interface TradeSummaryStatus {
    readonly text: string;
    readonly tone: TradeSummaryTone;
}

/** "Step 2 of 3: Choose what you give". The name is already translated. */
export interface TradeSummaryStep {
    readonly index: number;
    readonly total: number;
    readonly name: string;
}

/** The glyph each tone puts before the status words; idle has none. */
export const TRADE_SUMMARY_TONE_GLYPH: Readonly<Record<TradeSummaryTone, string>> = {
    idle: '',
    waiting: '⏳',
    ready: '✓',
    done: '🤝',
    refused: '✕',
};

/**
 * The stand-in for an item with no bag icon, or one whose every link failed.
 * A parcel, never a "?": the name beside it already says what it is, and a
 * question mark read as "unknown item" in a trade, which it is not.
 */
export const TRADE_SUMMARY_ITEM_GLYPH = '📦';

let nextId = 0;

/**
 * The step header of a trade (the Trade Post in town and the party trade
 * table): what you give, what you get, who with, and where it stands, in
 * four cells. Display only: nothing in it takes focus or a press, which is
 * why it is a shared component and not an ngx-ui primitive.
 *
 * - One `section`, named by a visually hidden heading, so a screen reader
 *   can jump to it and hear "Trade summary". Each cell is its own `dl`: the
 *   cell's name is the `dt`, and each line of that side is a `dd`.
 * - Item lines draw `ItemIconComponent` and fall back to a glyph (the item
 *   tile's treatment, `TRADE_SUMMARY_ITEM_GLYPH`) when there is no art.
 *   Pokémon lines draw `app-pokemon-icon` with a portrait found by dex
 *   number and forme (`SpeciesArtCache`, over `loadSpeciesPortraitUrl`'s
 *   lookup). Poké is the shop header's coin line, in gold. All art is
 *   `aria-hidden`; the words say everything.
 * - An empty side reads an authored line (`story.tradeSummary.empty.*`), or
 *   the caller's own through `emptyGive` / `emptyGet`.
 * - It sits in a dialog pane (screen space, zoomed): real px, an explicit
 *   unitless line-height on all its text, no viewport units. The cells are
 *   two by two in a narrow pane (a 390px phone) and one row of four from
 *   560px of the pane's own width up (a container query, so it follows the
 *   pane and not the window).
 * - `compact`: the same four cells, shorter, for a dialog whose list under
 *   the header needs the height (the Trade Post on a landscape window, where
 *   every 16:9 screen gives the pane the same ~331 authored px). The cells'
 *   padding and gaps halve and the art goes from 24 to 16 px, so a cell of
 *   two lines is 55.6 px instead of 73.6. Every word stays.
 */
@Component({
    selector: 'app-pmd-trade-summary',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet, TranslatePipe, ItemIconComponent, PokemonIconComponent],
    host: {
        '[class.compact]': 'compact()',
    },
    template: `
        <section class="summary" [attr.aria-labelledby]="headingId">
            <h3 class="sr-only" [id]="headingId">{{ 'story.tradeSummary.heading' | translate }}</h3>
            @if (step(); as s) {
            <p class="step" data-field="step">
                {{ 'story.tradeSummary.step' | translate: { index: s.index, total: s.total, name: s.name } }}
            </p>
            }
            <div class="cells">
                <dl class="cell" data-field="give">
                    <dt>{{ 'story.tradeSummary.give' | translate }}</dt>
                    @for (line of give(); track $index) {
                    <ng-container *ngTemplateOutlet="lineTpl; context: { $implicit: line }" />
                    } @empty {
                    <dd class="empty">{{ emptyGive() ?? ('story.tradeSummary.empty.give' | translate) }}</dd>
                    }
                </dl>
                <dl class="cell" data-field="get">
                    <dt>{{ 'story.tradeSummary.get' | translate }}</dt>
                    @for (line of get(); track $index) {
                    <ng-container *ngTemplateOutlet="lineTpl; context: { $implicit: line }" />
                    } @empty {
                    <dd class="empty">{{ emptyGet() ?? ('story.tradeSummary.empty.get' | translate) }}</dd>
                    }
                </dl>
                <dl class="cell" data-field="with">
                    <dt>{{ 'story.tradeSummary.with' | translate }}</dt>
                    @if (with(); as who) {
                    <dd class="who">{{ who }}</dd>
                    } @else {
                    <dd class="empty">{{ 'story.tradeSummary.withNobody' | translate }}</dd>
                    }
                </dl>
                <dl class="cell" data-field="status">
                    <dt>{{ 'story.tradeSummary.status' | translate }}</dt>
                    <dd class="status" [attr.data-tone]="status().tone">
                        @if (toneGlyph(); as glyph) {
                        <span class="tone-glyph" aria-hidden="true">{{ glyph }}</span>
                        }
                        <span class="status-text">{{ status().text }}</span>
                    </dd>
                </dl>
            </div>
        </section>

        <ng-template #lineTpl let-line>
            <dd class="line" [attr.data-kind]="line.kind">
                @switch (line.kind) {
                @case ('item') {
                <span class="art" aria-hidden="true">
                    @if (hasIcon(line.itemId)) {
                    <app-item-icon class="icon" [itemId]="line.itemId" (failed)="iconFailed(line.itemId)" />
                    } @else {
                    <span class="glyph">{{ itemGlyph }}</span>
                    }
                </span>
                <span class="label">{{ 'story.tradeSummary.line.item' | translate: { name: itemName(line.itemId), qty: line.qty } }}</span>
                }
                @case ('piece') {
                <span class="art" aria-hidden="true">
                    @if (line.picture && !brokenIcons().has(line.picture)) {
                    <img class="picture" alt="" [src]="line.picture" (error)="iconFailed(line.picture)" />
                    } @else {
                    <span class="glyph">{{ itemGlyph }}</span>
                    }
                </span>
                <span class="label">{{ 'story.tradeSummary.line.item' | translate: { name: line.name, qty: line.qty } }}</span>
                }
                @case ('pokemon') {
                <span class="art" aria-hidden="true">
                    <app-pokemon-icon [portraitUrl]="art.url(line.portrait) ?? undefined" [shiny]="line.portrait.shiny" />
                </span>
                <span class="label">
                    @if (line.level !== null) {
                    {{ 'story.tradeSummary.line.pokemonLevel' | translate: { species: line.species, level: line.level } }}
                    } @else {
                    {{ 'story.tradeSummary.line.pokemon' | translate: { species: line.species } }}
                    }
                </span>
                }
                @case ('poke') {
                <span class="label poke">
                    <span class="coin" aria-hidden="true">💰</span>
                    {{ 'story.tradeSummary.line.poke' | translate: { amount: line.amount } }}
                </span>
                }
                @default {
                <span class="label">{{ line.label }}</span>
                }
                }
            </dd>
        </ng-template>
    `,
    styles: [
        `
            /* Real px throughout: this sits in a dialog pane, whose zoom
               does the magnifying (the font scale is 1 there; the factor is
               the house pattern every pane component carries). Every text
               box states its line-height, because a pane re-rounds 'normal'
               at every used size. */
            :host {
                display: block;
                container: trade-summary / inline-size;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .summary {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .step {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            /* Two by two by default (a phone's pane), one row of four once
               the pane has the room. */
            .cells {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 8px;
            }

            @container trade-summary (min-width: 560px) {
                .cells {
                    grid-template-columns: repeat(4, minmax(0, 1fr));
                }
            }

            .cell {
                display: flex;
                flex-direction: column;
                gap: 4px;
                min-width: 0;
                margin: 0;
                padding: 6px 8px;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.18);
                border-radius: var(--ui-radius-sm);
            }

            dt {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.8;
            }

            dd {
                margin: 0;
                min-width: 0;
                line-height: 1.2;
                overflow-wrap: anywhere;
            }

            .line {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .art {
                display: flex;
                flex: 0 0 auto;
                align-items: center;
                justify-content: center;
                width: 24px;
                height: 24px;
                image-rendering: pixelated;
            }

            .art .icon {
                width: 100%;
                height: 100%;
            }

            /* A photograph of a model, not pixel art. */
            .picture {
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: auto;
            }

            /* The item tile's stand-in: a glyph Pokemon-MD does not have,
               so the fallback face draws it, in a box of its own. */
            .glyph {
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .label {
                min-width: 0;
                line-height: 1.2;
            }

            /* The shop header's coin line. 💰 is a fallback-face glyph. */
            .poke {
                color: var(--pmd-gold-bright);
                font-variant-numeric: tabular-nums;
            }

            .empty {
                opacity: 0.75;
                font-style: italic;
            }

            .status {
                display: flex;
                align-items: baseline;
                gap: 4px;
            }

            /* Shorter cells, every word kept: half the padding and the gaps,
               and 16px art. A cell of two lines (the stall's item and its
               fee) is 2 + 6 + 13.2 + 2 + 16 + 2 + 14.4 = 55.6 px, not 73.6. */
            :host(.compact) .summary {
                gap: 3px;
            }

            :host(.compact) .cell {
                gap: 2px;
                padding: 3px 8px;
            }

            :host(.compact) .line {
                gap: 4px;
            }

            :host(.compact) .art {
                width: 16px;
                height: 16px;
            }

            :host(.compact) .glyph {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .tone-glyph {
                flex: 0 0 auto;
                line-height: 1.2;
            }

            /* Color is the third signal, after the words and the glyph. */
            .status[data-tone='waiting'] {
                color: var(--pmd-info);
            }

            .status[data-tone='ready'],
            .status[data-tone='done'] {
                color: var(--pmd-ok);
            }

            .status[data-tone='refused'] {
                color: var(--pmd-warn);
            }
        `,
    ],
})
export class PmdTradeSummaryComponent {
    /** What the player hands over. */
    readonly give = input<readonly TradeSummaryLine[]>([]);
    /** What the player receives. */
    readonly get = input<readonly TradeSummaryLine[]>([]);
    /** Who the trade is with, as a name or a label; null reads "No one yet". */
    readonly with = input<string | null>(null);
    readonly status = input.required<TradeSummaryStatus>();
    /** "Step n of m: name" above the cells; null shows none. */
    readonly step = input<TradeSummaryStep | null>(null);
    /** The caller's own empty-side lines, already translated; null keeps the authored default. */
    readonly emptyGive = input<string | null>(null);
    readonly emptyGet = input<string | null>(null);
    /** Shorter cells for a dialog whose list needs the height; the words are the same. */
    readonly compact = input(false);

    private readonly trans = inject(TranslateService);
    protected readonly headingId = `pmd-trade-summary-${nextId++}`;
    protected readonly itemGlyph = TRADE_SUMMARY_ITEM_GLYPH;
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    protected readonly toneGlyph = computed(() => TRADE_SUMMARY_TONE_GLYPH[this.status().tone]);

    /** Item ids whose every icon link failed: they draw the glyph instead. */
    protected readonly brokenIcons = signal(new Set<string>());

    constructor() {
        effect(() => {
            const subjects = [...this.give(), ...this.get()].flatMap(line =>
                line.kind === 'pokemon' ? [line.portrait] : [],
            );
            // Never rejects: a lookup that fails resolves to no portrait.
            if (subjects.length > 0) void this.art.load(subjects);
        });
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    /** In the player's language; the lines carry ids. */
    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => String(this.trans.instant(key, params)));
    }
}
