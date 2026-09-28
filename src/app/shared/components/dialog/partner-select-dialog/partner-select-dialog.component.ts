import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../cursor-list/pmd-icon-grid.directive';
import { PARTNER_CANDIDATES } from '../../../config/partner-registry';
import { getPMDSpriteInfo } from '../../../lib/pokemon-data';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';

export interface PartnerSelectData {
    /** The quiz-assigned starter — can't also be the partner. */
    excludeSpecies: string;
}

interface PartnerCard {
    species: string;
    dexId: string;
    portraitUrl: string | null;
}

/**
 * One-time partner pick after the first personality quiz (doc 13 §2: the
 * quiz yields a starter PAIR — the second pokemon is the Partner, the
 * story's emotional center). No cancel: the player must choose. Closes
 * with the chosen species name.
 *
 * ## An icon grid, like the residents dialog
 *
 * It was a `role="listbox"` of buttons with no arrow handling of its own,
 * reachable only through the dialog walk — which is one-dimensional, so a
 * three-up grid of thirty cards was thirty presses of Down in DOM order and
 * the second row was never "one Down away". It is now `appPmdIconGrid`, the
 * same primitive the residents dialog puts its Pokémon portraits on (doc 29
 * §6c): `@angular/aria`'s grid owns the arrows and the single tab stop, and
 * the directive adds the measured window and the page turn. The d-pad
 * arrives as those same arrow keys (`DialogService` forwards it to any
 * `role="grid"`), and A clicks the focused card — no pad registration here.
 *
 * ## Two steps, on purpose
 *
 * Pressing a card CHOOSES it and moves focus to "Team up with …!"; pressing
 * that confirms. The pick is permanent and the dialog has no cancel, so one
 * Enter on the wrong card must not be the whole decision — and the confirm
 * button naming the chosen species is where a screen reader hears the
 * choice read back before it is made. A mouse or touch player gets the same
 * two presses they always had.
 */
@Component({
    selector: 'app-partner-select-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorRailComponent,
        PmdIconGridDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
    ],
    template: `
        <app-pmd-dialog-frame
            [title]="t('story.partner_select.title')"
            [subtitle]="t('story.partner_select.subtitle')"
            size="full"
            scroll="none">
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #grid="appPmdIconGrid"
                [appPmdIconGrid]="cards()"
                [ariaLabel]="t('story.partner_select.candidates')">
                @for (row of grid.rows(); track row.index) {
                <li class="grid-row" ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item.species) {
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <!-- The name is the button's own text, so it is
                             also its accessible name; aria-pressed carries
                             the choice, which the gold border only shows. -->
                        <button
                            type="button"
                            class="card"
                            ngGridCellWidget
                            [class.pmd-cursor-active]="slot.active"
                            [class.selected]="selected() === slot.item.species"
                            [attr.aria-pressed]="selected() === slot.item.species"
                            (pointerenter)="grid.hover($event, slot.index)"
                            (focus)="grid.pointTo(slot.index)"
                            (click)="select(slot.item.species)">
                            @if (slot.item.portraitUrl) {
                            <img class="card-portrait" [src]="slot.item.portraitUrl" alt="" />
                            } @else {
                            <span class="card-portrait placeholder" aria-hidden="true">?</span>
                            }
                            <span class="card-name">{{ slot.item.species }}</span>
                        </button>
                    </span>
                    }
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="grid" />
            <!-- aria-disabled, never [disabled]: the prompt stays a stop in
                 the walk, so a screen reader or a pad player who reaches it
                 first hears what to do, and pressing it hands them back to
                 the grid instead of doing nothing. -->
            <button
                #confirmButton
                type="button"
                pmdDialogFooter
                class="pmd-button pmd-button--primary confirm"
                [class.blocked]="!selected()"
                [attr.aria-disabled]="selected() ? null : 'true'"
                (click)="confirm()">
                {{
                    selected()
                        ? t('story.partner_select.confirm', { name: selected()! })
                        : t('story.partner_select.prompt')
                }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* One cell size for the whole dialog, so the directive's
               measurement and these rules cannot drift apart. The pane is
               screen space, where --ui-font-scale is 1; stating it keeps the
               card the same physical size if the dialog is ever mounted in
               the overlay instead. */
            app-pmd-dialog-frame {
                --partner-cell-w: calc(84px * var(--ui-font-scale, 1));
                --partner-cell-h: calc(88px * var(--ui-font-scale, 1));
                --partner-gap: calc(6px * var(--ui-font-scale, 1));
            }

            /* size="full" for the residents dialog's reason: a grid of
               portraits is a workspace, and at 1920x1080 (pane zoom 3) the
               old 440px-wide, 72dvh frame left the body room for ONE row of
               cards. Full gives it two rows of six, and pages the rest. */

            /* The grid host. No flex or overflow here: the directive
               host-binds flex 1 1 0, min-height 0 and overflow hidden, so
               the measured box is what the frame body had left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--partner-gap);
            }

            /* Uniform and never wrapping: a wrapped row is a row of a
               different height, which desynchronises the measured window
               from what it measured (doc 29 §6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--partner-gap);
                flex: 0 0 auto;
            }

            /* A FIXED box, which is what makes the column count measurable.
               Padding 0: the cell delegates its tab stop to the card and
               never takes the ring itself, so the clearance floor belongs to
               the button inside it. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                width: var(--partner-cell-w);
                height: var(--partner-cell-h);
                padding: 0;
            }

            .card {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 2px;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                padding: var(--pmd-ring-clearance);
                background: rgba(255, 255, 255, 0.06);
                border: 2px solid rgba(255, 255, 255, 0.25);
                border-radius: 6px;
                color: white;
                font-family: inherit;
                cursor: pointer;
            }

            .card:hover {
                border-color: rgba(255, 255, 255, 0.6);
            }

            /* The cursor cell, so the window's position is visible at a
               glance — alongside the focus ring, never instead of it. */
            .card.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.16);
                border-color: rgba(128, 216, 255, 0.65);
            }

            /* The chosen card. After the cursor rule, so a card that is both
               reads as chosen; the confirm button says it in words. */
            .card.selected {
                border-color: var(--pmd-gold-bright);
                background: rgba(255, 213, 79, 0.16);
            }

            .card-portrait {
                flex: 0 0 auto;
                width: calc(52px * var(--ui-font-scale, 1));
                height: calc(52px * var(--ui-font-scale, 1));
                image-rendering: pixelated;
                border-radius: 4px;
            }

            .card-portrait.placeholder {
                display: grid;
                place-items: center;
                background: rgba(255, 255, 255, 0.1);
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .card-name {
                max-width: 100%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .confirm {
                margin-top: 8px;
                padding: 10px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .confirm.blocked {
                opacity: 0.6;
                cursor: default;
            }
        `,
    ],
})
export class PartnerSelectDialogComponent {
    private readonly dialogRef = inject<DialogRef<string>>(DialogRef);
    private readonly data = inject<PartnerSelectData>(DIALOG_DATA);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);

    private readonly grid = viewChild<PmdIconGridDirective<PartnerCard>>('grid');
    private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');

    protected readonly selected = signal<string | null>(null);
    private readonly portraitUrls = signal<ReadonlyMap<string, string>>(new Map());

    private readonly candidates = PARTNER_CANDIDATES.filter(
        s => s.toLowerCase() !== this.data.excludeSpecies.toLowerCase(),
    );

    protected readonly cards = computed((): PartnerCard[] => {
        const urls = this.portraitUrls();
        return this.candidates.map(species => ({
            species,
            dexId: getPMDSpriteInfo(species).spriteId,
            portraitUrl: urls.get(species) ?? null,
        }));
    });

    constructor() {
        void this.loadPortraits();
    }

    /**
     * Choose a card and hand focus to the confirm button, which now reads
     * "Team up with …!". After the render, because the button's text is
     * what is announced when focus lands and it changes in this same turn.
     */
    protected select(species: string): void {
        this.selected.set(species);
        afterNextRender(() => this.confirmButton()?.nativeElement.focus(), {
            injector: this.injector,
        });
    }

    protected confirm(): void {
        const pick = this.selected();
        if (pick) {
            this.dialogRef.close(pick);
            return;
        }
        // Nothing chosen yet: back to the cards rather than a dead press.
        this.grid()?.focusCursor();
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Best-effort card portraits; a missing one degrades to a placeholder. */
    private async loadPortraits(): Promise<void> {
        await Promise.all(
            this.candidates.map(async species => {
                try {
                    const id = getPMDSpriteInfo(species).spriteId;
                    const { variant } = await this.portraits.getTraitsForVariant(id);
                    if (!variant || variant.traits.length === 0) return;
                    const trait =
                        variant.traits.find(t => t.toLowerCase() === 'normal') ??
                        variant.traits[0];
                    await this.portraits.preloadTraits(id, variant, [trait]);
                    this.portraitUrls.update(m =>
                        new Map(m).set(species, this.portraits.buildImageUrl(id, variant, trait)),
                    );
                } catch {
                    /* placeholder card */
                }
            }),
        );
    }
}
