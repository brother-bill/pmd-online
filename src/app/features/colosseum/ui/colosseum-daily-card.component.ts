import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, effect, inject, viewChild } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumDailyBoardService } from '../services/colosseum-daily-board.service';
import { ColosseumHudStore } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { DAILY_STANDING_KEYS, colosseumT, dailyEnd, dailyLetters, dailyShareLine, dailyWords } from './colosseum-hud.model';
import { ColosseumDailyBoardDialogComponent } from './dialog/colosseum-daily-board-dialog/colosseum-daily-board-dialog.component';

/**
 * The Daily Card on the arena's start panel (doc 64 §16): one army run a
 * game day, the same card for every player.
 *
 * - **Open**: what it is, its day, and the button that pays the fee. Short of
 *   the fee, or with the day's cap closing the gate, it says so in the
 *   button's place, as the normal start does.
 * - **Played today**: the bouts in words, how it ended and what it paid, the
 *   best day, and the line Copy result puts on the clipboard.
 *
 * - **The friends ranking** (§16.7): the result says where it stands on it,
 *   and Friends ranking opens it (`ColosseumDailyBoardDialogComponent`), before
 *   the card is played and after. A result whose day closed before it was sent
 *   says so once its own day is over, which is the only time it can be late.
 *
 * It follows the game day, so it opens again at the rollover with the panel
 * up. The start panel is not shown during a run, so the one-run rule needs
 * nothing here.
 *
 * The line sits in a read-only text box (selected whole on focus, for a
 * player whose clipboard is out of reach), described by the bouts in words
 * because its letters alone say little to a screen reader. Up and Down leave
 * the box, as the d-pad does: nothing in it moves by a row.
 */
@Component({
    selector: 'app-colosseum-daily-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective],
    host: { 'data-testid': 'colosseum-daily', '[attr.data-state]': 'run.dailyStatus()' },
    template: `
        <h3 class="heading" data-testid="colosseum-daily-heading">{{ t('story.colosseum.daily.heading', { day: clock.gameDay() }) }}</h3>
        @if (run.dailyStatus() === 'open') {
            @if (lateDay(); as day) {
                <p class="note" data-testid="colosseum-daily-late">{{ t('story.colosseum.daily.standing.lateDay', { day: day }) }}</p>
            }
            <p>{{ t('story.colosseum.daily.lede', { starters: rules.starterOffers }) }}</p>
            @if (!run.gateOpen()) {
                <p class="note" data-testid="colosseum-daily-closed">{{ t('story.colosseum.daily.closed') }}</p>
            } @else if (!canPay()) {
                <p class="note" data-testid="colosseum-daily-short">{{ t('story.colosseum.daily.short', { fee: fee }) }}</p>
            } @else {
                <button type="button"
                    #go
                    libGameBtn variant="secondary"
                    data-testid="colosseum-daily-start"
                    [disabled]="store.busy()"
                    (click)="start()">
                    {{ t('story.colosseum.daily.go', { fee: fee }) }}
                </button>
            }
        } @else {
            @if (today(); as result) {
                <p id="colosseum-daily-outcomes" data-testid="colosseum-daily-outcomes">
                    {{ result.bouts }}
                </p>
                <p data-testid="colosseum-daily-end">{{ result.end }}</p>
                <p class="note" role="status" data-testid="colosseum-daily-standing">{{ result.standing }}</p>
                @if (best(); as b) {
                    <p class="note" data-testid="colosseum-daily-best">
                        {{ t('story.colosseum.daily.best', { day: b.day }) }}
                        <span role="img" [attr.aria-label]="b.words">{{ b.letters }}</span>
                        · {{ b.end }} · {{ b.paid }}
                    </p>
                } @else {
                    <p class="note" data-testid="colosseum-daily-best">{{ t('story.colosseum.daily.bestToday') }}</p>
                }
                <label class="note" for="colosseum-daily-line">{{ t('story.colosseum.daily.lineLabel') }}</label>
                <textarea
                    id="colosseum-daily-line"
                    class="line"
                    data-testid="colosseum-daily-line"
                    aria-describedby="colosseum-daily-outcomes"
                    readonly
                    rows="2"
                    spellcheck="false"
                    [value]="result.line"
                    (focus)="selectAll($event)"
                    (keydown.arrowup)="leaveLine($event, -1)"
                    (keydown.arrowdown)="leaveLine($event, 1)"
                ></textarea>
                <button type="button"
                    libGameBtn variant="secondary"
                    data-testid="colosseum-daily-copy"
                    [libCopy]="result.line"
                    [libCopyMessage]="t('story.colosseum.daily.copied')"
                    [libCopyFailedMessage]="t('story.colosseum.daily.copyFailed')"
                    #copier="libCopy">
                    {{ t('story.colosseum.daily.copy') }}
                </button>
                <!-- Not a live region: libCopy has already announced it. -->
                <p class="status" data-testid="colosseum-daily-copy-status">{{ copier.message() }}</p>
            }
            <p class="note">{{ t('story.colosseum.daily.spent') }}</p>
        }
        <button type="button"
            #ranking
            libGameBtn variant="secondary"
            data-testid="colosseum-daily-ranking"
            aria-haspopup="dialog"
            (click)="openRanking(ranking)">
            {{ t('story.colosseum.daily.board.title') }}
        </button>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
                padding-top: 10px;
                border-top: 2px solid rgba(255, 255, 255, 0.16);
            }
            .heading {
                margin: 0;
                font-weight: normal;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold, #f8d030);
            }
            p {
                margin: 0;
            }
            .note {
                color: var(--pmd-info, #9fd3ff);
            }
            .line {
                width: 100%;
                resize: none;
                /* As tall as the line wraps to, at any text size. */
                field-sizing: content;
                padding: 8px 10px;
                font-family: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: #fff;
                background: rgba(0, 0, 0, 0.45);
                /* White at 0.5 on the panel's navy: the field's edge (WCAG 1.4.11). */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }
            .note:empty,
            .status:empty {
                display: none;
            }
        `,
    ],
})
export class ColosseumDailyCardComponent {
    protected readonly store = inject(ColosseumHudStore);
    protected readonly run = inject(ColosseumRunService);
    protected readonly clock = inject(ServerClock);
    private readonly board = inject(ColosseumDailyBoardService);
    private readonly dialogs = inject(DialogService);
    protected readonly t = colosseumT(inject(TranslationService));

    protected readonly rules = BALANCE.colosseum;
    protected readonly fee = this.rules.entryFee.toLocaleString('en-US');
    protected readonly canPay = computed(() => this.run.money() >= this.rules.entryFee);
    private readonly go = viewChild<ElementRef<HTMLElement>>('go');

    /** Today's result as the panel words it (null when only the spent attempt is known). */
    protected readonly today = computed(() => {
        const result = this.run.dailyToday();
        if (!result) return null;
        const standing = this.board.standing(result);
        return {
            standing: standing ? this.t(DAILY_STANDING_KEYS[standing]) : '',
            bouts: result.outcomes.length > 0
                ? this.t('story.colosseum.daily.outcomes', { list: dailyWords(this.t, result) })
                : this.t('story.colosseum.daily.noBouts'),
            end: this.t(`story.colosseum.end.${result.end}`, { amount: result.paid.toLocaleString('en-US') }),
            line: dailyShareLine(this.t, result),
        };
    });

    /** The day of a result that was sent too late to count, while no newer card has been started. */
    protected readonly lateDay = computed(() => {
        const latest = this.run.dailyLatest();
        return latest?.sent === 'late' ? latest.dayKey : null;
    });

    /** The best day, when it is another day than today. */
    protected readonly best = computed(() => {
        const best = this.run.dailyBest();
        if (!best || best.dayKey === this.run.dailyToday()?.dayKey) return null;
        return {
            day: best.dayKey,
            letters: dailyLetters(this.t, best),
            words: dailyWords(this.t, best),
            end: dailyEnd(this.t, best),
            paid: this.t('story.colosseum.stall.price', { amount: best.paid.toLocaleString('en-US') }),
        };
    });

    constructor() {
        // The rollover swaps the result for the new card's button. Focus on
        // the text box or Copy result would go with them, so it moves to the
        // button. The effect runs before the template updates, the render
        // effect after.
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        let held = false;
        effect(() => {
            this.run.dailyStatus();
            held = host.contains(document.activeElement);
        });
        afterRenderEffect(() => {
            this.run.dailyStatus();
            const button = this.go()?.nativeElement;
            if (held && !host.contains(document.activeElement)) button?.focus({ preventScroll: true });
            held = false;
        });
    }

    protected async start(): Promise<void> {
        await this.store.run(a => a.startDaily());
    }

    /** The friends ranking, with focus back on the button after: a tap or click never focuses it in Safari. */
    protected openRanking(button: HTMLElement): void {
        this.dialogs.open(ColosseumDailyBoardDialogComponent).closed.subscribe(() => {
            if (button.isConnected && !this.dialogs.hasOpenDialogs()) button.focus({ preventScroll: true });
        });
    }

    protected selectAll(event: Event): void {
        (event.target as HTMLTextAreaElement).select();
    }

    /** Up or Down in the text box walks on to the next control. */
    protected leaveLine(event: Event, direction: 1 | -1): void {
        event.preventDefault();
        this.dialogs.walkFocus(direction);
    }
}
