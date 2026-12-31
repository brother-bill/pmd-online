import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { MoveDetailsComponent } from '../../../../../shared/components/move-details/move-details.component';
import { MoveColumnsDirective } from '../../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../../shared/components/move-row/move-row.component';
import {
    moveRowAriaLabel,
    moveRowFacts,
    type MoveRowFacts,
    type MoveRowPp,
} from '../../../../../shared/components/move-row/move-row-label';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { MAX_MOVES } from '../../../../../shared/types/pokemon';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import type { PitTutorChoice, PitTutorSheet, TutorMove } from '../../../lib/progression/pit-tutor';

/** Where the cursor is. */
type Step = 'member' | 'move' | 'confirm' | 'forget';

/** The confirm page's two rows. */
const TEACH = 'teach';
const OTHER = 'other';

/** What a move page's row hands `app-move-row`. */
interface TutorRow extends MoveRowFacts {
    readonly name: string;
    /** Its full PP: what a taught move arrives with. */
    readonly pp: MoveRowPp;
    /** "500 Poké", why it is not for sale, or '' where nothing is sold. */
    readonly note: string;
}

let nextDetailsId = 0;

/**
 * Electivire's counter on a Pit rest floor (doc 97 §3): the town counter's
 * pattern (`MoveRelearnerDialogComponent`, whose header says why each page is
 * a `lib-game-menu` that owns the arrows, and why a pick only reads a move)
 * with one price and no pages: who, which move, "teach it?", and what to
 * forget when the four slots are full.
 *
 * It draws the sheet it was opened with (`pitTutorSheet`) and touches
 * nothing: it closes with the confirmed order (`PitTutorChoice`) and
 * `PitTutorCounter` pays and teaches. Every way back is free, and the frame's
 * X, Escape and the first page's Back close with nothing.
 *
 * What he will not teach stays listed and greyed with its reason: known, too
 * strong for this counter, beyond the purse. With the run's moves already
 * bought every row can still be read and none can be picked, and the notice
 * says so.
 */
@Component({
    selector: 'app-pit-tutor-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameMenuComponent,
        LibGameMenuRowDirective,
        MoveDetailsComponent,
        MoveColumnsDirective,
        MoveRowComponent,
        MoveWaitLineComponent,
        PmdDialogFrameComponent,
    ],
    host: { '(keydown)': 'onListKey($event)' },
    template: `
        <app-pmd-dialog-frame [label]="t('story.pit-tutor.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.pit-tutor.title') }}</h2>
            <app-move-wait-line />
            <p class="hint">{{ hint() }}</p>
            <p class="terms" data-pit-tutor-terms>
                {{ t('story.pit-tutor.run-only') }}
                {{ t('story.pit-tutor.power', { power: data.maxPower }) }}
                {{ data.movesLeft > 0 ? t('story.pit-tutor.left', { left: data.movesLeft }) : t('story.pit-tutor.none-left') }}
            </p>

            <div class="counter" [class.with-details]="shownMove() !== null">
                <!-- The list owns Up/Down; Left/Right hand focus to the
                     dialog's walk, so the pad reaches Back. -->
                <div class="list" data-pmd-arrow-owner [attr.data-pmd-hold-subject]="step()" [appMoveColumns]="rows()">
                    <lib-game-menu
                        [options]="options()"
                        [ariaLabel]="hint()"
                        [gamepadEnabled]="false"
                        [crossAxisNav]="false"
                        [(activeIndex)]="activeIndex"
                        (selected)="onSelected($event)"
                        (back)="goBack()">
                        <ng-template [libGameMenuRow]="options()" let-row let-i="index">
                            @if (rows()[i]; as move) {
                            <!-- What it costs, or why it is not for sale, on a
                                 line of its own: beside the name it left
                                 the name no room. -->
                            <span class="move">
                            <app-move-row
                                [name]="move.name"
                                [type]="move.type"
                                [category]="move.category"
                                [power]="move.power"
                                [pp]="move.pp" />
                            @if (move.note) {
                            <span class="note">{{ move.note }}</span>
                            }
                            </span>
                            } @else {
                            <span>{{ row.label }}</span>
                            }
                        </ng-template>
                    </lib-game-menu>
                </div>

                @if (shownMove(); as move) {
                <div class="details" aria-live="polite" aria-atomic="true">
                    <app-move-details [id]="detailsId" [move]="move" />
                </div>
                }
            </div>

            <!-- Leaving is the frame's X; Back walks the pages up. -->
            <div pmdDialogFooter class="foot">
                <span class="purse" data-pit-tutor-purse>{{ t('story.pit-tutor.purse', { money: data.money }) }}</span>
                @if (step() !== 'member') {
                <button type="button" libGameBtn variant="secondary" class="action" (click)="goBack()">
                    {{ t('story.pit-tutor.back') }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The town counter's box: the list and the details side by side,
               bounded by the screen the zoomed pane has. */
            app-pmd-dialog-frame {
                width: min(720px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint,
            .terms {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .terms {
                margin-bottom: 10px;
                color: var(--pmd-info);
            }

            .counter.with-details {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-start;
                gap: 12px;
            }

            .counter.with-details .list {
                flex: 1 1 260px;
                min-width: 0;
            }

            .details {
                flex: 1 1 280px;
                min-width: 0;
                position: sticky;
                top: 0;
            }

            .foot {
                display: flex;
                flex: 0 1 auto;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .move {
                --move-row-wrap: wrap;
                --move-row-name-space: normal;
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-width: 0;
            }

            .note {
                font-size: max(var(--ui-text-floor, 0px), 0.86em);
                line-height: 1.3;
            }

            /* The menu's own inset goes to the rows: four columns and a name. */
            .counter.with-details lib-game-menu {
                --lib-game-menu-border-width: 0;
                --lib-game-menu-item-padding: 8px 8px 8px 26px;
            }
        `,
    ],
})
export class PitTutorDialogComponent {
    protected readonly dialogRef = inject<DialogRef<PitTutorChoice | null>>(DialogRef);
    protected readonly data = inject<PitTutorSheet>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    /** Read by `t`, so every line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly dialogs = inject(DialogService);

    private readonly injector = inject(Injector);
    private readonly menu = viewChild(LibGameMenuComponent);

    protected readonly step = signal<Step>('member');
    /** The menu's cursor, read for the details panel. */
    protected readonly activeIndex = signal(0);
    private readonly memberId = signal('');
    /** The move being ordered, held through the confirm and forget pages. */
    private readonly pending = signal('');
    protected readonly detailsId = `pit-tutor-details-${nextDetailsId++}`;

    private readonly member = computed(() => this.data.members.find(member => member.id === this.memberId()) ?? null);

    protected readonly options = computed<LibGameMenuOption<string>[]>(() => {
        switch (this.step()) {
            case 'member':
                return this.data.members.map(({ id, name, level }) => ({
                    label: this.t('story.pit-tutor.member', { name, level }),
                    value: id,
                }));
            case 'move':
                return this.stockOptions();
            case 'confirm':
                return [
                    { label: this.t('story.pit-tutor.confirm.teach', { cost: this.data.price }), value: TEACH },
                    { label: this.t('story.pit-tutor.confirm.other'), value: OTHER },
                ];
            case 'forget':
                return (this.member()?.moves ?? []).map(move => ({
                    label: move,
                    value: move,
                    ariaLabel: this.rowAria(this.row(move)),
                }));
        }
    });

    /** What `app-move-row` draws for each option, by index; null for a plain row. */
    protected readonly rows = computed<(TutorRow | null)[]>(() => {
        const step = this.step();
        if (step === 'forget') return this.options().map(option => this.row(option.value ?? ''));
        if (step === 'move') return (this.member()?.stock ?? []).map(offer => this.stockRow(offer));
        return [];
    });

    /** The move the details panel shows: the one under the cursor, or the one being confirmed. */
    protected readonly shownMove = computed<string | null>(() => {
        switch (this.step()) {
            case 'member':
                return null;
            case 'confirm':
                return this.pending() || null;
            default:
                return this.options()[this.activeIndex()]?.value || null;
        }
    });

    protected readonly hint = computed(() => {
        const name = this.member()?.name ?? '';
        switch (this.step()) {
            case 'member':
                return this.t('story.pit-tutor.hint.member');
            case 'move':
                return this.t('story.pit-tutor.hint.move', { name });
            case 'confirm':
                return this.t('story.pit-tutor.hint.confirm', { name, move: this.pending(), cost: this.data.price });
            case 'forget':
                return this.t('story.pit-tutor.hint.forget', { name, move: this.pending() });
        }
    });

    protected t(key: string, params?: Record<string, unknown>): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    private stockOptions(): LibGameMenuOption<string>[] {
        const rows = (this.member()?.stock ?? []).map(offer => ({
            label: offer.move,
            value: offer.move,
            disabled: this.refusal(offer) !== '' || this.data.movesLeft <= 0,
            ariaLabel: this.rowAria(this.stockRow(offer)),
        }));
        return rows.length ? rows : [{ label: this.t('story.pit-tutor.move.none'), value: '', disabled: true }];
    }

    /** Why this one is not for sale, in the row's words; '' when it is. */
    private refusal(offer: TutorMove): string {
        if (offer.known) return this.t('story.pit-tutor.move.known');
        if (offer.tooStrong) return this.t('story.pit-tutor.move.too-strong');
        if (this.data.money < this.data.price) return this.t('story.pit-tutor.move.poor');
        return '';
    }

    private stockRow(offer: TutorMove): TutorRow {
        const price = this.data.movesLeft > 0 ? this.t('common_units.poke', { amount: this.data.price }) : '';
        return this.row(offer.move, this.refusal(offer) || price);
    }

    private row(name: string, note = ''): TutorRow {
        const full = getPMDMove(name).pp;
        return { name, ...moveRowFacts(name), pp: { now: full, max: full }, note };
    }

    private rowAria(row: TutorRow): string {
        return moveRowAriaLabel({ ...row, states: [row.note] }, (key, params) => this.t(key, params));
    }

    protected onSelected(event: LibGameMenuSelectEvent<string>): void {
        const value = event.option.value ?? '';
        if (event.option.disabled || !value) return;
        switch (this.step()) {
            case 'member':
                this.memberId.set(value);
                this.show('move');
                return;
            case 'move':
                this.pending.set(value);
                this.show('confirm');
                return;
            case 'confirm':
                if (value === OTHER) this.backToStock();
                else if ((this.member()?.moves.length ?? 0) >= MAX_MOVES) this.show('forget');
                else this.order(null);
                return;
            case 'forget':
                this.order(value);
                return;
        }
    }

    protected goBack(): void {
        switch (this.step()) {
            case 'member':
                this.dialogRef.close(null);
                return;
            case 'move':
                this.show('member', this.data.members.findIndex(member => member.id === this.memberId()));
                return;
            case 'confirm':
                this.backToStock();
                return;
            case 'forget':
                this.show('confirm');
                return;
        }
    }

    /** Left/Right leave the list for the dialog's walk; Up/Down stay the list's. */
    protected onListKey(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!(event.target instanceof Element) || !event.target.closest('.list')) return;
        event.preventDefault();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    private order(forget: string | null): void {
        this.dialogRef.close({ memberId: this.memberId(), move: this.pending(), forget });
    }

    /**
     * Turn to a page with the cursor on `cursor`. The focus is put there
     * too: the row that was pressed may be further down than the next page
     * has rows, and a row that goes takes the focus with it, which left a
     * keyboard or a pad with nothing to press.
     */
    private show(step: Step, cursor = 0): void {
        const at = Math.max(0, cursor);
        this.step.set(step);
        this.activeIndex.set(at);
        afterNextRender(() => {
            const menu = this.menu();
            // The menu's own focus, asked for before the new rows were
            // drawn, can have moved the cursor back to the pressed row.
            menu?.activeIndex.set(at);
            menu?.focus();
        }, { injector: this.injector });
    }

    private backToStock(): void {
        this.show('move', this.member()?.stock.findIndex(offer => offer.move === this.pending()));
    }
}
