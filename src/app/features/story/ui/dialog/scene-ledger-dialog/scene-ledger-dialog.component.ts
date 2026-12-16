import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { ScenePack } from '@singularity/pmd-contracts';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PLAYER_STORY_SHELF, SceneLedgerService } from '../../../services/scene-ledger.service';
import type {
    LedgerReplayResult,
    PlayerStoryPlayOutcome,
    PlayerStoryShelfEntry,
    PlayerStoryShelfListing,
    PlayerStoryTemplateEntry,
} from '../../../services/scene-ledger.service';
import { defaultOpenSections } from '../../../lib/scene-ledger';
import { SceneLinesDialogComponent, type SceneLinesDialogData } from '../scene-lines-dialog/scene-lines-dialog.component';
import type { SceneLedgerAct, SceneLedgerEntry } from '../../../lib/scene-ledger';

/** Which sections the player left open, per browser (a set of section ids). */
export const SCENE_LEDGER_OPEN_KEY = 'pmd.sceneLedger.open.v1';

/** The ledger's two tabs (doc 90 §3, Q9): our scenes, and the player's own stories. */
export type SceneLedgerTab = 'scenes' | 'stories';

/**
 * What the ledger is reopened with after a staged replay (the row to focus
 * and how it went) or after one of the player's stories played (its tab
 * and how it went).
 */
export interface SceneLedgerDialogData {
    focusBeat?: string;
    result?: LedgerReplayResult;
    tab?: SceneLedgerTab;
    storyResult?: PlayerStoryPlayOutcome;
}

/** The status line's key for how one of the player's stories played, or null when it needs no word. */
export function storyResultKey(outcome: PlayerStoryPlayOutcome): string | null {
    return outcome === 'played' ? null : `story.ledger.stories.result.${outcome}`;
}

/** The status line's key for a replay's result, or null when it needs no word. */
export function replayResultKey(result: LedgerReplayResult): string | null {
    if (result.mode === 'stage') {
        switch (result.outcome) {
            case 'replayed':
            case 'left':
                return 'story.ledger.replay.done';
            case 'backup':
                return 'story.ledger.replay.backup';
            case 'travel':
            case 'failed':
            case 'no-stage':
                return 'story.ledger.replay.failed';
        }
    }
    if (!result.played) return null;
    switch (result.block) {
        case 'company':
            return 'story.ledger.replay.lines-company';
        case 'dungeon':
            return 'story.ledger.replay.lines-dungeon';
        default:
            return null;
    }
}

function readOpen(): Set<string> | null {
    try {
        const raw = globalThis.localStorage?.getItem(SCENE_LEDGER_OPEN_KEY);
        if (raw == null) return null;
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : null;
    } catch {
        return null;
    }
}

function writeOpen(open: ReadonlySet<string>): void {
    try {
        globalThis.localStorage?.setItem(SCENE_LEDGER_OPEN_KEY, JSON.stringify([...open]));
    } catch {
        /* storage blocked: the sections stay as they are for this visit only */
    }
}

/**
 * The scene ledger (R86): every story scene of the released acts, by act and
 * chapter in story order. A scene this save has seen is a card that replays
 * it; one it has not is listed as locked, without its title.
 *
 * Owner playtest 2026-11-29: "the scenes should replay the entire cutscene
 * the same way the dev scene editor panel does it", and "the dialog/list of
 * scenes needs to be easier to navigate through too/collapsible". So:
 *
 * - **A replay stages the scene** (`SceneLedgerService.replay`): the dialog
 *   closes, the scene plays where it played on a throwaway save, and the
 *   player comes back where they stood, with this list reopened on the row
 *   they chose. In a party or on a dungeon floor the lines are read in the
 *   story box over this dialog instead, and the status line says why.
 * - **Acts and chapters fold.** Each is a lib button with `aria-expanded`
 *   and its count ("3 of 12 seen"); what is open is kept in localStorage
 *   (`SCENE_LEDGER_OPEN_KEY`). With nothing kept, the current act (the last
 *   with a scene seen) and its latest chapter are open.
 * - **Jump to an act**: one button per act above the list opens it and moves
 *   focus to its heading.
 * - **Lines** (#6273): beside each seen card, a second button opens the
 *   scene's lines over the ledger (`SceneLinesDialogComponent`), where a
 *   player can suggest a better wording for any of them. A locked row has
 *   none.
 *
 * Every control is a lib button, so Tab and the dialog's roving walk reach
 * them from a keyboard or a pad with the gold ring, and Enter or Space (or
 * A) presses. A locked row is not a control. The body scrolls.
 *
 * **Your stories** (doc 90 §3, owner answer Q9) is the second tab: the
 * player's own scene packs on this device, through `PLAYER_STORY_SHELF`
 * (filled by `features/player-stories`, which this feature cannot import).
 * New story and Edit open the scene editor over the ledger, and the list is
 * read again when it closes. Play closes the dialogs, as a staged replay
 * does (the painted stage draws on the canvas under them), and reopens the
 * ledger on this tab after, saying what went wrong if anything did.
 * Under the list, "Start from a template" (doc 90 §5) lists the templates
 * the shelf offers this save (one from the story only once its scene is
 * seen), with "Lines from the story" folded, as it holds a row per scene;
 * Use opens the editor on a copy, as New story does. Import a story (doc 90
 * §7) opens the importer beside New story, and names the story it kept.
 */
@Component({
    selector: 'app-scene-ledger-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdTabStripComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="t('story.ledger.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('story.ledger.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="tab()"
                [ariaLabel]="t('story.ledger.tabs')"
                (selectedChange)="switchTab($event)" />
            <p class="ledger-status" role="status" data-testid="scene-ledger-status">{{ status() }}</p>
            @if (tab() === 'stories') {
                <div class="stories" role="tabpanel" [id]="strip.panelId('stories')" [attr.aria-labelledby]="strip.tabId('stories')"
                    data-testid="player-stories">
                    @if (!shelf.available()) {
                        <p class="ledger-hint" data-testid="player-stories-unavailable">{{ t('story.ledger.stories.unavailable') }}</p>
                    } @else {
                        <p class="ledger-hint">{{ t('story.ledger.stories.hint') }}</p>
                        <span class="story-starts">
                            <button type="button" libGameBtn class="new-story" data-testid="player-story-new" [disabled]="storyBusy()"
                                (click)="newStory()">{{ t('story.ledger.stories.new') }}</button>
                            <button type="button" libGameBtn variant="secondary" class="new-story" data-testid="player-story-import"
                                [disabled]="storyBusy()" (click)="importStory()">{{ t('story.ledger.stories.import') }}</button>
                        </span>
                        @if (stories(); as listing) {
                            @if (listing.entries.length === 0) {
                                <p class="ledger-hint" data-testid="player-stories-empty">{{ t('story.ledger.stories.empty') }}</p>
                            }
                            <ul class="story-rows" role="list">
                                @for (entry of listing.entries; track entry.id) {
                                    <li class="story-row" [attr.data-story]="entry.id">
                                        <span class="story-name" [attr.lang]="titleLang(entry)">{{ titleOf(entry) }}</span>
                                        <span class="count">{{ t('story.ledger.stories.scenes', { n: '' + entry.scenes }) }}</span>
                                        <span class="story-actions">
                                            <button type="button" libGameBtn variant="secondary" data-story-play [disabled]="storyBusy()"
                                                [attr.aria-label]="t('story.ledger.stories.play-named', { title: titleOf(entry) })"
                                                (click)="playStory(entry)">{{ t('story.ledger.stories.play') }}</button>
                                            @if (partyHere()) {
                                                <button type="button" libGameBtn variant="secondary" data-story-show
                                                    [disabled]="storyBusy() || entry.solo"
                                                    [attr.aria-label]="t('story.ledger.stories.show-named', { title: titleOf(entry) })"
                                                    (click)="showStory(entry)">{{ t('story.ledger.stories.show') }}</button>
                                            }
                                            <button type="button" libGameBtn variant="secondary" data-story-edit [disabled]="storyBusy()"
                                                [attr.aria-label]="t('story.ledger.stories.edit-named', { title: titleOf(entry) })"
                                                (click)="editStory(entry)">{{ t('story.ledger.stories.edit') }}</button>
                                        </span>
                                        @if (partyHere() && entry.solo) {
                                            <span class="story-solo" data-story-solo>{{ t('story.ledger.stories.show-solo') }}</span>
                                        }
                                    </li>
                                }
                            </ul>
                            @if (listing.unreadable > 0) {
                                <p class="ledger-hint">{{ t('story.ledger.stories.unreadable', { n: '' + listing.unreadable }) }}</p>
                            }
                        }
                        @if (sceneTemplates().length > 0 || lineTemplates().length > 0) {
                            <section class="templates" data-testid="player-story-templates" aria-labelledby="player-story-templates-head">
                                <h3 class="templates-head" id="player-story-templates-head">{{ t('story.ledger.stories.templates.heading') }}</h3>
                                <p class="ledger-hint">{{ t('story.ledger.stories.templates.hint') }}</p>
                                <ul class="story-rows" role="list">
                                    @for (entry of sceneTemplates(); track entry.id) {
                                        <li class="story-row template-row" [attr.data-template]="entry.id">
                                            <span class="story-name">
                                                <span class="template-title">{{ titleOf(entry) }}</span>
                                                <span class="template-about">{{ t(entry.about) }}</span>
                                            </span>
                                            <span class="story-actions">
                                                <button type="button" libGameBtn variant="secondary" data-template-use [disabled]="storyBusy()"
                                                    [attr.aria-label]="t('story.ledger.stories.templates.use-named', { title: titleOf(entry) })"
                                                    (click)="useTemplate(entry)">{{ t('story.ledger.stories.templates.use') }}</button>
                                            </span>
                                        </li>
                                    }
                                </ul>
                                @if (lineTemplates().length > 0) {
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        class="toggle lines-toggle"
                                        data-testid="player-story-lines-toggle"
                                        [attr.aria-expanded]="linesOpen()"
                                        aria-controls="player-story-lines"
                                        (click)="linesOpen.set(!linesOpen())">
                                        <span class="chevron" aria-hidden="true">{{ linesOpen() ? '▾' : '▸' }}</span>
                                        <span class="toggle-name">{{ t('story.ledger.stories.templates.lines', { n: '' + lineTemplates().length }) }}</span>
                                    </button>
                                    <div class="templates" id="player-story-lines" [hidden]="!linesOpen()">
                                        @if (linesOpen()) {
                                            <p class="ledger-hint">{{ t(lineTemplates()[0]!.about) }}</p>
                                            <ul class="story-rows" role="list">
                                            @for (entry of lineTemplates(); track entry.id) {
                                                <li class="story-row template-row" [attr.data-template]="entry.id">
                                                    <span class="story-name">{{ titleOf(entry) }}</span>
                                                    <span class="story-actions">
                                                        <button type="button" libGameBtn variant="secondary" data-template-use [disabled]="storyBusy()"
                                                            [attr.aria-label]="t('story.ledger.stories.templates.use-named', { title: titleOf(entry) })"
                                                            (click)="useTemplate(entry)">{{ t('story.ledger.stories.templates.use') }}</button>
                                                    </span>
                                                </li>
                                            }
                                            </ul>
                                        }
                                    </div>
                                }
                            </section>
                        }
                    }
                </div>
            } @else {
            <div class="ledger" data-testid="scene-ledger" role="tabpanel" [id]="strip.panelId('scenes')" [attr.aria-labelledby]="strip.tabId('scenes')">
                @if (loaded()) {
                    @if (seenCount() === 0) {
                        <p class="ledger-hint" data-testid="scene-ledger-empty">{{ t('story.ledger.empty') }}</p>
                    } @else {
                        <p class="ledger-hint">{{ t('story.ledger.hint') }}</p>
                    }
                    @if (acts().length > 1) {
                        <nav class="ledger-jump" [attr.aria-label]="t('story.ledger.jump')">
                            @for (act of acts(); track act.id) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    class="jump"
                                    [attr.data-jump]="act.id"
                                    [attr.aria-label]="t('story.ledger.jump-to', { act: actName(act) })"
                                    (click)="jumpTo(act)">
                                    {{ actName(act) }}
                                </button>
                            }
                        </nav>
                    }
                    @for (act of acts(); track act.id) {
                        <section class="ledger-act" [attr.data-section]="act.id">
                            <h3 class="act-head">
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    class="toggle act-toggle"
                                    [class.open]="isOpen(act.id)"
                                    [attr.data-toggle]="act.id"
                                    [attr.aria-expanded]="isOpen(act.id)"
                                    [attr.aria-controls]="bodyId(act.id)"
                                    (click)="toggle(act.id)">
                                    <span class="chevron" aria-hidden="true">{{ isOpen(act.id) ? '▾' : '▸' }}</span>
                                    <span class="toggle-name">{{ actName(act) }}</span>
                                    <span class="count">{{ count(act.seen, act.total) }}</span>
                                </button>
                            </h3>
                            <div class="act-body" [id]="bodyId(act.id)" [hidden]="!isOpen(act.id)">
                                @if (isOpen(act.id)) {
                                    @for (chapter of act.chapters; track chapter.id) {
                                        <h4 class="chapter-head">
                                            <button
                                                type="button"
                                                libGameBtn
                                                variant="secondary"
                                                class="toggle chapter-toggle"
                                                [class.open]="isOpen(chapter.id)"
                                                [attr.data-toggle]="chapter.id"
                                                [attr.aria-expanded]="isOpen(chapter.id)"
                                                [attr.aria-controls]="bodyId(chapter.id)"
                                                (click)="toggle(chapter.id)">
                                                <span class="chevron" aria-hidden="true">{{ isOpen(chapter.id) ? '▾' : '▸' }}</span>
                                                <span class="toggle-name">{{ chapter.nameKey ? t(chapter.nameKey) : t('story.ledger.chapter-locked') }}</span>
                                                <span class="count">{{ count(chapter.seen, chapter.total) }}</span>
                                            </button>
                                        </h4>
                                        <ul class="ledger-rows" role="list" [id]="bodyId(chapter.id)" [hidden]="!isOpen(chapter.id)">
                                            @if (isOpen(chapter.id)) {
                                                @for (entry of chapter.entries; track entry.beatId) {
                                                    <li class="ledger-item">
                                                        @if (entry.titleKey; as titleKey) {
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="card"
                                                                class="ledger-row"
                                                                [attr.data-beat]="entry.beatId"
                                                                [attr.aria-busy]="playing() === entry.beatId"
                                                                (click)="replay(entry)">
                                                                <span class="ledger-glyph" aria-hidden="true">▶</span>
                                                                <span class="ledger-name">{{ t(titleKey) }}</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="secondary"
                                                                class="ledger-lines"
                                                                [attr.data-lines]="entry.beatId"
                                                                [attr.aria-label]="t('story.ledger.lines.open-named', { title: t(titleKey) })"
                                                                (click)="openLines(entry.beatId, titleKey)">
                                                                {{ t('story.ledger.lines.open') }}
                                                            </button>
                                                        } @else {
                                                            <span class="ledger-locked" data-locked>
                                                                <span class="ledger-glyph" aria-hidden="true">🔒</span>
                                                                <span class="ledger-name">{{ t('story.ledger.locked') }}</span>
                                                            </span>
                                                        }
                                                    </li>
                                                }
                                            }
                                        </ul>
                                    }
                                }
                            </div>
                        </section>
                    }
                }
            </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                /* A phone held upright gets the pane's width, not a fixed 420px past its edge. */
                width: min(440px, calc(100dvw * var(--ui-dialog-zoom-inv, 0.3333) - 24px));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .ledger {
                min-height: calc(30dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .ledger-hint,
            .ledger-status {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }

            .ledger-hint {
                opacity: 0.8;
            }

            .ledger-status {
                color: var(--pmd-info);
            }

            .ledger-status:empty {
                display: none;
            }

            .ledger-jump {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin: 0 0 8px;
            }

            .jump {
                /* 24 CSS px here, 44 under a finger (styles.scss): 44px would be 132 at zoom 3. */
                min-height: var(--ui-target-min, 24px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .act-head,
            .chapter-head {
                margin: 6px 0 4px;
                font-size: inherit;
                line-height: 1.4;
            }

            .chapter-head {
                margin-left: 12px;
            }

            .toggle {
                display: flex;
                align-items: baseline;
                gap: 8px;
                width: 100%;
                /* 24 CSS px here, 44 under a finger (styles.scss): 44px would be 132 at zoom 3. */
                min-height: var(--ui-target-min, 24px);
                text-align: left;
                font-size: calc(13px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal keyword. */
                line-height: 1.4;
            }

            .act-toggle {
                color: var(--pmd-gold-bright);
            }

            .chapter-toggle {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .toggle-name {
                flex: 1 1 auto;
            }

            .count {
                flex: 0 0 auto;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .act-body[hidden],
            .ledger-rows[hidden] {
                display: none;
            }

            .ledger-rows {
                list-style: none;
                margin: 0 0 0 24px;
                padding: 0;
            }

            .ledger-item {
                display: flex;
                align-items: flex-start;
                gap: 6px;
                margin-bottom: 4px;
            }

            .ledger-row,
            .ledger-locked {
                display: flex;
                /* A card lays out in a column; a row reads its glyph beside its title. */
                flex-direction: row;
                align-items: baseline;
                gap: 8px;
                flex: 1 1 auto;
                min-width: 0;
                /* 24 CSS px here, 44 under a finger (styles.scss): 44px would be 132 at zoom 3. */
                min-height: var(--ui-target-min, 24px);
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .ledger-lines {
                flex: 0 0 auto;
                min-height: var(--ui-target-min, 24px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .ledger-locked {
                align-items: center;
                box-sizing: border-box;
                padding: 0 12px;
                opacity: 0.6;
            }

            .stories {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .story-starts {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                align-self: flex-start;
            }

            .new-story {
                min-height: var(--ui-target-min, 24px);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .story-rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .story-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .story-name {
                flex: 1 1 10em;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .story-actions {
                display: flex;
                gap: 6px;
            }

            /* Why Show the party is off for this story (doc 90 §9): in words, beside it. */
            .story-solo {
                flex-basis: 100%;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }

            .templates {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin-top: 8px;
            }

            .templates-head {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .template-title,
            .template-about {
                display: block;
            }

            .template-about {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }

            .lines-toggle {
                align-self: flex-start;
                min-height: var(--ui-target-min, 24px);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .story-actions button {
                min-height: var(--ui-target-min, 24px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .ledger-glyph {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SceneLedgerDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(SceneLedgerService);
    private readonly dialogs = inject(DialogService);
    private readonly crashReports = inject(CrashReportService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly data = inject<SceneLedgerDialogData | null>(DIALOG_DATA, { optional: true });
    protected readonly shelf = inject(PLAYER_STORY_SHELF);
    private readonly party = inject(PartySessionService);
    /** Others are in the party: a story can be shown to them (doc 90 §9). */
    protected readonly partyHere = computed(() => this.party.peers().length > 0);

    protected readonly acts = signal<SceneLedgerAct[]>([]);
    protected readonly loaded = signal(false);
    /** The scene being replayed: a second press while it plays does nothing. */
    protected readonly playing = signal<string | null>(null);
    protected readonly status = signal('');
    private readonly open = signal<ReadonlySet<string>>(new Set());

    protected readonly seenCount = computed(() => this.acts().reduce((sum, act) => sum + act.seen, 0));

    protected readonly tab = signal<SceneLedgerTab>(this.data?.tab ?? 'scenes');
    /** The player's stories; null until the shelf has answered. */
    protected readonly stories = signal<PlayerStoryShelfListing | null>(null);
    /** A story is playing or its editor is open: a second press does nothing. */
    protected readonly storyBusy = signal(false);
    /** The templates this save is offered (doc 90 §5); empty until the shelf has answered. */
    protected readonly templates = signal<readonly PlayerStoryTemplateEntry[]>([]);
    protected readonly sceneTemplates = computed(() => this.templates().filter(entry => !entry.lines));
    protected readonly lineTemplates = computed(() => this.templates().filter(entry => entry.lines));
    /** "Lines from the story" is folded until asked for: it holds a row per scene seen. */
    protected readonly linesOpen = signal(false);

    protected readonly tabs = computed<PmdTab<SceneLedgerTab>[]>(() => [
        { key: 'scenes', label: this.t('story.ledger.tab.scenes') },
        { key: 'stories', label: this.t('story.ledger.tab.stories'), ...(this.stories() ? { badge: this.stories()!.entries.length } : {}) },
    ]);

    constructor() {
        const result = this.data?.result;
        const key = result ? replayResultKey(result) : null;
        if (key) this.status.set(this.t(key));
        const story = this.data?.storyResult;
        const storyKey = story ? storyResultKey(story) : null;
        if (storyKey) this.status.set(this.t(storyKey));
        this.loadStories();
        void this.ledger
            .acts()
            .then(acts => {
                this.acts.set(acts);
                const stored = readOpen();
                const open = new Set(stored ?? defaultOpenSections(acts));
                const focus = this.data?.focusBeat;
                if (focus) for (const id of sectionsOf(acts, focus)) open.add(id);
                this.open.set(open);
            })
            .catch(this.crashReports.reportRejection('scene-ledger/acts'))
            .finally(() => {
                this.loaded.set(true);
                const focus = this.data?.focusBeat;
                if (focus) this.focusLater('data-beat', focus);
            });
    }

    protected switchTab(tab: SceneLedgerTab): void {
        this.tab.set(tab);
        this.status.set('');
    }

    private loadStories(): void {
        if (!this.shelf.available()) return;
        void this.shelf
            .list()
            .then(listing => this.stories.set(listing))
            .catch(this.crashReports.reportRejection('scene-ledger/stories'));
        void this.shelf
            .templates()
            .then(templates => this.templates.set(templates))
            .catch(this.crashReports.reportRejection('scene-ledger/story-templates'));
    }

    protected titleOf(entry: PlayerStoryShelfEntry | PlayerStoryTemplateEntry): string {
        return textOf(entry.title, key => this.t(key));
    }

    /** The player's own title carries its language (WCAG 3.1.2); one of our keys is in the page's. */
    protected titleLang(entry: PlayerStoryShelfEntry): string | null {
        return 'text' in entry.title ? (entry.title.lang ?? null) : null;
    }

    protected newStory(): void {
        this.openEditor(null);
    }

    protected editStory(entry: PlayerStoryShelfEntry): void {
        this.openEditor(entry.id);
    }

    /** The scene editor over the ledger on a new story copied from a template; the list is read again once it closes. */
    protected useTemplate(entry: PlayerStoryTemplateEntry): void {
        if (this.storyBusy()) return;
        this.storyBusy.set(true);
        this.status.set('');
        void this.shelf
            .fromTemplate(entry.id)
            .then(outcome => {
                if (outcome === 'missing') this.status.set(this.t('story.ledger.stories.templates.missing'));
                this.loadStories();
            })
            .catch(this.crashReports.reportRejection('scene-ledger/story-template'))
            .finally(() => this.storyBusy.set(false));
    }

    /** The importer over the ledger (doc 90 §7); the list is read again once it closes, and a story kept is named. */
    protected importStory(): void {
        if (this.storyBusy()) return;
        this.storyBusy.set(true);
        this.status.set('');
        void this.shelf
            .importStory()
            .then(outcome => {
                if (outcome) this.status.set(this.t('story.ledger.stories.imported', { title: textOf(outcome.imported, key => this.t(key)) }));
                this.loadStories();
            })
            .catch(this.crashReports.reportRejection('scene-ledger/import-story'))
            .finally(() => this.storyBusy.set(false));
    }

    /** The scene editor over the ledger; the list is read again once it closes. */
    private openEditor(id: string | null): void {
        if (this.storyBusy()) return;
        this.storyBusy.set(true);
        this.status.set('');
        void this.shelf
            .edit(id)
            .then(() => this.loadStories())
            .catch(this.crashReports.reportRejection('scene-ledger/edit-story'))
            .finally(() => this.storyBusy.set(false));
    }

    /**
     * Play one of the player's stories from its start. The painted stage
     * draws on the canvas under every dialog, so the dialogs close first and
     * the ledger opens again on this tab after.
     */
    protected playStory(entry: PlayerStoryShelfEntry): void {
        this.sitStory(entry, 'play');
    }

    /**
     * Show one of the player's stories to the party (doc 90 §9): each member
     * is asked whether to watch, and it plays here for the player and every
     * one who said Watch. As Play, the dialogs close first and the ledger
     * opens again on this tab after, saying how it went.
     */
    protected showStory(entry: PlayerStoryShelfEntry): void {
        if (entry.solo) return;
        this.sitStory(entry, 'show');
    }

    private sitStory(entry: PlayerStoryShelfEntry, how: 'play' | 'show'): void {
        if (this.storyBusy()) return;
        this.storyBusy.set(true);
        const shelf = this.shelf;
        const dialogs = this.dialogs;
        dialogs.closeAll();
        void (how === 'play' ? shelf.play(entry.id) : shelf.show(entry.id))
            .then(storyResult => {
                dialogs.open<SceneLedgerDialogComponent, SceneLedgerDialogData, void>(SceneLedgerDialogComponent, {
                    data: { tab: 'stories', storyResult },
                });
            })
            .catch(this.crashReports.reportRejection('scene-ledger/play-story'))
            .finally(() => this.storyBusy.set(false));
    }

    protected isOpen(id: string): boolean {
        return this.open().has(id);
    }

    protected toggle(id: string): void {
        const next = new Set(this.open());
        if (next.has(id)) next.delete(id);
        else next.add(id);
        this.open.set(next);
        writeOpen(next);
    }

    /** Open an act (and its latest chapter seen, when none of its chapters is open), then focus its heading. */
    protected jumpTo(act: SceneLedgerAct): void {
        const next = new Set(this.open());
        next.add(act.id);
        if (!act.chapters.some(chapter => next.has(chapter.id))) {
            const chapter = [...act.chapters].reverse().find(candidate => candidate.seen > 0) ?? act.chapters[0];
            if (chapter) next.add(chapter.id);
        }
        this.open.set(next);
        writeOpen(next);
        this.focusLater('data-toggle', act.id);
    }

    protected replay(entry: SceneLedgerEntry): void {
        if (this.playing() !== null || !entry.titleKey) return;
        const beatId = entry.beatId;
        this.playing.set(beatId);
        this.status.set('');
        void this.ledger
            .replay(beatId, entry.titleKey)
            .then(result => {
                if (result.mode === 'stage') {
                    // The stage closed every dialog, this one too, and has put
                    // the player back where they stood: the list comes back
                    // open on the row they chose.
                    this.dialogs.open<SceneLedgerDialogComponent, SceneLedgerDialogData, void>(SceneLedgerDialogComponent, {
                        data: { focusBeat: beatId, result },
                    });
                    return;
                }
                const key = replayResultKey(result);
                this.status.set(key ? this.t(key) : '');
            })
            .catch(this.crashReports.reportRejection('scene-ledger/replay'))
            .finally(() => this.playing.set(null));
    }

    /**
     * A seen scene's lines, and Suggest on each (#6273), over the ledger.
     * Focus comes back to this row's Lines button when it closes, however
     * it closed (Escape, B, the X).
     */
    protected openLines(beatId: string, titleKey: string): void {
        this.dialogs
            .open<SceneLinesDialogComponent, SceneLinesDialogData, void>(SceneLinesDialogComponent, { data: { beatId, titleKey } })
            .closed.subscribe(() => this.focusLater('data-lines', beatId));
    }

    protected actName(act: SceneLedgerAct): string {
        return this.t(act.nameKey, { n: String(act.act) });
    }

    protected count(seen: number, total: number): string {
        return this.t('story.ledger.count', { seen: String(seen), total: String(total) });
    }

    protected bodyId(sectionId: string): string {
        return `scene-ledger-${sectionId.replace(/[^a-z0-9-]/gi, '-')}`;
    }

    /** Key → prose; a missing key renders AS the key (authors see gaps). */
    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Focus the control whose `attribute` is `value`, once the list has drawn it. */
    private focusLater(attribute: 'data-beat' | 'data-toggle' | 'data-lines', value: string): void {
        requestAnimationFrame(() => {
            const controls = this.host.nativeElement.querySelectorAll<HTMLElement>(`[${attribute}]`);
            [...controls].find(control => control.getAttribute(attribute) === value)?.focus();
        });
    }
}

/** A pack's text in words: one of our keys translated, or the player's own as written. */
function textOf(text: ScenePack['title'], t: (key: string) => string): string {
    return 'key' in text ? t(text.key) : text.text;
}

/** The act and chapter section ids that hold a beat. */
function sectionsOf(acts: readonly SceneLedgerAct[], beatId: string): string[] {
    for (const act of acts) {
        for (const chapter of act.chapters) {
            if (chapter.entries.some(entry => entry.beatId === beatId)) return [act.id, chapter.id];
        }
    }
    return [];
}
