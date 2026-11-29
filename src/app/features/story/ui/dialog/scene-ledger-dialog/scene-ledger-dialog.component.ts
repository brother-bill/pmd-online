import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SceneLedgerService } from '../../../services/scene-ledger.service';
import type { LedgerReplayResult } from '../../../services/scene-ledger.service';
import { defaultOpenSections } from '../../../lib/scene-ledger';
import type { SceneLedgerAct, SceneLedgerEntry } from '../../../lib/scene-ledger';

/** Which sections the player left open, per browser (a set of section ids). */
export const SCENE_LEDGER_OPEN_KEY = 'pmd.sceneLedger.open.v1';

/** What the ledger is reopened with after a staged replay: the row to focus and how it went. */
export interface SceneLedgerDialogData {
    focusBeat?: string;
    result?: LedgerReplayResult;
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
 *
 * Every control is a lib button, so Tab and the dialog's roving walk reach
 * them from a keyboard or a pad with the gold ring, and Enter or Space (or
 * A) presses. A locked row is not a control. The body scrolls.
 */
@Component({
    selector: 'app-scene-ledger-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="t('story.ledger.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('story.ledger.title') }}</h2>
            <div class="ledger" data-testid="scene-ledger">
                @if (loaded()) {
                    @if (seenCount() === 0) {
                        <p class="ledger-hint" data-testid="scene-ledger-empty">{{ t('story.ledger.empty') }}</p>
                    } @else {
                        <p class="ledger-hint">{{ t('story.ledger.hint') }}</p>
                    }
                    <p class="ledger-status" role="status" data-testid="scene-ledger-status">{{ status() }}</p>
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
                                                    <li>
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

            .ledger-row,
            .ledger-locked {
                display: flex;
                /* A card lays out in a column; a row reads its glyph beside its title. */
                flex-direction: row;
                align-items: baseline;
                gap: 8px;
                width: 100%;
                /* 24 CSS px here, 44 under a finger (styles.scss): 44px would be 132 at zoom 3. */
                min-height: var(--ui-target-min, 24px);
                margin-bottom: 4px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .ledger-locked {
                align-items: center;
                box-sizing: border-box;
                padding: 0 12px;
                opacity: 0.6;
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

    protected readonly acts = signal<SceneLedgerAct[]>([]);
    protected readonly loaded = signal(false);
    /** The scene being replayed: a second press while it plays does nothing. */
    protected readonly playing = signal<string | null>(null);
    protected readonly status = signal('');
    private readonly open = signal<ReadonlySet<string>>(new Set());

    protected readonly seenCount = computed(() => this.acts().reduce((sum, act) => sum + act.seen, 0));

    constructor() {
        const result = this.data?.result;
        const key = result ? replayResultKey(result) : null;
        if (key) this.status.set(this.t(key));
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
    private focusLater(attribute: 'data-beat' | 'data-toggle', value: string): void {
        requestAnimationFrame(() => {
            const controls = this.host.nativeElement.querySelectorAll<HTMLElement>(`[${attribute}]`);
            [...controls].find(control => control.getAttribute(attribute) === value)?.focus();
        });
    }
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
