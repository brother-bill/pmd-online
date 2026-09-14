import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { FeatureGateService } from '../../../../core/services/town/feature-gate.service';
import type { TownFeatureState } from '../../../../core/services/town/feature-gate.service';
import { HubChatterService } from '../../../../core/services/story/hub-chatter.service';

/**
 * The Team Log (doc 19; doc 14 §2 item 8): the book the team keeps about
 * the town. The CHARTER page lists every town feature the guild's founding
 * ledger names, Remembered or Forgotten — with the hint line from the NPC
 * who would know while it's forgotten, and their standing line once it's
 * back. This is how players learn what there is to unlock; the ledger
 * itself is recovered in the `square.charter` hub scene.
 *
 * The TOWN page is what the town SAID: the session log of ambient chatter
 * (doc 20 §5), which is also the accessible copy of a layer that otherwise
 * exists only as timed bubbles on a canvas. Doc 20 §7's standings-in-prose
 * join this page when something finally writes a standing.
 *
 * Rows are plain focusable buttons: DialogService's roving focus walk
 * gives keyboard and d-pad navigation for free; state is carried as text
 * plus a glyph, never colour alone.
 *
 * ## Why this one is NOT a cursor list (doc 29 §7a, third row)
 *
 * Doc 29 §1 listed the Charter page as a chooser to migrate "for
 * consistency". Read against §7a's actual rule — which is about what a row
 * lets you DO — it is not a chooser at all, and windowing it would have made
 * the page worse in three ways at once:
 *
 * - **Nothing here is choosable.** The row is a `<button>` with no click
 *   handler and `cursor: default`; it exists so the dialog's roving walk has
 *   something to land on while you READ. A cursor on a row that selects
 *   nothing is exactly what §8 fences.
 * - **It cannot overflow.** `TOWN_FEATURES` is eight entries, fixed. There
 *   is no scrollbar here to remove, so "consistency" is achieved by leaving
 *   it alone — windowing would ADD a 44px rail and a "Page 1 / 1" counter to
 *   a list that already fits.
 * - **The rows are prose.** A feature's hint runs to 210 characters. Uniform
 *   rows would mean clamping that to a fixed box, i.e. losing text with no
 *   scroll and no page to reach it on.
 *
 * The Town page is a `role="log"` transcript, which §8 fences outright. So
 * this dialog hands scrolling back to the frame body — the ordinary
 * `scroll="body"` every non-chooser uses — instead of declaring a scroller
 * of its own. The panel keeps a min-height floor so switching tabs does not
 * collapse the dialog to the height of a placeholder.
 */
@Component({
    selector: 'app-team-log-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.square.log.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('story.square.log.title') }}</h2>
            <div class="tabs" role="tablist" pmdDialogHeader>
                @for (tabDef of tabs; track tabDef.key) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === tabDef.key"
                    [class.active]="tab() === tabDef.key"
                    (click)="tab.set(tabDef.key)">
                    {{ t(tabDef.labelKey) }}
                </button>
                }
            </div>
            <!-- A floor, not a fixed height: the body owns the scroll (see
                 the component docblock — neither tab is a chooser), and the
                 floor is what keeps a tab switch from collapsing the frame. -->
            <div class="tab-panel">
                @if (tab() === 'charter') {
                <ul class="features" role="list">
                    @for (row of rows(); track row.def.id) {
                    <li>
                        <button type="button" class="feature-row">
                            <span class="feature-head">
                                <span class="feature-name">{{
                                    t(row.def.keyBase + '.name')
                                }}</span>
                                <span
                                    class="feature-state"
                                    [class.remembered]="row.remembered">
                                    <span aria-hidden="true">{{
                                        row.remembered ? '🔆' : '···'
                                    }}</span>
                                    {{
                                        t(
                                            row.remembered
                                                ? 'story.square.log.state.remembered'
                                                : 'story.square.log.state.forgotten'
                                        )
                                    }}
                                </span>
                            </span>
                            <span class="feature-keeper">{{
                                speciesName(row.def.keeper)
                            }}</span>
                            <span class="feature-line">{{
                                t(row.def.keyBase + (row.remembered ? '.open' : '.hint'))
                            }}</span>
                        </button>
                    </li>
                    }
                </ul>
                } @else { @if (overheard().length === 0) {
                <p class="town-placeholder">
                    {{ t('story.square.log.town.placeholder') }}
                </p>
                } @else {
                <p class="town-hint">{{ t('story.square.log.town.hint') }}</p>
                <ul
                    class="overheard"
                    role="log"
                    [attr.aria-label]="t('story.square.log.town.heading')">
                    @for (line of overheard(); track $index) {
                    <li>
                        <span class="overheard-speaker">{{ line.speakerName }}</span>
                        <span class="overheard-text">{{ line.text }}</span>
                    </li>
                    }
                </ul>
                } }
            </div>
            <button
                type="button"
                class="pmd-button close"
                pmdDialogFooter
                (click)="dialogRef.close()">
                {{ t('story.square.log.close') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            /* A floor rather than a fixed height with a scroller of its
               own. Neither page here is a chooser (doc 29 §7a's third row):
               the Charter is eight fixed rows of prose that cannot overflow,
               and the Town page is a role="log" transcript §8 fences. So the
               frame body scrolls, as it does for every non-chooser, and this
               only has to stop a tab switch collapsing the dialog. */
            .tab-panel {
                min-height: calc(40dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .features {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .feature-row {
                display: flex;
                flex-direction: column;
                width: 100%;
                text-align: left;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                cursor: default;
            }

            .feature-head {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                align-items: baseline;
            }

            .feature-state {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .feature-state.remembered {
                color: var(--pmd-gold-bright);
            }

            .feature-keeper {
                margin-top: 2px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .feature-line {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.45;
                opacity: 0.9;
            }

            .town-placeholder {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.5;
                opacity: 0.8;
            }

            .town-hint {
                margin: 0 0 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.5;
                opacity: 0.75;
            }

            .overheard {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .overheard li {
                display: flex;
                flex-direction: column;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
            }

            .overheard-speaker {
                font-size: calc(10px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal keyword */
                line-height: 1.4;
                color: #80d8ff;
            }

            .overheard-text {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.45;
                opacity: 0.9;
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
                font: inherit;
                padding: 6px 14px;
            }
        `,
    ],
})
export class TeamLogDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly gates = inject(FeatureGateService);
    private readonly chatter = inject(HubChatterService);

    /**
     * Everything the square said in earshot this session (doc 20 §5).
     * Ambient lines float in bubbles on a timer, over a canvas no screen
     * reader can reach — this page is the channel that makes that
     * acceptable: the same words, in text, readable at any pace.
     */
    protected readonly overheard = this.chatter.overheard;

    protected readonly tabs = [
        { key: 'charter' as const, labelKey: 'story.square.log.tab.charter' },
        { key: 'town' as const, labelKey: 'story.square.log.tab.town' },
    ];
    protected readonly tab = signal<'charter' | 'town'>('charter');

    /** Charter rows — the whole registry, evaluated (config-driven). */
    protected readonly rows = signal<TownFeatureState[]>([]);

    constructor() {
        void this.gates.snapshot().then(rows => this.rows.set(rows));
    }

    /** Key → prose; a missing key renders AS the key (authors see gaps). */
    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }

    /** Species display name through i18n, species fallback (doc 13 §14). */
    protected speciesName(species: string): string {
        const key = `species.${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const value = this.trans.instant(key);
        return typeof value === 'string' && value !== key ? value : species;
    }
}
