import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import type { TypeName } from '@pkmn/data';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { TYPE_LABEL_KEYS } from '../../../../../shared/config/type-labels.config';
import { getPMDSpecies, speciesGenders } from '../../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { CHOOSABLE_STARTER_SPECIES } from '../../../scenes/personality-quiz/quiz-sitting';
import type { QuizNewcomer } from '../../../scenes/personality-quiz/quiz-sitting';
import { starterGender } from '../../../scenes/personality-quiz/starter-gender';
import type { StarterGender } from '../../../scenes/personality-quiz/starter-gender';

export interface StarterChoiceData {
    /** The nature as the player reads it (`natures.<Nature>`). */
    readonly natureLabel: string;
    /** The two Pokémon that nature suits (`quizStarterPair`), in the table's order. */
    readonly pair: readonly [string, string];
    /** The nature's newcomer (`quizNewcomer`): the third card, with the gender its row gives it. */
    readonly newcomer: QuizNewcomer;
}

export type { StarterGender };

/**
 * What the player chose. The dialog has no cancel, so it always closes with
 * a species: one of the three cards, or any of the full list. `gender` is the one
 * the confirm step showed, absent for a genderless species.
 */
export interface StarterChoiceResult {
    readonly species: string;
    readonly gender?: StarterGender;
    /**
     * The confirm step offered Male and Female (a species that can be
     * either), so `gender` is the player's own answer and the scene
     * keeps it. Absent, the gender is the rule's (`starterGender`).
     */
    readonly genderChosen?: true;
}

interface StarterCard {
    readonly species: string;
    readonly types: string;
    readonly portraitUrl: string | null;
    /** What the card's icon shows, and what Yes saves; absent for a genderless species. */
    readonly gender?: StarterGender;
    /** One of the nature's three: the full list marks it "Suggested for you". */
    readonly suggested: boolean;
}

/**
 * The personality quiz's starter choice (owner 2026-12-02: "i want people to
 * get skitty/eevee/vulpix as their hero starter … we could give both options
 * to players to choose from rather than asking them for gender?"). Every
 * nature suits two Pokémon, the original games' boy and girl columns, and a
 * newcomer of generations 5 to 9 (owner 2026-12-22), the third card. The
 * player picks which one they are. The three stand side by side where there
 * is room and one under the other on an upright phone.
 *
 * ## None of these, let me choose
 *
 * Under the cards sits a quieter action that opens every starter
 * (`CHOOSABLE_STARTER_SPECIES`: the table's nineteen, the fifteen newcomers
 * and Klefki, the one extra no nature names, owner 2026-12-06) in one grid,
 * the nature's three marked
 * "Suggested for you" (owner 2026-12-02: "lets people pick their starters if
 * they don't like what they got from the quiz … should be available to
 * everyone right away"). The grid is `appPmdIconGrid`, the partner pick's
 * primitive: `@angular/aria`'s grid owns the arrows and the single tab stop,
 * the d-pad arrives as those arrows (`DialogService` forwards it to any
 * `role="grid"`), and a page that does not fit turns with the rail, so
 * nothing is ever clipped. Back returns to the cards.
 *
 * ## Two steps, like the partner pick
 *
 * Pressing a card CHOOSES it and asks "Start as …?" with Yes and Choose
 * again, Yes holding the focus. The pick is the player's body for the whole
 * story and the dialog has no cancel, so one mis-tap is never the decision;
 * Choose again hands the focus back to the card. Every press that moves the
 * focus does nothing more while it is held (`DialogService.ignoreHeldConfirm`).
 *
 * ## Gender: the nature's first, then the player's
 *
 * The quiz asks no gender question. Every card and tile shows its gender as
 * an icon with the word beside it for a screen reader (`starterGender`: the
 * pair's first is male, its second female, the newcomer what its row says,
 * any other starter its leaning in the tables or one roll). That is decided
 * once per dialog, so Choose again and Back show the same one.
 *
 * The confirm step then offers Male and Female for a species that can be
 * either, that gender already pressed: in the full list (owner 2026-12-23,
 * for a player who wanted a female Shinx) and on the three suggested cards
 * (player report 2026-12-27: any starter should have the choice). A change
 * shows on the question, the card and the tile alike, and the result says it
 * was the player's (`genderChosen`).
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
        NgTemplateOutlet,
    ],
    template: `
        <app-pmd-dialog-frame
            [class.suited]="view() === 'suited'"
            [title]="t('personality_quiz.choice.title')"
            [subtitle]="view() === 'suited'
                ? t('personality_quiz.choice.prompt', { nature: data.natureLabel })
                : t('personality_quiz.choice.grid_prompt')"
            [size]="view() === 'grid' ? 'full' : 'auto'"
            [scroll]="view() === 'grid' ? 'none' : 'body'"
            [fillBody]="view() === 'grid' ? 'rest' : 'screen'">
            @if (view() === 'suited') {
            <div class="cards-box">
            <ul class="cards" [attr.aria-label]="t('personality_quiz.choice.candidates', { nature: data.natureLabel })">
                @for (card of suitedCards(); track card.species; let i = $index) {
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
                            [attr.data-gender]="card.gender ?? null"
                            [attr.aria-pressed]="selected() === card.species"
                            [attr.cdkFocusInitial]="i === 0 ? '' : null"
                            (click)="choose(card.species)">
                            @if (card.portraitUrl) {
                                <img class="portrait" [src]="card.portraitUrl" alt="" />
                            } @else {
                                <span class="portrait placeholder" aria-hidden="true">?</span>
                            }
                            <span class="words">
                                <span class="name">{{ card.species }}@if (card.gender; as g) {<ng-container *ngTemplateOutlet="genderMark; context: { $implicit: g }" />}</span>
                                <span class="types">{{ t('personality_quiz.choice.types', { types: card.types }) }}</span>
                            </span>
                        </button>
                    </li>
                }
            </ul>
            </div>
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
                            [attr.data-gender]="slot.item.gender ?? null"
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
                                <span class="tile-name"><span class="tile-name-text">{{ slot.item.species }}</span>@if (slot.item.gender; as g) {<ng-container *ngTemplateOutlet="genderMark; context: { $implicit: g }" />}</span>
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
            <div pmdDialogFooter data-pmd-foot-line class="confirm" [class.compact]="view() === 'grid' || genderOptions().length > 1" aria-live="polite">
                @if (selected(); as name) {
                    <div class="asking">
                        <!-- The gender again beside the question, so the live
                             region says it with the name: what Yes saves. -->
                        <p class="question">{{ t('personality_quiz.choice.confirm', { name }) }}@if (shownGender(name); as g) {<ng-container *ngTemplateOutlet="genderMark; context: { $implicit: g }" />}</p>
                        <!-- Before the answers, so Yes is one step away in the
                             walk and Left or Up from it comes back here. -->
                        @if (genderOptions().length > 1) {
                        <div class="genders" role="group" [attr.aria-label]="t('personality_quiz.choice.gender')">
                            @for (option of genderOptions(); track option) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="gender"
                                [attr.data-gender]="option"
                                [attr.aria-pressed]="shownGender(name) === option"
                                (click)="pickGender(name, option)">
                                <span class="gender-symbol" aria-hidden="true">{{ option === 'M' ? '♂' : '♀' }}</span>
                                {{ t(option === 'M' ? 'personality_quiz.choice.male' : 'personality_quiz.choice.female') }}
                            </button>
                            }
                        </div>
                        }
                    </div>
                    <div class="answers">
                        <button #yes type="button" libGameBtn class="yes" (click)="confirm()">
                            {{ t('personality_quiz.choice.yes') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="back" (click)="chooseAgain()">
                            {{ t('personality_quiz.choice.back') }}
                        </button>
                    </div>
                } @else {
                    <p class="hint">{{ t('personality_quiz.choice.hint') }}</p>
                    @if (view() === 'suited') {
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
        <!-- The gender as an icon, never color alone, and as a word a
             screen reader reads in the button's name. -->
        <ng-template #genderMark let-g>
            <span class="gender-icon" aria-hidden="true">{{ g === 'M' ? '♂' : '♀' }}</span><span class="sr-only">{{
                t(g === 'M' ? 'personality_quiz.choice.male' : 'personality_quiz.choice.female')
            }}</span>
        </ng-template>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and an explicit unitless
               line-height for every line of text. The three cards keep a
               narrower frame; the grid view is size full, the partner pick's
               workspace, so its window gets every row the screen can spare.
               On a phone its body is what the column has left (fillBody
               rest), so Back and the confirm row stay on the same screen. */
            app-pmd-dialog-frame.suited {
                width: 640px;
            }

            app-pmd-dialog-frame {
                --starter-gap: 6px;
            }

            .cards-box {
                container-type: inline-size;
            }

            /* One under the other on an upright phone, three across from
               480px: never two and one, which would set the newcomer apart. */
            .cards {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                gap: 10px;
            }

            @container (min-width: 480px) {
                .cards {
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                }
            }

            /* Portrait beside the words, so the card is one portrait tall
               and the "Start as …?" row fits under the cards without the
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
               the measured box is what the frame body had left. That also
               makes it a size container: its box never depends on its
               tiles, so the tiles can be a share of it. */
            .grid {
                container-type: size;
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

            /* The box shared out over --cols and --rows, so no strip of it
               stays empty (picture review, 2026-12-23: six tiles a page
               and an empty column at 1920x1080). A share of the ROW and of
               the grid, never of what is in them, which is what keeps the
               directive's count measurable; it works in whole px, so each
               share gives a little up or it would count one too few. The
               steps are how many tiles of at least 140 x 57px fit. */
            .cell {
                --cols: 2;
                --rows: 2;
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                width: calc((100% - (var(--cols) - 1) * var(--starter-gap)) / var(--cols) - 1px);
                height: max(57px, calc((100cqh - 2px - (var(--rows) - 1) * (var(--starter-gap) + 1px)) / var(--rows)));
                padding: 0;
            }

            @container (min-width: 434px) {
                .cell { --cols: 3; }
            }

            @container (min-width: 580px) {
                .cell { --cols: 4; }
            }

            @container (min-width: 730px) {
                .cell { --cols: 5; }
            }

            @container (min-height: 187px) {
                .cell { --rows: 3; }
            }

            @container (min-height: 251px) {
                .cell { --rows: 4; }
            }

            @container (min-height: 315px) {
                .cell { --rows: 5; }
            }

            @container (min-height: 379px) {
                .cell { --rows: 6; }
            }

            .tile {
                display: flex;
                flex-direction: row;
                align-items: center;
                gap: 6px;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                padding: 5px 6px;
                text-align: start;
            }

            .tile-portrait {
                flex: 0 0 auto;
                height: min(48px, 100%);
                aspect-ratio: 1;
                image-rendering: pixelated;
                border-radius: 4px;
            }

            /* Three lines and the ring's clearance inside a 57px tile. */
            .tile .words {
                gap: 1px;
            }

            .tile-types {
                /* A long pair wraps at its space (Japanese, wider glyphs). */
                word-break: keep-all;
            }

            .tile-name-text,
            .suggested {
                max-width: 100%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            /* The name gives way to the glyph: a long name ellipsizes, the
               gender never does. */
            .tile-name {
                display: flex;
                align-items: baseline;
                min-width: 0;
                max-width: 100%;
                font-size: 0.875rem;
                line-height: 1.1;
            }

            .tile-name .gender-icon {
                flex: 0 0 auto;
            }

            .tile-types {
                font-size: 0.75rem;
                line-height: 1.1;
                opacity: 0.85;
            }

            .suggested {
                font-size: 0.75rem;
                line-height: 1.1;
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

            .answers,
            .genders {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                justify-content: center;
            }

            /* The gender glyph after the name: the same face and line box
               as the name, a thin space before it. */
            .gender-icon {
                margin-inline-start: 0.25em;
                line-height: 1.2;
            }

            .gender-symbol {
                margin-inline-end: 0.25em;
            }

            .answers button,
            .genders button {
                min-height: 44px;
                padding: 8px 12px;
                font-size: 0.875rem;
                line-height: 1.2;
            }

            /* The compact footer: the full list's always, and the cards' once
               it asks Male or Female, which stacked over Yes is taller than
               the frame lets a footer be on a phone held sideways (its
               words were clipped, probe 2026-12-27). */

            /* The full list, anywhere wider than an upright phone: the line
               and its buttons share one row, and the height they gave up is
               a row of tiles. The same height before and after a pick, so
               choosing never re-pages the list. */
            @media (min-width: 501px) {
                /* The question, the genders and the answers keep to one row
                   (a second would cost a row of tiles, and on a phone held
                   sideways push Choose again off the screen); only a box
                   too narrow for all three takes a second. */
                .confirm.compact {
                    display: flex;
                    flex-wrap: wrap;
                    align-items: center;
                    justify-content: center;
                    gap: 4px 14px;
                    margin-top: 4px;
                }

                .confirm.compact .hint,
                .confirm.compact .question {
                    margin: 0;
                }

                .confirm.compact .asking {
                    display: flex;
                    align-items: center;
                    gap: 14px;
                }

                .confirm.compact button {
                    min-height: max(24px, var(--ui-target-min));
                    margin: 0;
                    padding: 5px 14px;
                    font-size: 0.875rem;
                }

                .confirm.compact .answers,
                .confirm.compact .genders {
                    flex-wrap: nowrap;
                }

                /* Its border is thicker than Back's, which it replaces: the
                   row stays Back's height. */
                .confirm.compact .yes {
                    margin-block: -1px;
                }

                /* Japanese is set in the wider fallback face: smaller and
                   tighter, or the row is too long at every size. */
                .confirm.compact:lang(ja),
                .confirm.compact:lang(ja) .asking {
                    column-gap: 10px;
                }

                .confirm.compact:lang(ja) .question {
                    font-size: 0.8125rem;
                }

                .confirm.compact:lang(ja) button {
                    padding-inline: 8px;
                    font-size: 0.75rem;
                }
            }

            /* A phone held sideways, or a small tablet. */
            @media (min-width: 501px) and (max-width: 900px) {
                .confirm.compact,
                .confirm.compact .asking {
                    column-gap: 8px;
                }

                .confirm.compact .answers,
                .confirm.compact .genders {
                    gap: 6px;
                }

                .confirm.compact button {
                    padding-inline: 8px;
                }

                .confirm.compact:lang(ja),
                .confirm.compact:lang(ja) .asking,
                .confirm.compact:lang(ja) .answers,
                .confirm.compact:lang(ja) .genders {
                    column-gap: 2px;
                }

                .confirm.compact:lang(ja) .question {
                    font-size: 0.75rem;
                }

                /* The least that keeps the focus ring off the words. */
                .confirm.compact:lang(ja) button {
                    padding-inline: 5px;
                }
            }

            /* The full list on an upright phone or a small upright tablet:
               two rows, the question with the genders over the answers, each
               as tall as the hint and Back they replace. Choosing must not
               move the list here either: a list that loses a row re-chunks,
               and @angular/aria's grid then takes the focus back from Yes
               (2026-12-24). A long question takes two lines in its row. */
            @media (max-width: 500px), (max-width: 680px) and (orientation: portrait) {
                .confirm.compact {
                    display: flex;
                    flex-flow: column nowrap;
                    align-items: center;
                    gap: 6px;
                    margin-top: 4px;
                }

                .confirm.compact .asking,
                .confirm.compact .hint {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    min-height: 44px;
                    margin: 0;
                }

                .confirm.compact .question {
                    margin: 0;
                }

                .confirm.compact .genders {
                    flex: none;
                    flex-wrap: nowrap;
                    gap: 6px;
                }

                .confirm.compact button {
                    min-height: 44px;
                    margin: 0;
                }

                .confirm.compact .genders button {
                    padding-inline: 8px;
                }
            }

            /* An upright phone: the names at the dialog title's size, the
               types and the suggestion at the story box's, which the player
               has just read (picture review, 2026-12-23: too small). Two
               columns of taller tiles, at least 92px for the suggestion on
               two lines (Spanish). */
            @media (max-width: 500px) {
                .name,
                .tile-name {
                    font-size: 1.125rem;
                }

                .types,
                .tile-types,
                .suggested {
                    font-size: 1rem;
                }

                .suggested {
                    white-space: normal;
                    line-height: 1.05;
                }

                .cell {
                    --rows: 1;
                    height: max(92px, calc((100cqh - 2px - (var(--rows) - 1) * (var(--starter-gap) + 1px)) / var(--rows)));
                }

                @container (min-height: 193px) {
                    .cell { --rows: 2; }
                }

                @container (min-height: 292px) {
                    .cell { --rows: 3; }
                }

                @container (min-height: 391px) {
                    .cell { --rows: 4; }
                }

                @container (min-height: 490px) {
                    .cell { --rows: 5; }
                }

                @container (min-height: 589px) {
                    .cell { --rows: 6; }
                }
            }
        `,
    ],
})
export class StarterChoiceDialogComponent {
    private readonly dialogRef = inject<DialogRef<StarterChoiceResult>>(DialogRef);
    protected readonly data = inject<StarterChoiceData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly dialogs = inject(DialogService);

    private readonly cardButtons = viewChildren<ElementRef<HTMLButtonElement>>('card');
    private readonly yesButton = viewChild<ElementRef<HTMLButtonElement>>('yes');
    private readonly neitherButton = viewChild<ElementRef<HTMLButtonElement>>('neither');
    private readonly grid = viewChild<PmdIconGridDirective<StarterCard>>('grid');

    /** The nature's three, in card order: its pair, then its newcomer. */
    private readonly suited: readonly string[] = [...this.data.pair, this.data.newcomer.species];

    /** The nature's three cards, or every starter (after "None of these, let me choose"). */
    protected readonly view = signal<'suited' | 'grid'>('suited');
    protected readonly selected = signal<string | null>(null);
    /** The cards' portraits (`SpeciesArtCache`): a missing one is the placeholder. */
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));
    /** Each species' gender, decided once per dialog: a roll is never shown twice differently. */
    private readonly genders = new Map<string, StarterGender | undefined>();
    /** The genders the player pressed on the confirm step, whichever view it stood in. */
    private readonly picked = signal<ReadonlyMap<string, StarterGender>>(new Map());

    protected readonly suitedCards = computed((): StarterCard[] =>
        this.cardsFor(this.suited));
    protected readonly allCards = computed((): StarterCard[] =>
        this.cardsFor(CHOOSABLE_STARTER_SPECIES));

    /** What the confirm step offers: both genders for a species that has both, else nothing. */
    protected readonly genderOptions = computed((): readonly StarterGender[] => {
        const species = this.selected();
        if (!species) return [];
        const options = speciesGenders(species);
        return options.length > 1 ? options : [];
    });

    constructor() {
        // The nature's three first, then the full list (the cache skips the three).
        const subjects = (species: readonly string[]) => species.map(name => speciesPortrait(name));
        void this.art.load(subjects(this.suited)).then(() => this.art.load(subjects(CHOOSABLE_STARTER_SPECIES)));
    }

    /** Choose a card and ask "Start as …?", focus on Yes once it has rendered. */
    protected choose(species: string): void {
        this.selected.set(species);
        this.dialogs.ignoreHeldConfirm();
        afterNextRender(() => this.yesButton()?.nativeElement.focus(), { injector: this.injector });
    }

    protected confirm(): void {
        const species = this.selected();
        if (!species) return;
        const gender = this.shownGender(species);
        if (!gender) this.dialogRef.close({ species });
        else if (this.genderOptions().length > 1) this.dialogRef.close({ species, gender, genderChosen: true });
        else this.dialogRef.close({ species, gender });
    }

    /** Male or Female on the confirm step. */
    protected pickGender(species: string, gender: StarterGender): void {
        this.picked.update(picked => new Map(picked).set(species, gender));
    }

    /** Back to the cards, on the one that was chosen, with nothing chosen. */
    protected chooseAgain(): void {
        const was = this.selected();
        this.selected.set(null);
        this.dialogs.ignoreHeldConfirm();
        if (this.view() === 'grid') {
            // The grid's cursor is still on the card that was chosen.
            this.grid()?.focusCursor();
            return;
        }
        const index = Math.max(0, this.suited.indexOf(was ?? ''));
        afterNextRender(() => this.cardButtons()[index]?.nativeElement.focus(), { injector: this.injector });
    }

    /** "None of these, let me choose": every starter, the cursor on the first. */
    protected openGrid(): void {
        this.selected.set(null);
        this.view.set('grid');
        this.dialogs.ignoreHeldConfirm();
        afterNextRender(() => this.grid()?.focusCursor(), { injector: this.injector });
    }

    /** Back to the nature's three, focus on the first card. */
    protected closeGrid(): void {
        this.selected.set(null);
        this.view.set('suited');
        this.dialogs.ignoreHeldConfirm();
        afterNextRender(() => (this.cardButtons()[0] ?? this.neitherButton())?.nativeElement.focus(), {
            injector: this.injector,
        });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** The gender the quiz gives `species` (`starterGender`), decided on first ask and kept. */
    private genderOf(species: string): StarterGender | undefined {
        if (!this.genders.has(species)) {
            this.genders.set(species, starterGender(species, this.data.pair, undefined, this.data.newcomer));
        }
        return this.genders.get(species);
    }

    /** The gender shown for `species`, which is what Yes saves: the player's own pick, or the quiz's. */
    protected shownGender(species: string): StarterGender | undefined {
        return this.picked().get(species) ?? this.genderOf(species);
    }

    private cardsFor(species: readonly string[]): StarterCard[] {
        return species.map(name => ({
            species: name,
            types: this.typesOf(name),
            portraitUrl: this.art.url(speciesPortrait(name)),
            gender: this.shownGender(name),
            suggested: this.suited.includes(name),
        }));
    }

    private typesOf(species: string): string {
        const types = getPMDSpecies(species)?.types ?? [];
        return types.map(type => this.t(TYPE_LABEL_KEYS[type as TypeName] ?? TYPE_LABEL_KEYS['???'])).join(' / ') || '—';
    }
}
