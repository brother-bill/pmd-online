import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import type { TypeName } from '@pkmn/data';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { TYPE_LABEL_KEYS } from '../../../../../shared/config/type-labels.config';
import { getPMDSpecies, rollGender, speciesGenders } from '../../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl } from '../../../../../shared/lib/portraits/species-portrait';
import { QUIZ_STARTER_SPECIES } from '../../../scenes/personality-quiz/quiz-sitting';

export interface StarterChoiceData {
    /** The nature as the player reads it (`natures.<Nature>`). */
    readonly natureLabel: string;
    /** The two Pokémon that nature suits (`quizStarterPair`), in the table's order. */
    readonly pair: readonly [string, string];
}

/** A gender the confirm step can offer: the save's own spelling. */
export type StarterGender = 'M' | 'F';

/**
 * What the player chose. The dialog has no cancel, so it always closes with
 * a species: one of the pair, or any of the full list. `gender` is the one
 * shown on the confirm step (the player's pick where the species has both,
 * the species' own where it has one) and is absent for a genderless species.
 */
export interface StarterChoiceResult {
    readonly species: string;
    readonly gender?: StarterGender;
}

interface StarterCard {
    readonly species: string;
    readonly types: string;
    readonly portraitUrl: string | null;
    /** One of the nature's pair: the full list marks it "Suggested for you". */
    readonly suggested: boolean;
}

/**
 * The personality quiz's starter choice (owner 2026-12-02: "i want people to
 * get skitty/eevee/vulpix as their hero starter … we could give both options
 * to players to choose from rather than asking them for gender?"). Every
 * nature suits two Pokémon, the original games' boy and girl columns, and the
 * player picks which one they are.
 *
 * ## Neither, let me choose
 *
 * Under the two cards sits a quieter third action that opens every starter
 * (`QUIZ_STARTER_SPECIES`: the nineteen of the pairs and every partner of the
 * Mystery Dungeon games, thirty) in one grid, the nature's two marked
 * "Suggested for you" (owner 2026-12-02: "lets people pick their starters if
 * they don't like what they got from the quiz … should be available to
 * everyone right away", and "why can't the other partners be starters
 * too?"). The grid is `appPmdIconGrid`, the partner pick's
 * primitive: `@angular/aria`'s grid owns the arrows and the single tab stop,
 * the d-pad arrives as those arrows (`DialogService` forwards it to any
 * `role="grid"`), and a page that does not fit turns with the rail, so
 * nothing is ever clipped. Back returns to the two cards.
 *
 * ## Two steps, like the partner pick
 *
 * Pressing a card CHOOSES it and asks "Start as …?" with Yes and Choose
 * again, Yes holding the focus. The pick is the player's body for the whole
 * story and the dialog has no cancel, so one mis-tap is never the decision;
 * Choose again hands the focus back to the card.
 *
 * ## Gender, on the confirm step only
 *
 * The quiz asks no gender question. A species that can be either shows Male
 * and Female on the confirm step, the gender rolled from the species' ratio
 * (`rollGender`) already pressed, so a player who does not care changes
 * nothing; one with a single gender (or none) shows no choice at all. What
 * the step shows is what `completeQuiz` registers.
 */
@Component({
    selector: 'app-starter-choice-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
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
            [class.pair]="view() === 'pair'"
            [title]="t('personality_quiz.choice.title')"
            [subtitle]="view() === 'pair'
                ? t('personality_quiz.choice.prompt', { nature: data.natureLabel })
                : t('personality_quiz.choice.grid_prompt')"
            [size]="view() === 'grid' ? 'full' : 'auto'"
            [scroll]="view() === 'grid' ? 'none' : 'body'"
            [fillBody]="view() === 'grid' ? 'rest' : 'screen'">
            @if (view() === 'pair') {
            <ul class="cards" [attr.aria-label]="t('personality_quiz.choice.candidates', { nature: data.natureLabel })">
                @for (card of pairCards(); track card.species; let i = $index) {
                    <li>
                        <!-- The name and the type are the button's own text, so
                             they are its accessible name too; aria-pressed
                             carries the choice, which ngx-ui's card paints. -->
                        <button
                            #card
                            type="button"
                            libGameBtn
                            variant="card"
                            class="card"
                            [attr.data-species]="card.species"
                            [attr.aria-pressed]="selected() === card.species"
                            [attr.cdkFocusInitial]="i === 0 ? '' : null"
                            (click)="choose(card.species)">
                            @if (card.portraitUrl) {
                                <img class="portrait" [src]="card.portraitUrl" alt="" />
                            } @else {
                                <span class="portrait placeholder" aria-hidden="true">?</span>
                            }
                            <span class="words">
                                <span class="name">{{ card.species }}</span>
                                <span class="types">{{ t('personality_quiz.choice.types', { types: card.types }) }}</span>
                            </span>
                        </button>
                    </li>
                }
            </ul>
            } @else {
            <ul
                class="grid"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #grid="appPmdIconGrid"
                [appPmdIconGrid]="allCards()"
                [ariaLabel]="t('personality_quiz.choice.grid_candidates')">
                @for (row of grid.rows(); track row.index) {
                <li class="grid-row" ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item.species) {
                    <span class="cell" ngGridCell [colIndex]="slot.column">
                        <!-- Name, type and the suggestion are the button's
                             own text, so a screen reader hears all three. -->
                        <button
                            type="button"
                            libGameBtn
                            variant="card"
                            class="tile"
                            ngGridCellWidget
                            [attr.data-species]="slot.item.species"
                            [attr.aria-pressed]="selected() === slot.item.species"
                            (pointerenter)="grid.hover($event, slot.index)"
                            (focus)="grid.pointTo(slot.index)"
                            (click)="choose(slot.item.species)">
                            @if (slot.item.portraitUrl) {
                            <img class="tile-portrait" [src]="slot.item.portraitUrl" alt="" />
                            } @else {
                            <span class="tile-portrait placeholder" aria-hidden="true">?</span>
                            }
                            <span class="words">
                                <span class="tile-name">{{ slot.item.species }}</span>
                                <span class="tile-types">{{ slot.item.types }}</span>
                                @if (slot.item.suggested) {
                                <span class="suggested">{{ t('personality_quiz.choice.suggested') }}</span>
                                }
                            </span>
                        </button>
                    </span>
                    }
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="grid" />
            }
            <!-- The frame's footer, outside the scrolling body, so the cards
                 stay in view while it asks. The slot element is always
                 there (projection cannot reach into an @if); before a pick
                 it holds the hint and the way to the other view. -->
            <div pmdDialogFooter class="confirm" aria-live="polite">
                @if (selected(); as name) {
                    <p class="question">{{ t('personality_quiz.choice.confirm', { name }) }}</p>
                    <!-- One row: the frame caps its footer at 30dvh, and a
                         gender row of its own pushed Choose again out of the
                         pane at 1280x720 (e2e, 2026-12-02). The toggle comes
                         first in the walk, so Up or Shift+Tab from Yes reaches it. -->
                    <div class="answers">
                    @if (genderOptions().length > 1) {
                    <div class="genders" role="group" [attr.aria-label]="t('personality_quiz.choice.gender')">
                        @for (option of genderOptions(); track option) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="gender"
                            [attr.data-gender]="option"
                            [attr.aria-pressed]="gender() === option"
                            (click)="gender.set(option)">
                            {{ t(option === 'M' ? 'personality_quiz.choice.male' : 'personality_quiz.choice.female') }}
                        </button>
                        }
                    </div>
                    }
                        <button #yes type="button" libGameBtn class="yes" (click)="confirm()">
                            {{ t('personality_quiz.choice.yes') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="back" (click)="chooseAgain()">
                            {{ t('personality_quiz.choice.back') }}
                        </button>
                    </div>
                } @else {
                    <p class="hint">{{ t('personality_quiz.choice.hint') }}</p>
                    @if (view() === 'pair') {
                    <button #neither type="button" libGameBtn variant="ghost" class="neither" (click)="openGrid()">
                        {{ t('personality_quiz.choice.neither') }}
                    </button>
                    } @else {
                    <button #gridBack type="button" libGameBtn variant="secondary" class="grid-back" (click)="closeGrid()">
                        {{ t('personality_quiz.choice.grid_back') }}
                    </button>
                    }
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and an explicit unitless
               line-height for every line of text. The two cards keep the
               narrow frame; the grid view is size full, the partner pick's
               workspace, so its window gets every row the screen can spare.
               On a phone its body is what the column has left (fillBody
               rest), so Back and the confirm row stay on the same screen,
               and a 150px tile puts two columns on a 360px phone. */
            app-pmd-dialog-frame.pair {
                width: 520px;
            }

            app-pmd-dialog-frame {
                --starter-cell-w: 150px;
                --starter-cell-h: 72px;
                --starter-gap: 6px;
            }

            .cards {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 12px;
            }

            /* Portrait beside the words, so the card is one portrait tall
               and the "Start as …?" row fits under both cards without the
               body scrolling at 1280x720 (probe 2026-12-02: stacked, the
               cards scrolled half out of view once the question opened). */
            .card {
                display: flex;
                flex-direction: row;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                width: 100%;
                min-height: 44px;
                padding: 8px;
                text-align: start;
            }

            .portrait {
                flex: 0 0 auto;
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
                border-radius: 4px;
            }

            .portrait.placeholder,
            .tile-portrait.placeholder {
                display: grid;
                place-items: center;
                background: rgba(255, 255, 255, 0.1);
                font-size: 1.5rem;
                line-height: 1;
            }

            .words {
                display: flex;
                flex-direction: column;
                gap: 4px;
                min-width: 0;
            }

            .name {
                font-size: 1rem;
                line-height: 1.2;
            }

            .types {
                font-size: 0.8125rem;
                line-height: 1.2;
                opacity: 0.85;
            }

            /* The grid host. No flex or overflow here: the directive
               host-binds flex 1 1 0, min-height 0 and overflow hidden, so
               the measured box is what the frame body had left. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--starter-gap);
            }

            /* Uniform and never wrapping, so the measured window matches
               what it measured (doc 29 §6.1). */
            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--starter-gap);
                flex: 0 0 auto;
            }

            /* A FIXED box, which is what makes the column count measurable. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                width: var(--starter-cell-w);
                height: var(--starter-cell-h);
                padding: 0;
            }

            .tile {
                display: flex;
                flex-direction: row;
                align-items: center;
                gap: 6px;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                padding: var(--lib-game-ring-clearance);
                text-align: start;
            }

            .tile-portrait {
                flex: 0 0 auto;
                width: 48px;
                height: 48px;
                image-rendering: pixelated;
                border-radius: 4px;
            }

            .tile .words {
                gap: 2px;
            }

            .tile-name,
            .tile-types,
            .suggested {
                max-width: 100%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .tile-name {
                font-size: 0.875rem;
                line-height: 1.2;
            }

            .tile-types {
                font-size: 0.75rem;
                line-height: 1.2;
                opacity: 0.85;
            }

            .suggested {
                font-size: 0.75rem;
                line-height: 1.2;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .hint {
                margin: 6px 0;
                font-size: 0.8125rem;
                line-height: 1.3;
                text-align: center;
                opacity: 0.85;
            }

            .neither,
            .grid-back {
                display: block;
                min-height: 44px;
                margin: 0 auto 4px;
                padding: 8px 16px;
                font-size: 0.8125rem;
                line-height: 1.2;
            }

            .question {
                margin: 6px 0;
                font-size: 0.9375rem;
                line-height: 1.3;
                text-align: center;
            }

            .answers {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                justify-content: center;
            }

            .genders {
                display: flex;
                gap: 4px;
                margin-inline-end: 8px;
            }

            .answers button {
                min-height: 44px;
                padding: 8px 12px;
                font-size: 0.875rem;
                line-height: 1.2;
            }
        `,
    ],
})
export class StarterChoiceDialogComponent {
    private readonly dialogRef = inject<DialogRef<StarterChoiceResult>>(DialogRef);
    protected readonly data = inject<StarterChoiceData>(DIALOG_DATA);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);

    private readonly cardButtons = viewChildren<ElementRef<HTMLButtonElement>>('card');
    private readonly yesButton = viewChild<ElementRef<HTMLButtonElement>>('yes');
    private readonly neitherButton = viewChild<ElementRef<HTMLButtonElement>>('neither');
    private readonly grid = viewChild<PmdIconGridDirective<StarterCard>>('grid');

    /** The nature's two cards, or every starter (after "Neither, let me choose"). */
    protected readonly view = signal<'pair' | 'grid'>('pair');
    protected readonly selected = signal<string | null>(null);
    protected readonly gender = signal<StarterGender | null>(null);
    private readonly portraitUrls = signal<ReadonlyMap<string, string>>(new Map());
    /** One roll per species per sitting, so Choose again shows the same preselection. */
    private readonly rolled = new Map<string, StarterGender | null>();

    protected readonly pairCards = computed((): StarterCard[] => this.cardsFor(this.data.pair, this.portraitUrls()));
    protected readonly allCards = computed((): StarterCard[] => this.cardsFor(QUIZ_STARTER_SPECIES, this.portraitUrls()));

    /** Male and Female where the chosen species can be either; nothing otherwise. */
    protected readonly genderOptions = computed((): readonly StarterGender[] => {
        const species = this.selected();
        return species ? speciesGenders(species) : [];
    });

    constructor() {
        void this.loadPortraits(this.data.pair).then(() => this.loadPortraits(QUIZ_STARTER_SPECIES));
    }

    /** Choose a card and ask "Start as …?", its gender preselected, focus on Yes once it has rendered. */
    protected choose(species: string): void {
        this.selected.set(species);
        this.gender.set(this.rolledGender(species));
        afterNextRender(() => this.yesButton()?.nativeElement.focus(), { injector: this.injector });
    }

    protected confirm(): void {
        const species = this.selected();
        if (!species) return;
        const gender = this.gender();
        this.dialogRef.close(gender ? { species, gender } : { species });
    }

    /** Back to the cards, on the one that was chosen, with nothing chosen. */
    protected chooseAgain(): void {
        const was = this.selected();
        this.selected.set(null);
        this.gender.set(null);
        if (this.view() === 'grid') {
            // The grid's cursor is still on the card that was chosen.
            this.grid()?.focusCursor();
            return;
        }
        const index = Math.max(0, this.data.pair.indexOf(was ?? ''));
        afterNextRender(() => this.cardButtons()[index]?.nativeElement.focus(), { injector: this.injector });
    }

    /** "Neither, let me choose": every starter, the cursor on the first. */
    protected openGrid(): void {
        this.selected.set(null);
        this.view.set('grid');
        afterNextRender(() => this.grid()?.focusCursor(), { injector: this.injector });
    }

    /** Back to the nature's two, focus on the first card. */
    protected closeGrid(): void {
        this.selected.set(null);
        this.view.set('pair');
        afterNextRender(() => (this.cardButtons()[0] ?? this.neitherButton())?.nativeElement.focus(), {
            injector: this.injector,
        });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private rolledGender(species: string): StarterGender | null {
        if (!this.rolled.has(species)) this.rolled.set(species, rollGender(species) ?? null);
        return this.rolled.get(species) ?? null;
    }

    private cardsFor(species: readonly string[], urls: ReadonlyMap<string, string>): StarterCard[] {
        return species.map(name => ({
            species: name,
            types: this.typesOf(name),
            portraitUrl: urls.get(name) ?? null,
            suggested: this.data.pair.includes(name),
        }));
    }

    private typesOf(species: string): string {
        const types = getPMDSpecies(species)?.types ?? [];
        return types.map(type => this.t(TYPE_LABEL_KEYS[type as TypeName] ?? TYPE_LABEL_KEYS['???'])).join(' / ') || '—';
    }

    /** Best-effort portraits, the pair's first; a missing one is the placeholder. */
    private async loadPortraits(species: readonly string[]): Promise<void> {
        await Promise.all(
            species
                .filter(name => !this.portraitUrls().has(name))
                .map(async name => {
                    const url = await loadSpeciesPortraitUrl(this.portraits, name);
                    if (url) this.portraitUrls.update(m => new Map(m).set(name, url));
                }),
        );
    }
}
