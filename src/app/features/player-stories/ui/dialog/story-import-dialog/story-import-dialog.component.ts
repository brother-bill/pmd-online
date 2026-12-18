import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, Injector, PendingTasks, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { ScenePack, ScenePackText } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { EditorFinding } from '../../../lib/editor-check';
import { storyFilePlace, type StoryFileRefusal } from '../../../lib/pack-file';
import { StoryImportService, type StoryImportKeep, type StoryImportRead } from '../../../services/story-import';

/** The importer's keys, in en, es and ja (pack-file.spec.ts resolves every one it builds). */
const I = 'story.playerStories.import';
/** The editor's keys: the importer shares its Check words for a problem (`check.code.*`). */
const EDITOR = 'story.playerStories.editor';

/** What the dialog closes with: the story kept, by its title; nothing when the player closed it first. */
export interface StoryImportResult {
    readonly title: ScenePack['title'];
}

/** A read the player has to settle: a story of its id is here and differs. */
interface Pending {
    readonly pack: ScenePack;
    readonly title: string;
}

/** A refusal as shown: its one reason, and the problems behind it. */
interface Refusal {
    readonly reason: StoryFileRefusal | 'noWords';
    readonly problems: readonly EditorFinding[];
}

/**
 * Import a story (doc 90 §7, PS-10), from the scene ledger's "Your stories"
 * tab: a picked `.pmdstory.json` file or a pasted text, read through one path
 * (`StoryImportService`, `lib/pack-file.ts`).
 *
 * - **Refused**: one sentence naming why, and under it each problem with its
 *   place (act, scene and row, counted as the editor's outline counts them),
 *   in the editor's own words for the problem. Nothing is kept.
 * - **New here**: kept, and the dialog closes with its title, which the
 *   ledger says.
 * - **Already here, exactly**: said, nothing written (an export imported back).
 * - **Already here, different**: asked, Keep both (a copy under a new id, the
 *   default and first) or Replace mine.
 *
 * The file picker is the browser's own, a hidden input opened by a
 * `libGameBtn`, as Settings → Load save file does; the paste is a native
 * textarea. Every action is a button, so keyboard, pad and pointer reach all
 * of them, and the close is the frame's.
 */
@Component({
    selector: 'app-story-import-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="t(I + '.title')" [title]="t(I + '.title')">
            <div class="import" data-testid="story-import">
                <p class="note">{{ t(I + '.hint') }}</p>
                <button #pick type="button" libGameBtn class="wide" data-testid="story-import-pick" (click)="pickFile()">
                    {{ t(I + '.pick') }}</button>
                <!-- The browser's own picker, opened by the button above. No accept
                     filter: a phone may offer a downloaded story as JSON, plain text
                     or nothing at all; a file that is not a story is refused in words. -->
                <input #fileInput type="file" class="file-input" tabindex="-1" aria-hidden="true" (change)="fileChosen($event)" />
                <label class="field-label" for="story-import-paste">{{ t(I + '.paste.label') }}</label>
                <textarea id="story-import-paste" class="text-field" rows="4" spellcheck="false" autocomplete="off"
                    data-testid="story-import-paste" [value]="pasted()" (input)="paste($event)"></textarea>
                <button type="button" libGameBtn variant="secondary" class="wide" data-testid="story-import-read"
                    [disabled]="pasted().trim() === ''" (click)="readPasted()">{{ t(I + '.paste.read') }}</button>

                <p class="status" role="status" data-testid="story-import-status">{{ status() }}</p>

                @if (refusal(); as refused) {
                    <div class="refusal" data-testid="story-import-refused" [attr.data-reason]="refused.reason">
                        <p class="headline" role="alert">{{ t(I + '.refused.' + refused.reason) }}</p>
                        @if (refused.problems.length > 0) {
                            <ul class="problems">
                                @for (problem of shownProblems(); track $index) {
                                    <li [attr.data-code]="problem.code">{{ problemText(problem) }}</li>
                                }
                            </ul>
                            @if (refused.problems.length > shownProblems().length) {
                                <p class="note">{{ t(I + '.refused.more', { n: '' + (refused.problems.length - shownProblems().length) }) }}</p>
                            }
                        }
                    </div>
                }

                @if (pending(); as asked) {
                    <div class="differs" data-testid="story-import-differs">
                        <p class="headline" id="story-import-differs-question">{{ t(I + '.differs', { title: asked.title }) }}</p>
                        <div class="actions">
                            <button #keepBoth type="button" libGameBtn data-testid="story-import-copy" aria-describedby="story-import-differs-question"
                                (click)="keep('copy')">
                                {{ t(I + '.keepBoth') }}</button>
                            <button type="button" libGameBtn variant="secondary" data-testid="story-import-replace"
                                aria-describedby="story-import-differs-question" (click)="keep('replace')">{{ t(I + '.replace') }}</button>
                        </div>
                    </div>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            .import,
            .refusal,
            .differs {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .note,
            .status,
            .field-label,
            .problems {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }

            .status:empty {
                display: none;
            }

            .status {
                color: var(--pmd-info);
            }

            .headline {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
                color: var(--pmd-warn);
            }

            .problems {
                padding-left: 1.2em;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }

            .wide {
                width: 100%;
            }

            .text-field {
                box-sizing: border-box;
                width: 100%;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 6px 8px;
                resize: vertical;
            }

            .file-input {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                opacity: 0;
                pointer-events: none;
            }
        `,
    ],
})
export class StoryImportDialogComponent {
    protected readonly I = I;
    private readonly trans = inject(TranslationService);
    private readonly imports = inject(StoryImportService);
    private readonly ref = inject<DialogRef<StoryImportResult>>(DialogRef, { optional: true });
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    /** A read or a keep in flight holds the app unstable, so `whenStable()` waits for its outcome to render. */
    private readonly pendingTasks = inject(PendingTasks);
    private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');
    private readonly pickButton = viewChild.required<ElementRef<HTMLButtonElement>>('pick');
    private readonly keepBothButton = viewChild<ElementRef<HTMLButtonElement>>('keepBoth');

    protected readonly pasted = signal('');
    protected readonly busy = signal(false);
    protected readonly status = signal('');
    protected readonly refusal = signal<Refusal | null>(null);
    protected readonly pending = signal<Pending | null>(null);
    protected readonly shownProblems = computed(() => this.refusal()?.problems.slice(0, BALANCE.playerStories.importProblemsShown) ?? []);

    protected pickFile(): void {
        this.fileInput().nativeElement.click();
    }

    /** A file was picked: read it. Cleared at once, so picking the same file again is a change too. */
    protected fileChosen(event: Event): void {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        this.run(() => this.imports.readFile(file), 'player-stories/import-file');
    }

    protected paste(event: Event): void {
        this.pasted.set((event.target as HTMLTextAreaElement).value);
    }

    protected readPasted(): void {
        const text = this.pasted();
        if (text.trim() === '') return;
        this.run(() => this.imports.readText(text), 'player-stories/import-text');
    }

    /** Settle a story that differs from the one of its id here: a copy beside it, or over it. */
    protected keep(how: Exclude<StoryImportKeep, 'new'>): void {
        const asked = this.pending();
        if (!asked || this.busy()) return;
        this.busy.set(true);
        const done = this.pendingTasks.add();
        void this.keepPack(asked.pack, how)
            .catch(this.crashReports.reportRejection('player-stories/import-keep'))
            .finally(() => {
                this.busy.set(false);
                done();
            });
    }

    private run(read: () => Promise<StoryImportRead>, where: string): void {
        if (this.busy()) return;
        this.busy.set(true);
        this.refusal.set(null);
        this.pending.set(null);
        this.status.set(this.t(`${I}.reading`));
        const done = this.pendingTasks.add();
        void read()
            .then(result => this.settle(result))
            .catch(this.crashReports.reportRejection(where))
            .finally(() => {
                this.busy.set(false);
                done();
            });
    }

    private async settle(read: StoryImportRead): Promise<void> {
        if (!read.ok) {
            this.status.set('');
            this.refusal.set({ reason: read.reason, problems: 'problems' in read ? read.problems : [] });
            return;
        }
        const plan = await this.imports.plan(read.pack, read.hash);
        switch (plan) {
            case 'unavailable':
                this.status.set(this.t(`${I}.saved.unavailable`));
                return;
            case 'same':
                this.status.set(this.t(`${I}.same`, { title: this.textWords(read.pack.title) }));
                return;
            case 'differs':
                this.status.set('');
                this.pending.set({ pack: read.pack, title: this.textWords(read.pack.title) });
                afterNextRender(() => this.keepBothButton()?.nativeElement.focus(), { injector: this.injector });
                return;
            case 'new':
                await this.keepPack(read.pack, 'new');
        }
    }

    private async keepPack(pack: ScenePack, how: StoryImportKeep): Promise<void> {
        const saved = await this.imports.keep(pack, how);
        if (saved.ok) {
            this.ref?.close({ title: pack.title });
            return;
        }
        this.pending.set(null);
        this.status.set(this.t(`${I}.saved.${saved.reason}`));
        afterNextRender(() => this.pickButton().nativeElement.focus(), { injector: this.injector });
    }

    /** One problem: where it is in the story, and what is wrong there, in the editor's words. */
    protected problemText(problem: EditorFinding): string {
        const place = storyFilePlace(problem.place);
        return this.t(`${I}.problem`, {
            where: this.t(`${I}.where.${place.where}`, place.params),
            what: this.t(`${EDITOR}.check.code.${problem.code}`, { name: problem.subject }),
        });
    }

    private textWords(text: ScenePackText): string {
        return 'key' in text ? this.t(text.key) : text.text;
    }

    /** Key → words; a missing key renders AS the key (authors see gaps). */
    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
