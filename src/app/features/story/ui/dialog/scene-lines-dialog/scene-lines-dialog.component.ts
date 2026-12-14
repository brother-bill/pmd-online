import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { STORY_SUGGESTION_LIMITS, STORY_SUGGESTION_LOCALES, type StorySuggestionLocale } from '@singularity/pmd-contracts';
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
 * in-game half of Suggest edit: the wiki's Story script page
 * (`scripts/site-pages/pages/story-script/suggest-edit.ts`) inside the game,
 * through `StorySuggestionService`.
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
                    @if (rows(); as list) {
                        @if (list.length === 0) {
                            <p class="hint" data-testid="scene-lines-empty">{{ t('story.ledger.lines.empty') }}</p>
                        }
                        <ol class="line-rows" role="list">
                            @for (row of list; track row.line.key; let n = $index) {
                                <li class="line-row" [attr.data-line]="row.line.key">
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
                align-items: center;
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
    }

    /** Open the form for `row`, once its text in every language has loaded. */
    protected suggest(row: LineRow): void {
        if (this.opening() !== null) return;
        this.opening.set(row.line.key);
        this.status.set('');
        void this.suggestions
            .texts(row.line.key)
            .then(texts => {
                this.texts.set(texts);
                this.locale.set(this.gameLocale());
                this.text.set(texts[this.locale()] ?? '');
                this.note.set('');
                this.sent.set(null);
                this.editing.set(row);
                this.focusAfterRender(host => host.querySelector<HTMLElement>('#scene-suggest-text'));
            })
            .catch(() => this.status.set(this.t('story.ledger.suggest.texts-failed')))
            .finally(() => this.opening.set(null));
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
                if (outcome === 'sent') this.sent.set(draftId);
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

    private draftId(): string {
        return `${this.locale()}\n${this.text()}`;
    }

    /** Focus what `find` picks once the view it is in has rendered. */
    private focusAfterRender(find: (host: HTMLElement) => HTMLElement | null | undefined): void {
        afterNextRender(() => find(this.host)?.focus(), { injector: this.injector });
    }
}
