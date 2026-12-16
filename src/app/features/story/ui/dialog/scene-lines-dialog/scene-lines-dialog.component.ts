import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    STORY_SUGGESTION_LIMITS,
    STORY_SUGGESTION_LOCALES,
    type OwnStorySuggestion,
    type StorySuggestionLocale,
} from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { GAME_LANGUAGE_NAMES } from '../../../../../shared/config/language.config';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import type { SuggestLine } from '../../../lib/scene-suggest-lines';
import { SceneLedgerService, type SceneLineReader } from '../../../services/scene-ledger.service';
import {
    StorySuggestionService,
    type StorySuggestionOutcome,
    type StorySuggestionTexts,
    type StorySuggestionWithdrawOutcome,
} from '../../../services/story-suggestion.service';
import { plainStoryText } from '../story-text-dialog/story-markup';

/** Which scene the Lines dialog lists: a seen row of the ledger. */
export interface SceneLinesDialogData {
    beatId: string;
    /** The scene's title key, as the ledger row shows it. */
    titleKey: string;
}

/** One row of the list: the line as this save reads it, and who says it. */
interface LineRow {
    line: SuggestLine;
    /** "Hero", "Nib, thinking", "Narration", "Your answer". */
    who: string;
    /** The words in the game language, holes filled, marks dropped. */
    words: string;
}

/**
 * One of the player's own suggestions still waiting on a line (PS-13's
 * author read): `waiting` as it was sent, or outdated because the line
 * `changed` since or was `removed` from the game. A `pending` row whose
 * outdatedness api-time could not tell (`outdated: null`) shows as waiting.
 */
export interface LineMark {
    id: string;
    locale: StorySuggestionLocale;
    state: 'waiting' | 'changed' | 'removed';
    /** The line as it read when the suggestion was sent; null for a then-missing translation. */
    then: string | null;
    /**
     * The line as this build's language file holds it now (`changed` only):
     * null where the locale has no string, undefined when it could not be loaded.
     */
    now?: string | null;
    /** The player's wording. */
    text: string;
}

/** The heading of each kind of mark, worded so the state never rests on color. */
export const MARK_HEAD_KEYS: Readonly<Record<LineMark['state'], string>> = {
    waiting: 'story.ledger.mine.waiting',
    changed: 'story.ledger.mine.outdated',
    removed: 'story.ledger.mine.removed',
};

/** The status line's key for every way a withdraw can end (`StorySuggestionService.withdraw`). */
export const WITHDRAW_OUTCOME_KEYS: Readonly<Record<StorySuggestionWithdrawOutcome, string>> = {
    withdrawn: 'story.ledger.mine.status.withdrawn',
    'not-found': 'story.ledger.mine.status.not-found',
    reviewed: 'story.ledger.mine.status.reviewed',
    'signed-out': 'story.ledger.mine.status.signed-out',
    throttled: 'story.ledger.mine.status.throttled',
    failed: 'story.ledger.mine.status.failed',
    'unavailable-build': 'story.ledger.mine.status.unavailable-build',
};

/** The status line's key for every way a send can end (`StorySuggestionService.submit`). */
export const SUGGEST_OUTCOME_KEYS: Readonly<Record<StorySuggestionOutcome, string>> = {
    sent: 'story.ledger.suggest.status.sent',
    empty: 'story.ledger.suggest.status.empty',
    unchanged: 'story.ledger.suggest.status.unchanged',
    markup: 'story.ledger.suggest.status.markup',
    invalid: 'story.ledger.suggest.status.invalid',
    'signed-out': 'story.ledger.suggest.status.signed-out',
    'cap-reached': 'story.ledger.suggest.status.cap-reached',
    'line-gone': 'story.ledger.suggest.status.line-gone',
    'line-changed': 'story.ledger.suggest.status.line-changed',
    throttled: 'story.ledger.suggest.status.throttled',
    unavailable: 'story.ledger.suggest.status.unavailable',
    failed: 'story.ledger.suggest.status.failed',
    'unavailable-build': 'story.ledger.suggest.status.unavailable-build',
};

/** The numbers the limit lines quote, from the contract so they cannot drift. */
const OUTCOME_PARAMS: Partial<Record<StorySuggestionOutcome, Record<string, string>>> = {
    invalid: { text: String(STORY_SUGGESTION_LIMITS.textMax), note: String(STORY_SUGGESTION_LIMITS.noteMax) },
    'cap-reached': { n: String(STORY_SUGGESTION_LIMITS.openPerUser) },
};

/**
 * The Lines of one seen scene in the scene ledger (#6273, part 2), and the
 * one place a line is suggested, through `StorySuggestionService`. The wiki's
 * Story script pages point players here (their `#how` section, part 3).
 *
 * - **The list**: the scene's title, then every line in script order
 *   (`StorySuggestionService.linesFor`: both sides of every branch, every
 *   choice's options), each with who says it and its words in the game
 *   language as this save reads them (`SceneLedgerService.lineReader`), and
 *   a Suggest button. A build with no server shows the lines and no Suggest.
 * - **The form**, in place of the list: a language (the game's at first),
 *   the line as that language's file holds it (holes and marks kept, since
 *   that is what api-time compares against), a box for the new wording
 *   (the line's text at first; a language change refills it only while the
 *   player has not edited it), an optional note, a hint on the holes and
 *   marks, a status line, Send and Back. Back returns to the list with focus
 *   on the Suggest that opened the form.
 *
 * - **The player's own suggestions** (#6273 part 4, doc 90 §13.5's author
 *   view, from `StorySuggestionService.mine`, the wiki's too: one store).
 *   Under each line, each suggestion of theirs still waiting on it, one per
 *   language: "waiting", or "outdated" with the line as it read then and as
 *   it reads now side by side and Suggest again (the form, in that
 *   language, prefilled with their wording), each with Withdraw. Only the
 *   player's own: the route answers nothing else, and a guest asks nothing.
 *   Read once when the dialog opens, and again after a send or a withdraw.
 *
 * Every outcome is a `story.ledger.suggest.status.*` line. A sent suggestion
 * keeps Send disabled until its wording (or language) changes, as on the
 * wiki; signed out, nothing is sent and the wording stays.
 *
 * Input: every control is a lib button or a native field, so Tab walks the
 * list, then the form's fields, then Send and Back; Enter and Space press;
 * the pad's roving walk reaches the same controls; Escape (or B, or the X)
 * closes, and the ledger puts focus back on its Lines button.
 */
@Component({
    selector: 'app-scene-lines-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="heading()" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ heading() }}</h2>
            <div class="lines-body" data-testid="scene-lines" [attr.data-view]="editing() ? 'form' : 'list'">
                @if (editing(); as row) {
                    <h3 class="form-head">{{ t('story.ledger.suggest.heading') }}</h3>
                    <p class="form-line"><span class="who">{{ row.who }}</span> {{ row.words }}</p>
                    <label class="field-label" for="scene-suggest-locale">{{ t('story.ledger.suggest.language') }}</label>
                    <select id="scene-suggest-locale" data-field="locale" [disabled]="sending()" (change)="pickLocale($event)">
                        @for (code of locales; track code) {
                            <option [value]="code" [attr.lang]="code" [selected]="code === locale()">{{ languageName(code) }}</option>
                        }
                    </select>
                    <span class="field-label" id="scene-suggest-current-label">{{ t('story.ledger.suggest.current') }}</span>
                    <p
                        class="current"
                        data-field="current"
                        aria-labelledby="scene-suggest-current-label"
                        [attr.lang]="current() === null ? null : locale()"
                        [class.missing]="current() === null">{{ current() ?? t('story.ledger.suggest.missing') }}</p>
                    <label class="field-label" for="scene-suggest-text">{{ t('story.ledger.suggest.text') }}</label>
                    <textarea
                        id="scene-suggest-text"
                        data-field="text"
                        rows="4"
                        aria-describedby="scene-suggest-hint"
                        [attr.lang]="locale()"
                        [attr.maxlength]="limits.textMax"
                        [readOnly]="sending()"
                        [value]="text()"
                        (input)="onText($event)"></textarea>
                    <p class="hint" id="scene-suggest-hint">{{ t('story.ledger.suggest.hint') }}</p>
                    <label class="field-label" for="scene-suggest-note">{{ t('story.ledger.suggest.note') }}</label>
                    <textarea
                        id="scene-suggest-note"
                        data-field="note"
                        rows="2"
                        [attr.maxlength]="limits.noteMax"
                        [readOnly]="sending()"
                        [value]="note()"
                        (input)="onNote($event)"></textarea>
                } @else {
                    @if (!online) {
                        <p class="hint" data-testid="scene-lines-offline">{{ t('story.ledger.lines.offline') }}</p>
                    } @else if (rows()?.length) {
                        <p class="hint">{{ t('story.ledger.lines.hint') }}</p>
                    }
                    @if (mineFailed()) {
                        <p class="hint" data-testid="scene-lines-mine-failed">{{ t('story.ledger.mine.failed') }}</p>
                    }
                    @if (rows(); as list) {
                        @if (list.length === 0) {
                            <p class="hint" data-testid="scene-lines-empty">{{ t('story.ledger.lines.empty') }}</p>
                        }
                        <ol class="line-rows" role="list">
                            @for (row of list; track row.line.key; let n = $index) {
                                <li class="line-row" [attr.data-line]="row.line.key">
                                    <div class="line-main">
                                        <span class="line-text">
                                            <span class="who">{{ row.who }}</span>
                                            <span class="words">{{ row.words }}</span>
                                        </span>
                                        @if (online) {
                                            <button
                                                type="button"
                                                libGameBtn
                                                variant="secondary"
                                                class="suggest"
                                                [attr.data-suggest]="row.line.key"
                                                [attr.aria-label]="t('story.ledger.suggest.open-named', { n: '' + (n + 1), who: row.who })"
                                                [attr.aria-busy]="opening() === row.line.key"
                                                (click)="suggest(row)">{{ t('story.ledger.suggest.open') }}</button>
                                        }
                                    </div>
                                    @for (mark of marks().get(row.line.key) ?? []; track mark.id) {
                                        <div class="mark" [attr.data-mark]="mark.state" [attr.data-mark-id]="mark.id">
                                            <p class="mark-head">{{ t(markHeads[mark.state], { language: languageName(mark.locale) }) }}</p>
                                            @if (mark.state === 'changed') {
                                                <div class="then-now">
                                                    <div class="then" data-field="then">
                                                        <span class="field-label">{{ t('story.ledger.mine.then') }}</span>
                                                        <p class="quoted" [attr.lang]="mark.then === null ? null : mark.locale">{{
                                                            mark.then ?? t('story.ledger.suggest.missing')
                                                        }}</p>
                                                    </div>
                                                    <div class="now" data-field="now">
                                                        <span class="field-label">{{ t('story.ledger.mine.now') }}</span>
                                                        @if (mark.now === undefined) {
                                                            <p class="quoted">{{ t('story.ledger.mine.now-failed') }}</p>
                                                        } @else {
                                                            <p class="quoted" [attr.lang]="mark.now === null ? null : mark.locale">{{
                                                                mark.now ?? t('story.ledger.suggest.missing')
                                                            }}</p>
                                                        }
                                                    </div>
                                                </div>
                                            }
                                            <p class="yours" data-field="yours">
                                                <span class="field-label">{{ t('story.ledger.mine.yours') }}</span>
                                                <span class="quoted" [attr.lang]="mark.locale">{{ mark.text }}</span>
                                            </p>
                                            <div class="mark-actions">
                                                @if (mark.state === 'changed') {
                                                    <button
                                                        type="button"
                                                        libGameBtn
                                                        variant="secondary"
                                                        [attr.data-again]="mark.id"
                                                        [attr.aria-label]="t('story.ledger.mine.again-named', { n: '' + (n + 1), language: languageName(mark.locale) })"
                                                        [attr.aria-busy]="opening() === row.line.key"
                                                        (click)="suggestAgain(row, mark)">{{ t('story.ledger.mine.again') }}</button>
                                                }
                                                <button
                                                    type="button"
                                                    libGameBtn
                                                    variant="secondary"
                                                    [attr.data-withdraw]="mark.id"
                                                    [attr.aria-label]="t('story.ledger.mine.withdraw-named', { n: '' + (n + 1), language: languageName(mark.locale) })"
                                                    [attr.aria-busy]="withdrawing() === mark.id"
                                                    (click)="withdraw(row, mark)">{{ t('story.ledger.mine.withdraw') }}</button>
                                            </div>
                                        </div>
                                    }
                                </li>
                            }
                        </ol>
                    }
                }
                <p class="status" role="status" data-testid="scene-lines-status">{{ status() }}</p>
            </div>
            @if (editing()) {
                <div class="actions" pmdDialogFooter>
                    <button type="button" libGameBtn data-action="send" [disabled]="!canSend()" (click)="send()">
                        {{ t('story.ledger.suggest.send') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" data-action="back" (click)="back()">
                        {{ t('story.ledger.suggest.back') }}
                    </button>
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                /* A phone held upright gets the pane's width, as the ledger does. */
                width: min(440px, calc(100dvw * var(--ui-dialog-zoom-inv, 0.3333) - 24px));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .lines-body {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* Screen space: an explicit line box, never the normal keyword. */
                line-height: 1.4;
            }

            .hint,
            .status {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }

            .hint {
                opacity: 0.8;
            }

            .status {
                color: var(--pmd-info);
            }

            .status:empty {
                display: none;
            }

            .line-rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .line-row {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .line-main {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .mark {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-left: 8px;
                padding: 4px 8px;
                border-left: 2px solid var(--pmd-info);
            }

            .mark-head,
            .yours {
                margin: 0;
                overflow-wrap: anywhere;
            }

            .mark-head {
                color: var(--pmd-gold);
            }

            .then-now {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(10em, 1fr));
                gap: 8px;
            }

            .then-now .field-label,
            .yours .field-label {
                display: block;
                margin: 0;
            }

            .quoted {
                margin: 0;
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }

            .mark-actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .line-text {
                flex: 1 1 auto;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .who {
                display: block;
                color: var(--pmd-gold-bright);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .suggest,
            .mark-actions button,
            .actions button {
                flex: 0 0 auto;
                /* 24 CSS px here, 44 under a finger (styles.scss): 44px would be 132 at zoom 3. */
                min-height: var(--ui-target-min, 24px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .form-head {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .form-line {
                margin: 0;
                overflow-wrap: anywhere;
            }

            .field-label {
                margin: 4px 0 0;
                color: var(--pmd-gold-bright);
            }

            .current {
                margin: 0;
                padding: 4px 8px;
                border-left: 2px solid var(--pmd-info);
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }

            .current.missing {
                opacity: 0.75;
            }

            select,
            textarea {
                box-sizing: border-box;
                width: 100%;
                min-height: var(--ui-target-min, 24px);
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                line-height: 1.4;
            }

            textarea {
                resize: vertical;
                max-height: calc(30dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 8px;
            }
        `,
    ],
})
export class SceneLinesDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly ledger = inject(SceneLedgerService);
    private readonly suggestions = inject(StorySuggestionService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly data = inject<SceneLinesDialogData>(DIALOG_DATA);
    /** False in a build with no server: the lines are listed, with nothing to send. */
    protected readonly online = inject(ONLINE_FEATURES);

    protected readonly locales = STORY_SUGGESTION_LOCALES;
    protected readonly limits = STORY_SUGGESTION_LIMITS;

    /** The list; null until the script and the reader have answered. */
    protected readonly rows = signal<LineRow[] | null>(null);
    /** The line whose texts are loading: a second Suggest press waits. */
    protected readonly opening = signal<string | null>(null);
    /** The line the form is for; null on the list. */
    protected readonly editing = signal<LineRow | null>(null);
    private readonly texts = signal<StorySuggestionTexts | null>(null);
    protected readonly locale = signal<StorySuggestionLocale>(this.gameLocale());
    protected readonly text = signal('');
    protected readonly note = signal('');
    protected readonly sending = signal(false);
    /** The language and wording last sent: Send waits for a change. */
    private readonly sent = signal<string | null>(null);
    protected readonly status = signal('');
    /** The player's own waiting suggestions by line key, read when the dialog opened and after each send or withdraw. */
    protected readonly marks = signal<ReadonlyMap<string, readonly LineMark[]>>(new Map());
    /** The last read of the player's suggestions found no answer: the lines say so rather than look unmarked. */
    protected readonly mineFailed = signal(false);
    /** The suggestion being withdrawn: a second press waits. */
    protected readonly withdrawing = signal<string | null>(null);
    protected readonly markHeads = MARK_HEAD_KEYS;
    /** Drops a read of the player's suggestions that a later one overtook. */
    private mineRead = 0;

    protected readonly heading = computed(() => this.t('story.ledger.lines.title', { title: this.t(this.data.titleKey) }));
    /** The line as the chosen language's file holds it; null where it has no translation yet. */
    protected readonly current = computed(() => this.texts()?.[this.locale()] ?? null);
    protected readonly canSend = computed(() => !this.sending() && this.sent() !== this.draftId());

    constructor() {
        void Promise.all([this.suggestions.linesFor(this.data.beatId), this.ledger.lineReader()])
            .then(([lines, reader]) => this.rows.set(lines.map(line => this.rowOf(line, reader))))
            .catch(this.crashReports.reportRejection('scene-lines/read'))
            .finally(() => {
                if (this.rows() === null) this.rows.set([]);
            });
        if (this.online) void this.refreshMarks();
    }

    /**
     * Open the form for `row`, once its text in every language has loaded:
     * in the game language with the line as it reads, or, from Suggest again,
     * in the suggestion's language with the player's earlier wording.
     */
    protected suggest(row: LineRow, prefill?: { locale: StorySuggestionLocale; text: string }): void {
        if (this.opening() !== null) return;
        this.opening.set(row.line.key);
        this.status.set('');
        void this.suggestions
            .texts(row.line.key)
            .then(texts => {
                this.texts.set(texts);
                this.locale.set(prefill?.locale ?? this.gameLocale());
                this.text.set(prefill ? prefill.text : (texts[this.locale()] ?? ''));
                this.note.set('');
                this.sent.set(null);
                this.editing.set(row);
                this.focusAfterRender(host => host.querySelector<HTMLElement>('#scene-suggest-text'));
            })
            .catch(() => this.status.set(this.t('story.ledger.suggest.texts-failed')))
            .finally(() => this.opening.set(null));
    }

    /** Suggest again on an outdated suggestion: the form against the new line, with the player's wording. */
    protected suggestAgain(row: LineRow, mark: LineMark): void {
        this.suggest(row, { locale: mark.locale, text: mark.text });
    }

    /**
     * Take back `mark` while it waits. Once api-time has answered with
     * anything but no answer, the marks are read again, and focus, if the
     * pressed button went with its mark, goes to the line's Suggest.
     */
    protected withdraw(row: LineRow, mark: LineMark): void {
        if (this.withdrawing() !== null) return;
        this.withdrawing.set(mark.id);
        this.status.set(this.t('story.ledger.mine.status.withdrawing'));
        void this.suggestions
            .withdraw(mark.id)
            .then(async outcome => {
                this.status.set(this.t(WITHDRAW_OUTCOME_KEYS[outcome]));
                if (outcome !== 'withdrawn' && outcome !== 'not-found' && outcome !== 'reviewed') return;
                await this.refreshMarks();
                this.focusAfterRender(host => {
                    if (host.contains(document.activeElement) && document.activeElement !== host) return null;
                    return [...host.querySelectorAll<HTMLElement>('[data-suggest]')].find(b => b.dataset['suggest'] === row.line.key);
                });
            })
            .finally(() => this.withdrawing.set(null));
    }

    /** Back to the list, on the Suggest that opened the form. */
    protected back(): void {
        const key = this.editing()?.line.key;
        this.editing.set(null);
        this.texts.set(null);
        this.status.set('');
        if (key) this.focusAfterRender(host => [...host.querySelectorAll<HTMLElement>('[data-suggest]')].find(b => b.dataset['suggest'] === key));
    }

    protected pickLocale(event: Event): void {
        const value = (event.target as HTMLSelectElement).value as StorySuggestionLocale;
        // The box follows the language only while it still holds the line as it was.
        const untouched = this.text() === (this.current() ?? '');
        this.locale.set(value);
        if (untouched) this.text.set(this.current() ?? '');
        this.status.set('');
    }

    protected onText(event: Event): void {
        this.text.set((event.target as HTMLTextAreaElement).value);
    }

    protected onNote(event: Event): void {
        this.note.set((event.target as HTMLTextAreaElement).value);
    }

    protected send(): void {
        const row = this.editing();
        if (!row || !this.canSend()) return;
        const draftId = this.draftId();
        this.sending.set(true);
        this.status.set(this.t('story.ledger.suggest.status.sending'));
        void this.suggestions
            .submit({
                key: row.line.key,
                locale: this.locale(),
                current: this.current(),
                text: this.text(),
                ...(this.note().trim() ? { note: this.note() } : {}),
            })
            .then(outcome => {
                this.status.set(this.t(SUGGEST_OUTCOME_KEYS[outcome], OUTCOME_PARAMS[outcome]));
                if (outcome === 'sent') {
                    this.sent.set(draftId);
                    void this.refreshMarks();
                }
            })
            .finally(() => this.sending.set(false));
    }

    protected languageName(code: StorySuggestionLocale): string {
        return GAME_LANGUAGE_NAMES[code];
    }

    /** Key → prose; a missing key renders AS the key (authors see gaps). */
    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private rowOf(line: SuggestLine, reader: SceneLineReader): LineRow {
        const words = plainStoryText(reader.text(line.key));
        if (line.kind === 'option' || line.who === null) return { line, who: this.t('story.ledger.lines.answer'), words };
        const name = reader.speaker(line.who);
        if (name === null) return { line, who: this.t('story.ledger.lines.narration'), words };
        return { line, who: line.thought ? this.t('story.box.thinking', { name }) : name, words };
    }

    /** The language the form opens in: the game's, when suggestions take it. */
    private gameLocale(): StorySuggestionLocale {
        const lang = this.trans.getCurrentLang();
        return (STORY_SUGGESTION_LOCALES as readonly string[]).includes(lang) ? (lang as StorySuggestionLocale) : 'en';
    }

    /**
     * Read the player's own suggestions again and mark the lines with the
     * ones still waiting. A guest's read asks nothing and clears the marks;
     * a failed one keeps the last marks and says it failed. Never rejects.
     */
    private async refreshMarks(): Promise<void> {
        const read = ++this.mineRead;
        const mine = await this.suggestions.mine();
        if (read !== this.mineRead) return;
        if (mine.kind === 'failed') {
            this.mineFailed.set(true);
            return;
        }
        const pending = mine.kind === 'mine' ? mine.items.filter(item => item.status === 'pending') : [];
        const marks = await Promise.all(pending.map(item => this.markOf(item)));
        if (read !== this.mineRead) return;
        const byKey = new Map<string, LineMark[]>();
        pending.forEach((item, index) => byKey.set(item.key, [...(byKey.get(item.key) ?? []), marks[index]]));
        for (const list of byKey.values()) list.sort((a, b) => this.locales.indexOf(a.locale) - this.locales.indexOf(b.locale));
        this.mineFailed.set(false);
        this.marks.set(byKey);
    }

    private async markOf(item: OwnStorySuggestion): Promise<LineMark> {
        const base = { id: item.id, locale: item.locale, then: item.current, text: item.text };
        if (item.outdated !== true) return { ...base, state: 'waiting' };
        if (item.outdatedReason === 'line_removed') return { ...base, state: 'removed' };
        const now = await this.suggestions.texts(item.key).then(
            texts => texts[item.locale],
            () => undefined,
        );
        return { ...base, state: 'changed', now };
    }

    private draftId(): string {
        return `${this.locale()}\n${this.text()}`;
    }

    /** Focus what `find` picks once the view it is in has rendered. */
    private focusAfterRender(find: (host: HTMLElement) => HTMLElement | null | undefined): void {
        afterNextRender(() => find(this.host)?.focus(), { injector: this.injector });
    }
}
