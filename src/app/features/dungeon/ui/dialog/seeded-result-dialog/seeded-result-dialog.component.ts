import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibCopyDirective, LibGameButtonDirective, LibIconComponent } from '@singularity/ngx-ui';
import type { SeededRunMode } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { SeededResult } from '../../../../../shared/lib/records/seeded-records';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SEEDED_END_KEYS, cutShortByRestart, formatSeededTime, seededPresetName, seededRecordingLine, seededShareLine, seededTeamLine } from '../../../lib/seeded-entry';
import { seededRewardView } from '../../../lib/seeded-reward-lines';
import { SeededBoardDialogComponent, type SeededBoardData } from '../seeded-board-dialog/seeded-board-dialog.component';

/** What the result screen shows: the attempt just finished (or today's, opened again from the gate). */
export interface SeededResultData {
    readonly mode: SeededRunMode;
    readonly result: SeededResult;
    /** The weekly's best attempt of the week (this one included), or null. */
    readonly best: SeededResult | null;
    /** The week's preset id (`dungeon.seeded.preset.<id>`), or null for the daily. */
    readonly presetId: string | null;
    /**
     * Offer the friends board (SR-5): the caller sets it for a signed-in
     * player in a build with a server. A guest's screen has no button, and
     * its recording line says why the attempt is on no board.
     */
    readonly board?: boolean;
}

/** One line of the facts list. */
interface ResultFact {
    readonly key: string;
    readonly label: string;
    readonly value: string;
}

/**
 * The seeded runs' result screen (doc 87 §4.4, ticket SR-3): the deepest
 * floor, the game turns taken, the time from the first floor to the last,
 * how the run ended, and the line Copy result puts on the clipboard, plain
 * text for Discord. It replaces the expedition results dialog SR-2 ended a
 * seeded run on, because a seeded run keeps nothing that dialog reports.
 *
 * The share line sits in a read-only text box (selected whole on focus, so
 * a player whose clipboard is out of reach can still copy it by hand), and
 * Copy result is ngx-ui's `libCopy`, which announces its own outcome: the
 * Share seed dialog's pattern. Both buttons are `libGameBtn`, so keyboard,
 * pad and touch press them the same way, and Close is also the frame's X
 * and Escape.
 *
 * The weekly says what the week's rewarded attempt paid (doc 87 §10.2,
 * `seededRewardView`): the seal, the Poké, each Trial Chest item and a badge
 * earned for the first time, or, on a practice attempt, what the rewarded
 * one would have paid at that depth. Every line is words with an icon beside
 * them, never a color.
 */
@Component({
    selector: 'app-seeded-result-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective, LibIconComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="run" data-testid="seeded-result-run">{{ runLine }}</p>
            <p class="heading" data-testid="seeded-result-heading">{{ heading }}</p>
            <dl class="facts">
                @for (fact of facts; track fact.key) {
                <div class="fact" [attr.data-fact]="fact.key">
                    <dt>{{ fact.label }}</dt>
                    <dd>{{ fact.value }}</dd>
                </div>
                }
            </dl>
            @if (reward; as reward) {
            <section class="reward" [attr.data-reward]="reward.kind" data-testid="seeded-result-reward" aria-labelledby="pmd-seeded-result-reward">
                <h3 class="reward-title" id="pmd-seeded-result-reward">{{ reward.heading }}</h3>
                <ul class="reward-lines">
                    @for (line of reward.lines; track line.key) {
                    <li [attr.data-reward-line]="line.key"><lib-icon class="reward-icon" [name]="line.icon" />{{ line.text }}</li>
                    }
                </ul>
            </section>
            }
            @if (note) {
            <p class="note" data-testid="seeded-result-note">{{ note }}</p>
            }
            <p class="note" data-testid="seeded-result-recording">{{ recordingLine }}</p>
            @if (teamLine) {
            <p class="note" data-testid="seeded-result-team">{{ teamLine }}</p>
            }
            <label class="label" for="pmd-seeded-result-line">{{ t('dungeon.seeded.result.share_label') }}</label>
            <textarea
                id="pmd-seeded-result-line"
                class="line"
                data-testid="seeded-result-line"
                readonly
                rows="2"
                spellcheck="false"
                [value]="line"
                (focus)="selectAll($event)"
            ></textarea>
            <!-- Not a live region: libCopy has already announced it. -->
            <p class="status">{{ copier.message() }}</p>
            <div class="actions" pmdDialogFooter>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="seeded-result-copy"
                    cdkFocusInitial
                    [libCopy]="line"
                    [libCopyMessage]="t('dungeon.seeded.result.copied')"
                    [libCopyFailedMessage]="t('dungeon.seeded.result.copy_failed')"
                    #copier="libCopy"
                >
                    {{ t('dungeon.seeded.result.copy') }}
                </button>
                @if (data.board) {
                <button type="button" libGameBtn variant="secondary" data-testid="seeded-result-board" (click)="openBoard()">
                    {{ t('dungeon.seeded.board.open') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" data-testid="seeded-result-close" (click)="close()">
                    {{ t('dungeon.seeded.result.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .run,
            .heading,
            .note {
                margin: 0 0 calc(8px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .run {
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .heading {
                font-size: calc(15px * var(--ui-font-scale, 1));
            }

            .facts {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 4px 16px;
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
            }

            .fact {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .fact dt {
                color: rgba(255, 255, 255, 0.8);
            }

            .fact dd {
                margin: 0;
                font-weight: bold;
            }

            .reward {
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
                padding: 8px 10px;
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .reward-title {
                margin: 0 0 4px;
                font-size: inherit;
                line-height: 1.4;
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .reward-lines {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .reward-lines li {
                display: flex;
                align-items: baseline;
                gap: 6px;
            }

            .reward-icon {
                flex: none;
                font-size: 1.1em;
                align-self: center;
            }

            .label {
                display: block;
                margin: 0 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .line {
                box-sizing: border-box;
                width: 100%;
                resize: none;
                padding: 8px 10px;
                font-family: ui-monospace, "Courier New", monospace;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: #fff;
                background: rgba(0, 0, 0, 0.45);
                /* White at 0.5 against the frame's navy and this fill, as the
                   Share seed field's edge (WCAG 1.4.11). */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }

            .status {
                margin: 6px 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .status:empty {
                display: none;
            }

            .actions {
                display: flex;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class SeededResultDialogComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<SeededResultData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);

    protected readonly title = this.t(this.data.mode === 'weekly' ? 'dungeon.seeded.name.weekly' : 'dungeon.seeded.name.daily');

    /** Which run: the day, or the week and its preset team. */
    protected readonly runLine = this.data.presetId
        ? this.t('dungeon.seeded.result.run_weekly', {
              key: this.data.result.key,
              preset: seededPresetName((key, params) => this.t(key, params), this.data.presetId),
          })
        : this.t('dungeon.seeded.result.run_daily', { key: this.data.result.key });

    protected readonly heading = this.t(SEEDED_END_KEYS[this.data.result.end].heading);

    protected readonly facts: readonly ResultFact[] = [
        {
            key: 'floor',
            label: this.t('dungeon.seeded.result.label.floor'),
            value: this.t('dungeon.seeded.result.value.floor', { floor: this.data.result.floor }),
        },
        { key: 'turns', label: this.t('dungeon.seeded.result.label.turns'), value: String(this.data.result.turns) },
        { key: 'time', label: this.t('dungeon.seeded.result.label.time'), value: formatSeededTime(this.data.result.elapsedMs) },
        { key: 'end', label: this.t('dungeon.seeded.result.label.end'), value: this.t(SEEDED_END_KEYS[this.data.result.end].word) },
    ];

    /**
     * The line under the facts: the daily's one attempt, said once it is
     * spent; the weekly's best of the week, or that this one is it.
     */
    protected readonly note = this.noteLine();

    /** Where the attempt stands with the server (SR-5): recorded and its time, owed, refused, or never recorded. */
    protected readonly recordingLine = seededRecordingLine((key, params) => this.t(key, params), this.data.mode, this.data.result);

    /** The week's reward (doc 87 §10.2): what this attempt was paid, or would have been. Null for the daily. */
    protected readonly reward = seededRewardView((key, params) => this.t(key, params), this.data.mode, this.data.result);

    /** The server's verdict on a recorded daily's team (doc 87 §5.3.1, SR-8): whether it can go on the public board, or why not. */
    protected readonly teamLine = seededTeamLine((key, params) => this.t(key, params), this.data.result);

    /** The line Copy result puts on the clipboard, in the player's language. */
    protected readonly line = seededShareLine((key, params) => this.t(key, params), this.data.mode, this.data.result);

    protected selectAll(event: Event): void {
        (event.target as HTMLTextAreaElement).select();
    }

    protected close(): void {
        this.dialogRef.close();
    }

    /** The friends board over this screen, on this run's mode; closing it comes back here. */
    protected openBoard(): void {
        this.dialogs.open<SeededBoardDialogComponent, SeededBoardData>(SeededBoardDialogComponent, { data: { mode: this.data.mode } });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private noteLine(): string {
        if (this.data.mode === 'daily') {
            // Not today's one attempt when the floors changed under it: a fresh one is open, as the line below says.
            return cutShortByRestart(this.data.result) ? '' : this.t('dungeon.seeded.result.note_daily');
        }
        const best = this.data.best;
        if (!best) return '';
        const mine = this.data.result;
        if (best.at === mine.at && best.floor === mine.floor && best.elapsedMs === mine.elapsedMs) {
            return this.t('dungeon.seeded.result.note_best_new');
        }
        return this.t('dungeon.seeded.result.note_best', { floor: best.floor, time: formatSeededTime(best.elapsedMs) });
    }
}
