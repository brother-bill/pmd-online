import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { TypeName } from '@pkmn/data';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { TYPE_LABEL_KEYS } from '../../../../../shared/config/type-labels.config';
import { getPMDSpecies } from '../../../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl } from '../../../../../shared/lib/portraits/species-portrait';

export interface StarterChoiceData {
    /** The nature as the player reads it (`natures.<Nature>`). */
    readonly natureLabel: string;
    /** The two Pokémon that nature suits (`quizStarterPair`), in the table's order. */
    readonly pair: readonly [string, string];
}

/** The species the player chose; the dialog has no cancel, so it always closes with one. */
export type StarterChoiceResult = string;

interface StarterCard {
    readonly species: string;
    readonly types: string;
    readonly portraitUrl: string | null;
}

/**
 * The personality quiz's starter choice (owner 2026-12-02: "i want people to
 * get skitty/eevee/vulpix as their hero starter … we could give both options
 * to players to choose from rather than asking them for gender?"). Every
 * nature suits two Pokémon, the original games' boy and girl columns, and the
 * player picks which one they are. No gender question: the chosen species'
 * gender is still rolled from its own ratio when it joins.
 *
 * ## Two steps, like the partner pick
 *
 * Pressing a card CHOOSES it and asks "Start as …?" with Yes and Choose
 * again, Yes holding the focus. The pick is the player's body for the whole
 * story and the dialog has no cancel, so one mis-tap is never the decision;
 * Choose again hands the focus back to the card. The two cards and the two
 * answers are ordinary buttons, so the dialog's own walk moves between them
 * with the arrows, the d-pad and Tab, and A, Enter or Space presses.
 */
@Component({
    selector: 'app-starter-choice-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame
            [title]="t('personality_quiz.choice.title')"
            [subtitle]="t('personality_quiz.choice.prompt', { nature: data.natureLabel })">
            <ul class="cards" [attr.aria-label]="t('personality_quiz.choice.candidates', { nature: data.natureLabel })">
                @for (card of cards(); track card.species; let i = $index) {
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
            <!-- The frame's footer, outside the scrolling body, so the cards
                 stay in view while it asks. The slot element is always
                 there (projection cannot reach into an @if); before a pick
                 it holds the hint. -->
            <div pmdDialogFooter class="confirm" aria-live="polite">
                @if (selected(); as name) {
                    <p class="question">{{ t('personality_quiz.choice.confirm', { name }) }}</p>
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
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and an explicit unitless
               line-height for every line of text. */
            app-pmd-dialog-frame {
                width: 440px;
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

            .portrait.placeholder {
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

            .hint {
                margin: 6px 0;
                font-size: 0.8125rem;
                line-height: 1.3;
                text-align: center;
                opacity: 0.85;
            }

            .question {
                margin: 10px 0 6px;
                font-size: 0.9375rem;
                line-height: 1.3;
                text-align: center;
            }

            .answers {
                display: flex;
                gap: 8px;
                justify-content: center;
            }

            .answers button {
                min-height: 44px;
                padding: 8px 16px;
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

    protected readonly selected = signal<string | null>(null);
    private readonly portraitUrls = signal<ReadonlyMap<string, string>>(new Map());

    protected readonly cards = computed((): StarterCard[] => {
        const urls = this.portraitUrls();
        return this.data.pair.map(species => ({
            species,
            types: this.typesOf(species),
            portraitUrl: urls.get(species) ?? null,
        }));
    });

    constructor() {
        void this.loadPortraits();
    }

    /** Choose a card and ask "Start as …?", focus on Yes once it has rendered. */
    protected choose(species: string): void {
        this.selected.set(species);
        afterNextRender(() => this.yesButton()?.nativeElement.focus(), { injector: this.injector });
    }

    protected confirm(): void {
        const pick = this.selected();
        if (pick) this.dialogRef.close(pick);
    }

    /** Back to the cards, on the one that was chosen, with nothing chosen. */
    protected chooseAgain(): void {
        const was = this.selected();
        this.selected.set(null);
        const index = Math.max(0, this.data.pair.indexOf(was ?? ''));
        afterNextRender(() => this.cardButtons()[index]?.nativeElement.focus(), { injector: this.injector });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private typesOf(species: string): string {
        const types = getPMDSpecies(species)?.types ?? [];
        return types.map(type => this.t(TYPE_LABEL_KEYS[type as TypeName] ?? TYPE_LABEL_KEYS['???'])).join(' / ') || '—';
    }

    /** Best-effort portraits; a missing one is the placeholder. */
    private async loadPortraits(): Promise<void> {
        await Promise.all(
            this.data.pair.map(async species => {
                const url = await loadSpeciesPortraitUrl(this.portraits, species);
                if (url) this.portraitUrls.update(m => new Map(m).set(species, url));
            }),
        );
    }
}
