import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { milestoneKey } from '../summary/restaurant-summary.model';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { WeeklyBoardDialogComponent } from '../dialog/weekly-board/weekly-board-dialog.component';
import type { RecordsBoardView } from './restaurant-records-board.model';

/**
 * Spinda's records board (doc 45 §16.5) — the café's walk-up station of
 * bests: the level, the best run, this week's Weekly Shift, the best day on
 * each layout, runs completed, and the milestones as a trophy grid. It reports what
 * `recordsBoardOf` read off the save and computes nothing.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome (screen space). Its one
 * control opens the Weekly Shift's friends board (§20.3) on top; B, Escape
 * and the frame's X end it (#3392). Focus opens parked on the title
 * (`cdkFocusInitial`, no ring): a board opened to be read should not open
 * with a button under the cursor. Stars are drawn AND counted in words
 * (1.4.1), like the results dialog's.
 */
@Component({
    selector: 'app-restaurant-records-board',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.records.title')">
            <div pmdDialogHeader>
                <p class="cafe-name">{{ cafeName() }}</p>
                <h2 class="title" tabindex="-1" data-lib-focus-target cdkFocusInitial>
                    {{ t('story.restaurant.records.title') }}
                </h2>
            </div>
            <div class="body">
                <p class="level">
                    {{ t('story.restaurant.records.level', { level: v.level, stars: v.xp }) }}
                    @if (v.next !== null) {
                        <span class="next">{{ t('story.restaurant.records.next', { stars: v.next }) }}</span>
                    }
                </p>

                <section aria-labelledby="records-run">
                    <h3 id="records-run">{{ t('story.restaurant.records.bestRunHeading') }}</h3>
                    @if (v.bestRun; as run) {
                        <p>{{ t('story.restaurant.records.bestRun', { days: run.days, of: run.of, takings: run.takings }) }}</p>
                    } @else {
                        <p class="none">{{ t('story.restaurant.records.noRun') }}</p>
                    }
                    <p>{{ t('story.restaurant.records.runsCompleted', { runs: v.runsCompleted }) }}</p>
                </section>

                <section aria-labelledby="records-weekly">
                    <h3 id="records-weekly">{{ t('story.restaurant.weekly.title') }}</h3>
                    @if (v.weekly; as best) {
                        <p>{{ t('story.restaurant.weekly.best', { takings: best.takings, served: best.served }) }}</p>
                    } @else {
                        <p class="none">{{ t('story.restaurant.weekly.noBest') }}</p>
                    }
                    <button type="button" libGameBtn variant="secondary" class="board" (click)="openBoard()">
                        {{ t('story.restaurant.weekly.board.title') }}
                    </button>
                </section>

                <section aria-labelledby="records-days">
                    <h3 id="records-days">{{ t('story.restaurant.records.bestDayHeading') }}</h3>
                    <table class="days">
                        <tbody>
                            @for (row of v.layouts; track row.blueprintId) {
                                <tr>
                                    <th scope="row">{{ t(row.nameKey) }}</th>
                                    @if (row.best; as best) {
                                        <td>
                                            <span class="glyphs" aria-hidden="true">{{ stars(best.stars) }}</span>
                                            <span class="sr-only">{{ t('story.restaurant.records.stars', { stars: best.stars }) }}</span>
                                        </td>
                                        <td class="num">{{ t('story.restaurant.records.takings', { takings: best.score }) }}</td>
                                    } @else {
                                        <td colspan="2" class="none">{{ t('story.restaurant.records.notYet') }}</td>
                                    }
                                </tr>
                            }
                        </tbody>
                    </table>
                </section>

                <section aria-labelledby="records-trophies">
                    <h3 id="records-trophies">{{ t('story.restaurant.records.trophies') }}</h3>
                    @if (v.milestones.length > 0) {
                        <ul class="trophies">
                            @for (id of v.milestones; track id) {
                                <li class="trophy">
                                    <span class="cup" aria-hidden="true">🏆</span>
                                    <span>{{ milestoneName(id) }}</span>
                                </li>
                            }
                        </ul>
                    } @else {
                        <p class="none">{{ t('story.restaurant.records.noTrophies') }}</p>
                    }
                </section>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(500px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }
            .cafe-name {
                margin: 0 0 2px;
                font-size: 12px;
                line-height: 1.3;
                letter-spacing: 1px;
                color: var(--pmd-gold, #f8d030);
            }
            .title {
                margin: 0 0 6px;
                font-size: 18px;
            }
            .body {
                display: grid;
                gap: 10px;
                font-size: 13px;
                line-height: 1.4;
            }
            h3 {
                margin: 0 0 4px;
                font-size: 14px;
                line-height: 1.3;
                color: var(--pmd-gold, #f8d030);
            }
            p {
                margin: 0;
            }
            .board {
                margin-top: 6px;
            }
            .next {
                display: block;
                opacity: 0.85;
            }
            .none {
                opacity: 0.75;
            }
            .days {
                width: 100%;
                border-collapse: collapse;
            }
            .days th {
                text-align: left;
                font-weight: normal;
            }
            .days .num {
                text-align: right;
            }
            .glyphs {
                color: var(--pmd-gold, #f8d030);
                letter-spacing: 2px;
                line-height: 1.2;
            }
            .trophies {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
                gap: 6px;
            }
            .trophy {
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 4px 6px;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }
            .cup {
                line-height: 1.2;
            }
        `,
    ],
})
export class RestaurantRecordsBoardComponent {
    protected readonly v = inject<RecordsBoardView>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly dialogs = inject(DialogService);
    /** The café's name (R18): the run's sign — the host's in a party — else this save's own. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t(CAFE_NAME_DEFAULT_KEY);
    }

    /** The Weekly Shift's friends board, over this one. */
    protected openBoard(): void {
        this.dialogs.open(WeeklyBoardDialogComponent);
    }

    protected stars(count: number): string {
        const n = Math.max(0, Math.min(3, count));
        return '★'.repeat(n) + '☆'.repeat(3 - n);
    }

    /**
     * A milestone's name — R14 owns the ids and their `story.restaurant.reward.*`
     * rows; one this build has no row for reads as its id, never as a raw key.
     *
     * The same key Spinda's board names it with. This used to ask for
     * `<row>.name`, which no row has, so every trophy read as its id
     * ("three star x3") and the fallback hid it (i18n-keys.spec.ts found it).
     */
    protected milestoneName(id: string): string {
        const key = milestoneKey(id);
        const name = this.t(key);
        return name === key ? id.replace(/[_-]+/g, ' ') : name;
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
