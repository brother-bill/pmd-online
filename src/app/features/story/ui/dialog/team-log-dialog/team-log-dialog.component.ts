import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { FlowerPictureComponent } from '../../../../../shared/components/item-icon/flower-picture.component';
import { FeatureGateService } from '../../../../town/services/feature-gate.service';
import type { TownFeatureState } from '../../../../town/services/feature-gate.service';
import { HubChatterService } from '../../../services/hub-chatter.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { ledgerRows, speciesComplete } from '../../../../../shared/lib/garden/garden';
import type { LedgerRow } from '../../../../../shared/lib/garden/garden';
import {
    flowerColour,
    flowerColourKey,
    flowerSpeciesKey,
    isRadiantGenes,
} from '../../../../../shared/config/flower-genetics';
import { sanitizeGardenRecord } from '../../../../../shared/lib/garden/garden-tend';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { AssetService } from '../../../../../core/services/asset.service';
import type { FlowerSpecies } from '../../../../../shared/config/flower-genetics';
import { StoryDirectorService } from '../../../services/story-director.service';
import type { StoryKeyItemsView } from '../../../services/story-director.service';
import type { HeldKeyItem } from '../../../../../shared/config/story-key-items.config';
import type { StoryJournalLine, StoryJournalRow, StoryJournalStatus } from '../../../lib/story-journal';
import { dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { formatLocalDateTime } from '../../../../../shared/lib/time/local-time';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { LAST_RUN_LOG_DIALOG } from '../../../../../core/dialogs/last-run-log.dialog';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { SceneLedgerDialogComponent } from '../scene-ledger-dialog/scene-ledger-dialog.component';
import { storyRun } from '../../../config/story-runs.config';
import { storyRunDisplayName } from '../../../config/run-display-name';
import { plainStoryText } from '../story-text-dialog/story-markup';
import { EMPTY_VOW_LOG, type VowLog, type VowLogRow } from '../../../lib/vow-log';
import { VOW_LOG_HEADING_KEY } from '../../../config/vows.config';
import { SCENE_LINE_FALLBACK_NAMES } from '../../../services/scene-ledger.service';

/** A story run left for later, as the Story page lists it (R74). */
interface WaitingRunRow {
    readonly id: string;
    readonly name: string;
    readonly lineKey: string;
}

/** The Key items page's chip per state (text plus a glyph, never color alone). */
const KEY_ITEM_CHIPS: Readonly<Record<HeldKeyItem['state'], { glyph: string; key: string }>> = {
    held: { glyph: '◆', key: 'story.square.log.keys.state.held' },
    'passed-on': { glyph: '◇', key: 'story.square.log.keys.state.passed-on' },
};

/** The Story page's chip per status (text plus a glyph, never colour alone). */
const JOURNAL_CHIPS: Readonly<Record<StoryJournalStatus, { glyph: string; key: string }>> = {
    complete: { glyph: '🔆', key: 'story.square.log.story.state.complete' },
    'in-progress': { glyph: '◐', key: 'story.square.log.story.state.in-progress' },
    locked: { glyph: '···', key: 'story.square.log.story.state.locked' },
    'coming-soon': { glyph: '✦', key: 'story.square.log.story.state.coming-soon' },
};

/**
 * The Team Log (doc 19; doc 14 §2 item 8): the book the team keeps about
 * the town. The CHARTER page lists every town feature the guild's founding
 * ledger names, Remembered or Forgotten — with the hint line from the NPC
 * who would know while it's forgotten, and their standing line once it's
 * back. This is how players learn what there is to unlock; the ledger
 * itself is recovered in the `square.charter` hub scene.
 *
 * Under every page, the footer's Last Expedition button opens the previous
 * run's combat log over this dialog (`LAST_RUN_LOG_DIALOG`; until 2026-12-06
 * a row of the Tab menu's Team page).
 *
 * The KEY ITEMS page lists the story's key items this save has been given
 * (doc 71 §15 items 6, 15): each with what it is, and who carries it or the
 * line said when it was passed on. They are beats, not items
 * (`heldKeyItems`, `shared/config/story-key-items.config.ts`), so the page
 * reads the played beats and nothing else; an item not yet given is not
 * listed, so the page spoils nothing.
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
    imports: [PmdDialogFrameComponent, PmdTabStripComponent, LibGameButtonDirective, FlowerPictureComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.square.log.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('story.square.log.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                [ariaLabel]="t('story.square.log.title')" />
            <!-- A floor, not a fixed height: the body owns the scroll (see
                 the component docblock — neither tab is a chooser), and the
                 floor is what keeps a tab switch from collapsing the frame. -->
            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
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
                } @else if (tab() === 'garden') {
                <!-- The Garden Ledger (doc 31 §2.1, D4). Every species-colour
                     there is, found or not: a collection page that only listed
                     what you have could not tell you what is left, which is
                     the whole reason the fish record shows its gaps. -->
                <p class="town-hint">{{ t('story.home.garden.ledger.hint') }}</p>
                @for (group of gardenGroups(); track group.species) {
                <h3 class="garden-species">
                    {{ t(group.nameKey) }}
                    <span class="garden-count">
                        {{ group.found }} / {{ group.rows.length }}
                        @if (group.complete) {
                        <span class="garden-complete">
                            <span aria-hidden="true">🔆</span>
                            {{ t('story.home.garden.ledger.complete') }}
                        </span>
                        }
                        <!-- v2: a radiant flower of this species has bloomed
                             here. Said in words beside its glyph, never
                             colour alone. -->
                        @if (group.radiant) {
                        <span class="garden-radiant">
                            <span aria-hidden="true">✧</span>
                            {{ t('story.home.garden.radiant') }}
                        </span>
                        }
                    </span>
                </h3>
                <ul class="garden-rows" role="list">
                    @for (row of group.rows; track row.colour) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="feature-row garden-row">
                            <app-flower-picture class="garden-flower" [species]="row.species" [colour]="row.colour" [known]="!!row.day" />
                            <span class="feature-head">
                                <span class="feature-name">
                                    {{ t(row.colourKey) }}
                                    @if (row.hybrid) {
                                    <small class="garden-hybrid">
                                        <span aria-hidden="true">✦</span>
                                        {{ t('story.home.garden.ledger.hybrid') }}
                                    </small>
                                    }
                                </span>
                                <!-- State as text plus a glyph, never colour
                                     alone (WCAG 1.4.1) — which matters twice
                                     over on a page about colours. -->
                                <span class="feature-state" [class.remembered]="!!row.day">
                                    <span aria-hidden="true">{{ row.day ? '🌼' : '···' }}</span>
                                    {{
                                        row.day
                                            ? t('story.home.garden.ledger.found')
                                            : t('story.home.garden.ledger.unfound')
                                    }}
                                </span>
                            </span>
                            @if (row.day) {
                            <span class="feature-keeper">{{ row.day }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                }
                <!-- v2: the seed bags this save holds, each a seed dug up or
                     gifted with its genes kept, waiting to be planted. -->
                <h3 class="garden-bags">
                    <span class="garden-bags-title">
                        <img class="garden-bag-icon" alt="" [src]="seedBagIcon" />
                        {{ t('story.home.garden.ledger.seed-bags') }}
                    </span>
                    <span class="garden-count">{{ seedBags().length }} / {{ seedBagCap }}</span>
                </h3>
                @if (seedBags().length === 0) {
                <p class="town-hint">{{ t('story.home.garden.ledger.seed-bags-empty') }}</p>
                } @else {
                <ul class="garden-rows" role="list">
                    @for (bag of seedBags(); track $index) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="feature-row garden-bag-row">
                            <span class="feature-head">
                                <span class="feature-name">
                                    {{ seedBagLine(bag) }}
                                    @if (bag.radiant) {
                                    <small class="garden-radiant">
                                        <span aria-hidden="true">✧</span>
                                        {{ t('story.home.garden.radiant') }}
                                    </small>
                                    }
                                </span>
                            </span>
                        </button>
                    </li>
                    }
                </ul>
                }
                } @else if (tab() === 'story') {
                <!-- The Story page (doc 68 §3.6): every campaign and whether
                     there is story left to unlock. Read-only rows, like the
                     Charter's. -->
                <p class="town-hint">{{ t('story.square.log.story.hint') }}</p>
                <!-- The scene ledger (R86): the scenes this save has seen,
                     replayed read-only in the story box. -->
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="ledger-open"
                    data-testid="team-log-scenes"
                    (click)="openSceneLedger()">
                    {{ t('story.ledger.open') }}
                </button>
                <ul class="features" role="list">
                    <!-- A story run the team put off (R74): named as waiting,
                         with where to start it, above the campaigns. -->
                    @for (run of waitingRuns(); track run.id) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="feature-row" data-team-log-waiting>
                            <span class="feature-head">
                                <span class="feature-name">{{ run.name }}</span>
                                <span class="feature-state">
                                    <span aria-hidden="true">✦</span>
                                    {{ t('story.square.log.story.state.waiting') }}
                                </span>
                            </span>
                            <span class="feature-line">{{ t(run.lineKey) }}</span>
                            <span class="feature-keeper">{{ t('story.square.log.story.waiting.where') }}</span>
                        </button>
                    </li>
                    }
                    @for (row of journal(); track row.id) {
                    <li>
                        <!-- Read-only like the Charter's rows (a stop for the
                             roving walk, no click), but on the lib's card. -->
                        <button type="button" libGameBtn variant="card" class="feature-row">
                            <span class="feature-head">
                                <span class="feature-name">{{ t(row.nameKey) }}</span>
                                <span class="feature-state" [class.remembered]="row.status === 'complete'">
                                    <span aria-hidden="true">{{ chip(row.status).glyph }}</span>
                                    {{ t(chip(row.status).key) }}
                                </span>
                            </span>
                            @if (row.status === 'in-progress') {
                            <span class="feature-keeper">{{ progress(row) }}</span>
                            }
                            @if (row.blurbKey) {
                            <span class="feature-line">{{ t(row.blurbKey) }}</span>
                            }
                            <!-- What comes next, or what opens a locked act
                                 (Discord pass dec7): an act waits for its
                                 scenes, not only its dungeons. -->
                            @if (row.next; as next) {
                            <span class="feature-keeper" data-team-log-next>{{ line(next) }}</span>
                            }
                            @if (row.unlock; as unlock) {
                            <span class="feature-keeper" data-team-log-unlock>{{ line(unlock) }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                <p class="town-hint">{{ t('story.square.log.story.more') }}</p>
                <!-- In your own words (doc 68 §3.4, doc 70 §14 item 13, doc 71
                     §15 item 12): each vow the hero answered, and what they
                     kept, in the words the prompt showed. Read-only rows, like
                     the journal's; no section at all before the first vow. -->
                @if (vowLog().rows.length > 0) {
                <h3 class="vow-heading" data-team-log-vows>{{ t(vowHeadingKey) }}</h3>
                <ul class="features" role="list">
                    @for (row of vowLog().rows; track row.id) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="feature-row" [attr.data-team-log-vow]="row.id">
                            <span class="feature-head">
                                <span class="feature-name">{{ t(row.headingKey) }}</span>
                            </span>
                            <span class="feature-line vow-answer">{{ answer(row) }}</span>
                        </button>
                    </li>
                    }
                </ul>
                }
                } @else if (tab() === 'keys') {
                <!-- The story's key items (doc 71 §15 items 6, 15): read-only
                     rows like the Story page's, held or passed on. -->
                @if (keyItems().items.length === 0) {
                <p class="town-placeholder">{{ t('story.square.log.keys.placeholder') }}</p>
                } @else {
                <p class="town-hint">{{ t('story.square.log.keys.hint') }}</p>
                <ul class="features" role="list">
                    @for (item of keyItems().items; track item.def.id) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="feature-row" data-team-log-key-item>
                            <span class="feature-head">
                                <span class="feature-name">{{ keyText(item.def.nameKey) }}</span>
                                <span class="feature-state" [class.remembered]="item.state === 'held'">
                                    <span aria-hidden="true">{{ keyChip(item).glyph }}</span>
                                    {{ t(keyChip(item).key) }}
                                </span>
                            </span>
                            <span class="feature-line">{{ keyText(item.def.descKey) }}</span>
                            @if (keyItemWhere(item); as where) {
                            <span class="feature-keeper">{{ where }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                } } @else { @if (overheard().length === 0) {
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
                        <span class="overheard-text">{{ plain(line.text) }}</span>
                    </li>
                    }
                </ul>
                } }
            </div>
            <!-- The last expedition's combat log, over this dialog (owner
                 2026-12-06: it left the Tab menu's Team page for here). In
                 the footer, so every page offers it; always offered, since
                 with no run behind it the page says so. -->
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="last-run-open"
                pmdDialogFooter
                data-testid="team-log-last-run"
                (click)="openLastRunLog()">
                {{ t('story.dungeon.lastLog.open') }}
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
                display: block;
                margin-bottom: 8px;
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            .feature-state.remembered {
                color: var(--pmd-gold-bright);
            }

            .feature-keeper {
                margin-top: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .feature-line {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.45;
                opacity: 0.9;
            }

            /* The Garden Ledger (doc 31 §2.1). Same row idiom as the Charter
               — a focusable button that selects nothing, so the dialog's
               roving walk has something to land on while you READ. */
            .garden-species,
            .garden-bags {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 8px;
                margin: 10px 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal
                   keyword — zoom re-resolves it at every used size. */
                line-height: 1.4;
                color: var(--pmd-gold-bright);
            }

            .garden-count {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
                color: inherit;
            }

            .garden-complete {
                margin-left: 6px;
                color: #9fe07f;
            }

            .garden-radiant {
                margin-left: 6px;
                color: var(--pmd-gold-bright);
            }

            .garden-bags-title {
                display: inline-flex;
                align-items: center;
                gap: 6px;
            }

            .garden-bag-icon {
                width: 1.2em;
                height: 1.2em;
                image-rendering: pixelated;
            }

            .garden-rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* A tile each, the flower over its words: a species' colors side by side, on a phone too. */
            .garden-rows:has(.garden-row) {
                display: grid;
                grid-template-columns: repeat(4, minmax(0, 1fr));
                gap: 4px;
            }

            .garden-row {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                height: 100%;
                margin-bottom: 0;
                padding: 5px;
                text-align: center;
            }

            .garden-row .feature-head {
                flex-direction: column;
                align-items: center;
                gap: 0;
            }

            .garden-flower {
                width: 40px;
                height: 40px;
            }

            .garden-hybrid {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: #d7a8ff;
            }

            .vow-heading {
                margin: 10px 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal keyword. */
                line-height: 1.4;
                color: var(--pmd-gold-bright);
            }

            .last-run-open {
                display: block;
                width: 100%;
                min-height: 44px;
                margin: 8px 0 0;
            }
            .ledger-open {
                display: block;
                width: 100%;
                min-height: 44px;
                margin: 0 0 8px;
            }

            .town-placeholder {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.5;
                opacity: 0.8;
            }

            .town-hint {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                /* Screen space: an explicit line box, never the normal keyword */
                line-height: 1.4;
                color: var(--pmd-info);
            }

            .overheard-text {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.45;
                opacity: 0.9;
            }
        `,
    ],
})
export class TeamLogDialogComponent {
    private readonly words = injectText();
    private readonly trans = inject(TranslationService);
    private readonly gates = inject(FeatureGateService);
    private readonly chatter = inject(HubChatterService);
    private readonly records = inject(TownRecordsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);

    /**
     * Everything the square said in earshot this session (doc 20 §5).
     * Ambient lines float in bubbles on a timer, over a canvas no screen
     * reader can reach — this page is the channel that makes that
     * acceptable: the same words, in text, readable at any pace.
     */
    protected readonly overheard = this.chatter.overheard;

    /**
     * Labels resolved once, at construction: the strip prints strings, not
     * keys, and a dialog is built fresh every time it is opened — which is
     * also when a language change would take.
     */
    protected readonly tabs = [
        { key: 'charter' as const, label: this.t('story.square.log.tab.charter') },
        { key: 'garden' as const, label: this.t('story.square.log.tab.garden') },
        { key: 'town' as const, label: this.t('story.square.log.tab.town') },
        { key: 'story' as const, label: this.t('story.square.log.tab.story') },
        { key: 'keys' as const, label: this.t('story.square.log.tab.keys') },
    ];
    protected readonly tab = signal<'charter' | 'garden' | 'town' | 'story' | 'keys'>('charter');

    /** The Key items page (doc 71 §15 items 6, 15), read once when the dialog opens. */
    protected readonly keyItems = signal<StoryKeyItemsView>({ items: [], names: null });

    /** The Story page's rows (doc 68 §3.6), read once when the dialog opens. */
    protected readonly journal = signal<StoryJournalRow[]>([]);
    /** Story runs whose beat is due (R74), read once when the dialog opens. */
    protected readonly waitingRuns = signal<WaitingRunRow[]>([]);
    /** The Story page's "In your own words" (doc 68 §3.4), read once when the dialog opens. */
    protected readonly vowLog = signal<VowLog>(EMPTY_VOW_LOG);
    protected readonly vowHeadingKey = VOW_LOG_HEADING_KEY;
    private readonly director = inject(StoryDirectorService);

    /** Charter rows — the whole registry, evaluated (config-driven). */
    protected readonly rows = signal<TownFeatureState[]>([]);

    /**
     * The Garden Ledger (doc 31 §2.1, D4), grouped by species.
     *
     * Read once when the dialog opens, like the Charter above: the garden
     * only changes at a day roll or a watering, neither of which can happen
     * while a modal is up. `ledgerRows` is pure, so the grouping is the only
     * work this component does.
     *
     * A page and not a dialog of its own, and not a cursor list, for the
     * reasons this component's docblock already gives for the Charter (doc 29
     * §7a): nothing here is choosable, the list is a fixed nineteen rows that
     * cannot overflow into a scroller, and a row's job is to be read.
     */
    protected readonly gardenGroups = signal<
        {
            species: string;
            /**
             * The species' i18n key, resolved HERE rather than assembled in
             * the template. `validate-story-keys.ts` scans for string
             * LITERALS, so a binding that concatenates a key prefix with an
             * id is a key nothing can check — the validator reports the bare
             * prefix as a missing key and the real family as unreferenced,
             * which is how this line got written twice. `flowerSpeciesKey`
             * is the one speller, and the validator enumerates its range.
             */
            nameKey: string;
            complete: boolean;
            /** v2: the garden day this species' first radiant flower bloomed, if one has. */
            radiant?: string;
            found: number;
            rows: (LedgerRow & { colourKey: string })[];
        }[]
    >([]);

    /** v2: the seed bags this save holds, each with the colour its seed blooms. */
    protected readonly seedBags = signal<{ nameKey: string; colourKey: string; radiant: boolean }[]>([]);
    protected readonly seedBagCap = BALANCE.gardenV2.seedBagCap;
    protected readonly seedBagIcon = inject(AssetService).getAssetUrl('item/Seed_Bag.None.png');

    constructor() {
        void this.director
            .journal()
            .then(rows => this.journal.set(rows))
            .catch(this.crashReports.reportRejection('team-log/journal'));
        // Never rejects (the director reports its own failure); the catch is
        // for a stand-in that does.
        void this.director
            .vowLog()
            .then(log => this.vowLog.set(log))
            .catch(this.crashReports.reportRejection('team-log/vow-log'));
        void this.director
            .waitingStoryRuns()
            .then(runs =>
                this.waitingRuns.set(
                    runs.flatMap(run => {
                        const def = storyRun(run.runId);
                        if (!def) return [];
                        const name = storyRunDisplayName(run.runId, key => this.t(key)) ?? def.def.displayName;
                        return [{ id: run.runId, name, lineKey: def.waitingKey }];
                    }),
                ),
            )
            .catch(this.crashReports.reportRejection('team-log/waiting-runs'));
        void this.director
            .keyItems()
            .then(view => this.keyItems.set(view))
            .catch(this.crashReports.reportRejection('team-log/key-items'));
        // Both reads are fire-and-forget: a failed one leaves its section
        // empty and is reported, never an unhandled rejection.
        void this.gates
            .snapshot()
            .then(rows => this.rows.set(rows))
            .catch(this.crashReports.reportRejection('team-log/gates'));
        void this.records
            .garden()
            .then(stored => {
                // A save is as untrusted as a peer: the v2 fields are clamped.
                const record = sanitizeGardenRecord(stored);
                this.seedBags.set((record.seedBags ?? []).map(bag => ({
                    nameKey: flowerSpeciesKey(bag.species),
                    colourKey: flowerColourKey(flowerColour(bag.species, bag.genes)),
                    radiant: isRadiantGenes(bag.genes),
                })));
                const groups = new Map<string, (LedgerRow & { colourKey: string })[]>();
                for (const row of ledgerRows(record)) {
                    const list = groups.get(row.species) ?? [];
                    list.push({ ...row, colourKey: flowerColourKey(row.colour) });
                    groups.set(row.species, list);
                }
                this.gardenGroups.set(
                    [...groups.entries()].map(([species, rows]) => ({
                        species,
                        nameKey: flowerSpeciesKey(species as FlowerSpecies),
                        rows,
                        found: rows.filter(row => !!row.day).length,
                        // Read off the RECORD rather than from `found === length`:
                        // the Wild unlock is what "complete" means to the shop,
                        // and two ways of asking would be two answers to disagree.
                        complete: speciesComplete(record, species as FlowerSpecies),
                        radiant: record.radiant?.[species],
                    })),
                );
            })
            .catch(this.crashReports.reportRejection('team-log/garden'));
    }

    /**
     * The Last Expedition page (`features/dungeon`, opened by its key), over
     * this dialog: closing it comes back to the Team Log.
     */
    protected openLastRunLog(): void {
        this.dialogs.openDialog(LAST_RUN_LOG_DIALOG);
    }
    /** The scene ledger (R86), over this dialog: closing it comes back to the Story page. */
    protected openSceneLedger(): void {
        this.dialogs.open<SceneLedgerDialogComponent, never, void>(SceneLedgerDialogComponent);
    }

    protected chip(status: StoryJournalStatus): { glyph: string; key: string } {
        return JOURNAL_CHIPS[status];
    }

    protected progress(row: StoryJournalRow): string {
        const value = this.trans.instant('story.square.log.story.progress', { done: row.done, total: row.total });
        return typeof value === 'string' ? value : `${row.done} / ${row.total}`;
    }

    /**
     * A Story page line (`StoryJournalLine`): its dungeon and campaign names
     * resolved here, in the player's language, then the line around them.
     */
    protected line(line: StoryJournalLine): string {
        const params: Record<string, string | number> = { ...line.params };
        if (line.dungeonId) params['dungeon'] = dungeonNameById(key => this.t(key), line.dungeonId) ?? line.dungeonId;
        if (line.campaignNameKey) params['name'] = this.t(line.campaignNameKey);
        if (line.opensAt) params['time'] = formatLocalDateTime(line.opensAt);
        const value = this.trans.instant(line.key, params);
        return typeof value === 'string' ? plainStoryText(value) : line.key;
    }

    /**
     * A vow's answer in the prompt's own words. Vow 2's "(Look at
     * {{partner}}.)" names the Partner fielded now, as the prompt did.
     */
    protected answer(row: VowLogRow): string {
        const partner = this.vowLog().partner ?? this.t(SCENE_LINE_FALLBACK_NAMES.partner);
        const value = this.trans.instant(row.answerKey, { partner });
        return typeof value === 'string' ? plainStoryText(value) : row.answerKey;
    }

    protected keyChip(item: HeldKeyItem): { glyph: string; key: string } {
        return KEY_ITEM_CHIPS[item.state];
    }

    /** A key item's name or line, with the pair's names filled in. */
    protected keyText(key: string): string {
        const value = this.trans.instant(key, this.keyItems().names ?? {});
        return typeof value === 'string' ? plainStoryText(value) : key;
    }

    /**
     * Under a key item: who carries it, or the line said when it was passed
     * on ("Returned to Ogerpon."). Null when the save has no pair to name.
     */
    protected keyItemWhere(item: HeldKeyItem): string | null {
        if (item.state === 'passed-on' && item.def.endedBy) return this.keyText(item.def.endedBy.lineKey);
        const names = this.keyItems().names;
        if (!names) return null;
        const value = this.trans.instant('story.square.log.keys.carried-by', {
            name: item.def.holder === 'hero' ? names.player : names.partner,
        });
        return typeof value === 'string' ? plainStoryText(value) : null;
    }

    /** One seed bag's row: its species and the colour its seed blooms. */
    protected seedBagLine(bag: { nameKey: string; colourKey: string }): string {
        const value = this.trans.instant('story.home.garden.ledger.seed-bag', {
            species: this.t(bag.nameKey),
            colour: this.t(bag.colourKey),
        });
        return typeof value === 'string' ? value : this.t(bag.nameKey);
    }

    /**
     * Key → prose; a missing key renders AS the key (authors see gaps). The
     * story box's markup tags come out (story-markup.ts): this page prints
     * story lines as plain text, and a tag here would be a bracket.
     */
    protected t(key: string): string {
        return plainStoryText(this.words(key));
    }

    /** An overheard line as plain text, the box's markup tags taken out. */
    protected plain(text: string): string {
        return plainStoryText(text);
    }

    /** Species display name through i18n, species fallback (doc 13 §14). */
    protected speciesName(species: string): string {
        const key = `species.${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const value = this.trans.instant(key);
        return typeof value === 'string' && value !== key ? value : species;
    }
}
