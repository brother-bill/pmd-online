import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { DojoMatchResult, DojoMatchState } from '../../../lib/dojo-match';
import { seriesComplete, seriesWinner } from '../../../lib/dojo-match';
import { teamLetter } from '../../../lib/dojo-ruleset';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface SparResultData {
    result: DojoMatchResult;
    match: DojoMatchState;
    /** Our own team id — decides whether this reads as "you take it". */
    myTeam: string;
    /** Only the host can open the next game of a series. */
    canRematch: boolean;
    /**
     * What this game paid US, filled in when the ledger write lands. Stays
     * undefined for a spectator, who fought nothing and is paid nothing.
     */
    tickets?: Signal<{ ticketsEarned: number; ticketsCapped: number } | undefined>;
}

/** 'rematch' asks for the next game; 'done' closes the match out. */
export type SparResultChoice = 'rematch' | 'done';

/**
 * Sparring result (design doc 25 §6, bound by doc 19 §5.1).
 *
 * The honest bit is the line under the verdict. Damage in a spar is
 * attacker-computed and owner-applied — cheatable inside a code-shared party
 * — so this screen says the result is *claimed* and stops there. It is a
 * record of a friendly match, not a standing: there is no ranked mode, and
 * the word "rank" appears nowhere in any sparring string.
 *
 * Accessibility (WCAG 2.2 AA): the outcome is ANNOUNCED through a live
 * region, not merely shown, so a player who cannot see the panel still gets
 * the result. The verdict is text, never a colour.
 */
@Component({
    selector: 'app-spar-result-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="outcome()">
            <div class="content">
                <!-- Announced, not just displayed -->
                <p class="outcome" role="status" aria-live="polite">{{ outcome() }}</p>
                <p class="reason">{{ reason() }}</p>

                @if (data.match.ruleset.bestOf > 1) {
                <p class="series">{{ t('story.dojo.result.series', { tally: tally() }) }}</p>
                @if (seriesWinnerTeam(); as team) {
                <p class="series-won">
                    {{ t('story.dojo.result.series-won', { team: letter(team) }) }}
                </p>
                }
                }

                @if (data.tickets?.(); as tickets) {
                @if (tickets.ticketsEarned > 0) {
                <p class="tickets">
                    🎟️ {{ t('story.dojo.results.tickets', { count: tickets.ticketsEarned }) }}
                </p>
                }
                @if (tickets.ticketsCapped > 0) {
                <p class="tickets muted">
                    🎟️ {{ t('story.dojo.results.tickets-capped', { count: tickets.ticketsCapped }) }}
                </p>
                }
                }

                <p class="claimed">{{ t('story.dojo.result.claimed') }}</p>
            </div>

            <div class="actions" pmdDialogFooter>
                @if (canRematch()) {
                <button type="button" libGameBtn variant="secondary" (click)="close('rematch')">
                    {{ t('story.dojo.result.rematch') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" (click)="close('done')">
                    {{ t('story.dojo.result.done') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 340px;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .outcome {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .reason,
            .series,
            .series-won,
            .tickets {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .muted {
                opacity: 0.7;
            }

            .claimed {
                margin: 4px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .actions {
                display: flex;
                gap: 6px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class SparResultDialogComponent {
    protected readonly dialogRef = inject<DialogRef<SparResultChoice>>(DialogRef);
    protected readonly data = inject<SparResultData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly outcome = computed(() => {
        const { winnerTeam } = this.data.result;
        if (winnerTeam === null) return this.t('story.dojo.result.draw');
        if (winnerTeam === this.data.myTeam) return this.t('story.dojo.result.win-you');
        return this.t('story.dojo.result.win-team', { team: this.letter(winnerTeam) });
    });

    protected readonly reason = computed(() => {
        switch (this.data.result.reason) {
            case 'turnLimit':
                return this.t('story.dojo.result.by-turn-limit');
            case 'forfeit':
                return this.t('story.dojo.result.by-forfeit');
            default:
                return this.t('story.dojo.result.by-ko');
        }
    });

    /** A rematch is the next GAME of a live series — never a finished one. */
    protected readonly canRematch = computed(
        () => this.data.canRematch && !seriesComplete(this.data.match),
    );

    protected tally(): string {
        const wins = this.data.match.wins;
        const teams = Object.keys(wins).sort();
        if (teams.length === 0) return '0';
        return teams.map(team => `${this.letter(team)} ${wins[team]}`).join(' — ');
    }

    protected seriesWinnerTeam(): string | null {
        return seriesWinner(this.data.match);
    }

    protected letter(team: string): string {
        return teamLetter(team);
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected close(choice: SparResultChoice): void {
        this.dialogRef.close(choice);
    }
}
