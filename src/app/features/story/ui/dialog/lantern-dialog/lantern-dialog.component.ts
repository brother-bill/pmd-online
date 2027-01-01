import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
    type ElementRef,
    type Provider,
} from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import type { LanternWall, LanternWord, LanternWordGroup, StoryLantern } from '@singularity/pmd-contracts';
import { LANTERN_DIALOG } from '../../../../../core/dialogs/lantern.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { injectDialogPageBack } from '../../../../../core/services/dialog/dialog-page-back';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { LanternTownsfolkRow } from '../../../config/lantern-townsfolk.config';
import {
    canWriteLantern,
    lanternGroupKey,
    lanternGroupOf,
    lanternOwnerKey,
    lanternPickerGroups,
    lanternTextKey,
    lanternWallRows,
    lanternWordKey,
    type LanternPickerGroup,
    type LanternWallRow,
} from '../../../lib/lantern-wall';
import { LanternWallService } from '../../../services/lantern-wall.service';
import { StoryStateService } from '../../../services/story-state.service';

/** Which page the dialog shows: the wall's list, the picker's headings, or one heading's words. */
type LanternView = 'wall' | 'groups' | 'words';

/**
 * The lantern wall's panel and picker (doc 92 §2.5), one dialog with three
 * pages:
 *
 * - **The wall**: every lantern the wall shows, as text, where text size, a
 *   screen reader and every language work (the canvas draws no words). The
 *   town's carry their owner's name ("Munchlax: the last rice ball"), yours
 *   says "Yours", everyone else's says only "A lantern". Below them, the
 *   count line when the server answered. **Write your lantern** (or **Write a
 *   new lantern**) once a game day; on a day already written the button is
 *   disabled and a line says why.
 * - **The picker's headings**: the closed list's six groups, one
 *   `lib-game-menu`, the heading holding your current word marked.
 * - **One heading's words**: one `lib-game-menu`, your current word marked.
 *   Picking writes the lantern (`LanternWallService.write`).
 *
 * Opened at the wall (`mode: 'wall'`) or, after a festival scene, straight
 * into the picker (`mode: 'pick'`), when Back from the headings closes it
 * and nothing is written. Keyboard, pad and touch are the menus' and the
 * buttons': arrows, the d-pad, Enter, Space and A pick, Escape and B step
 * back one page (`injectDialogPageBack`). Closes with the word written, or
 * with nothing.
 */
@Component({
    selector: 'app-lantern-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown)': 'onListKey($event)' },
    imports: [PmdDialogFrameComponent, LibGameMenuComponent, LibGameMenuRowDirective, LibGameButtonDirective],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>

            @switch (view()) {
                @case ('wall') {
                    <p class="hint">{{ t('story.lanterns.wall.intro') }}</p>
                    <ul class="rows" [attr.aria-label]="t('story.lanterns.wall.list')">
                        @for (row of rows(); track $index) {
                            <li [class.own]="row.kind === 'own'">
                                @if (row.kind === 'own') {
                                    <span class="ribbon" aria-hidden="true">🎀</span>
                                }
                                {{ rowText(row) }}
                            </li>
                        }
                    </ul>
                    @if (litLine()) {
                        <p class="lit">{{ litLine() }}</p>
                    }
                    @if (!canWrite()) {
                        <p class="once">{{ t('story.lanterns.wall.once-a-day') }}</p>
                    }
                }
                <!-- The lists own Up/Down: the dialog layer forwards the d-pad
                     to them as arrow keys, and its A and B are the pad's only
                     ones here. Left/Right go to the buttons (onListKey). -->
                @case ('groups') {
                    <p class="hint">{{ t('story.lanterns.picker.hint') }}</p>
                    <div class="list" data-pmd-arrow-owner>
                        <lib-game-menu
                            [options]="groupOptions()"
                            [gamepadEnabled]="false"
                            [crossAxisNav]="false"
                            [(activeIndex)]="groupCursor"
                            [ariaLabel]="t('story.lanterns.picker.groups')"
                            (selected)="onGroup($event)">
                            <ng-template [libGameMenuRow]="groupOptions()" let-row>
                                <span>{{ row.label }}</span>
                                @if (row.description) {
                                    <span class="mark">{{ row.description }}</span>
                                }
                            </ng-template>
                        </lib-game-menu>
                    </div>
                }
                @case ('words') {
                    <p class="hint">{{ groupTitle() }}</p>
                    <div class="list" data-pmd-arrow-owner>
                        <lib-game-menu
                            [options]="wordOptions()"
                            [gamepadEnabled]="false"
                            [crossAxisNav]="false"
                            [(activeIndex)]="wordCursor"
                            [ariaLabel]="groupTitle()"
                            (selected)="onWord($event)">
                            <ng-template [libGameMenuRow]="wordOptions()" let-row>
                                <span>{{ row.label }}</span>
                                @if (row.description) {
                                    <span class="mark">{{ row.description }}</span>
                                }
                            </ng-template>
                        </lib-game-menu>
                    </div>
                }
            }

            @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
            }

            <div class="actions" pmdDialogFooter>
                @if (view() === 'wall') {
                    <button type="button" libGameBtn [disabled]="!canWrite()" (click)="openPicker()">
                        {{ writeLabel() }}
                    </button>
                } @else {
                    <button type="button" libGameBtn variant="secondary" (click)="back()">
                        {{ t('story.lanterns.back') }}
                    </button>
                }
                <button #closeBtn type="button" libGameBtn variant="secondary" (click)="close()">
                    {{ t('story.lanterns.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint,
            .lit,
            .once,
            .notice {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
            }

            .hint,
            .lit {
                opacity: 0.8;
            }

            .rows {
                margin: 0 0 10px;
                padding: 0;
                list-style: none;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }

            .rows li.own {
                color: var(--pmd-gold);
            }

            .mark {
                margin-left: 8px;
                color: var(--pmd-gold);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .ribbon {
                margin-right: 4px;
            }

            .notice {
                margin-top: 8px;
                color: var(--pmd-gold);
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class LanternDialogComponent {
    protected readonly t = injectText();
    static readonly dialogKey = LANTERN_DIALOG;

    private readonly data = injectDialogData(LANTERN_DIALOG);
    private readonly ref = injectDialogRef(LANTERN_DIALOG);
    private readonly lanterns = inject(LanternWallService);
    private readonly storyState = inject(StoryStateService);
    private readonly injector = inject(Injector);
    private readonly dialogs = inject(DialogService);
    private readonly closeBtn = viewChild<ElementRef<HTMLButtonElement>>('closeBtn');

    protected readonly view = signal<LanternView>(this.data.mode === 'pick' ? 'groups' : 'wall');
    private readonly own = signal<StoryLantern | null>(null);
    private readonly townsfolk = signal<readonly LanternTownsfolkRow[]>([]);
    private readonly server = signal<LanternWall | null>(null);
    private readonly today = signal(this.lanterns.today());
    /** `{{nib}}` and `{{partner}}` for the owners' names. */
    private readonly params = signal<Record<string, string>>({});
    private readonly groups: readonly LanternPickerGroup[] = lanternPickerGroups();
    private readonly group = signal<LanternWordGroup | null>(null);
    protected readonly groupCursor = signal(0);
    protected readonly wordCursor = signal(0);
    protected readonly notice = signal('');
    /** The word this dialog wrote, which it closes with. */
    private written: LanternWord | null = null;
    /** A write is a save away; a second press inside it is dropped. */
    private busy = false;

    /** The first read of the save and the wall; a spec awaits it. */
    readonly loaded: Promise<void>;

    constructor() {
        injectDialogPageBack(() => this.hasPageBack(), () => this.back());
        this.loaded = this.load();
    }

    protected readonly title = computed(() =>
        this.t(this.view() === 'wall' ? 'story.lanterns.wall.title' : 'story.lanterns.picker.title'),
    );

    protected readonly rows = computed(() =>
        lanternWallRows({ own: this.own(), townsfolk: this.townsfolk(), server: this.server() }),
    );

    protected readonly canWrite = computed(() => canWriteLantern(this.own(), this.today()));

    protected readonly writeLabel = computed(() =>
        this.t(this.own() ? 'story.lanterns.wall.write-new' : 'story.lanterns.wall.write'),
    );

    protected readonly litLine = computed(() => {
        const lit = this.server()?.lit;
        if (lit === undefined) return '';
        return this.t(lit === 1 ? 'story.lanterns.wall.lit.one' : 'story.lanterns.wall.lit.many', { count: lit });
    });

    protected readonly groupTitle = computed(() => {
        const group = this.group();
        return group ? this.t(lanternGroupKey(group)) : '';
    });

    protected readonly groupOptions = computed<LibGameMenuOption<LanternWordGroup>[]>(() => {
        const mine = this.own() ? lanternGroupOf(this.own()!.word) : null;
        return this.groups.map(entry => {
            const label = this.t(lanternGroupKey(entry.group));
            const marked = entry.group === mine;
            return {
                label,
                value: entry.group,
                ...(marked ? { description: this.t('story.lanterns.picker.yours-here') } : {}),
                ariaLabel: marked ? `${label}, ${this.t('story.lanterns.picker.yours-here')}` : label,
            };
        });
    });

    protected readonly wordOptions = computed<LibGameMenuOption<LanternWord>[]>(() => {
        const words = this.groups.find(entry => entry.group === this.group())?.words ?? [];
        const mine = this.own()?.word;
        return words.map(word => {
            const label = this.t(lanternWordKey(word));
            const marked = word === mine;
            return {
                label,
                value: word,
                ...(marked ? { description: this.t('story.lanterns.picker.current') } : {}),
                ariaLabel: marked ? `${label}, ${this.t('story.lanterns.picker.current')}` : label,
            };
        });
    });

    /** The panel's words for one lantern. */
    protected rowText(row: LanternWallRow): string {
        const word = this.t(lanternTextKey(row.text), this.params());
        switch (row.kind) {
            case 'own':
                return this.t('story.lanterns.wall.own', { word });
            case 'town':
                return this.t('story.lanterns.wall.town', { owner: this.t(lanternOwnerKey(row.owner), this.params()), word });
            case 'other':
                return this.t('story.lanterns.wall.other', { word });
        }
    }

    private async load(): Promise<void> {
        const [own, townsfolk, params, cast] = await Promise.all([
            this.lanterns.own(),
            this.lanterns.townsfolk(),
            this.storyState.storyParams(),
            this.storyState.cast(),
        ]);
        this.own.set(own);
        this.townsfolk.set(townsfolk);
        this.params.set({ ...params, partner: cast?.current.partner.name ?? '' });
        // The picker opens on the heading holding the current word.
        const mine = own ? lanternGroupOf(own.word) : null;
        const at = this.groups.findIndex(entry => entry.group === mine);
        if (at >= 0) this.groupCursor.set(at);
        // The town's and yours are up already; the server only adds others.
        if (this.data.mode === 'wall') this.server.set(await this.lanterns.wall());
    }

    protected openPicker(): void {
        if (!this.canWrite()) return;
        this.notice.set('');
        this.view.set('groups');
    }

    protected onGroup(event: LibGameMenuSelectEvent<LanternWordGroup>): void {
        const group = event.option.value;
        if (!group) return;
        this.group.set(group);
        const words = this.groups.find(entry => entry.group === group)?.words ?? [];
        this.wordCursor.set(Math.max(0, words.indexOf(this.own()?.word as LanternWord)));
        this.view.set('words');
    }

    protected onWord(event: LibGameMenuSelectEvent<LanternWord>): void {
        const word = event.option.value;
        if (word) void this.pick(word);
    }

    /** Write `word` as this save's lantern: the picker's choice. */
    async pick(word: LanternWord): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            const outcome = await this.lanterns.write(word);
            if (outcome === 'refused') {
                this.notice.set(this.t('story.lanterns.picker.refused'));
                return;
            }
            this.own.set(await this.lanterns.own());
            this.today.set(this.lanterns.today());
            if (outcome === 'once-a-day') {
                this.notice.set(this.t('story.lanterns.wall.once-a-day'));
            } else {
                this.written = word;
                this.notice.set(this.t('story.lanterns.picker.written', { word: this.t(lanternWordKey(word)) }));
            }
            if (this.data.mode === 'pick') {
                this.close();
                return;
            }
            this.showWall();
        } finally {
            this.busy = false;
        }
    }

    /** Is there a page to go back to? Not from the wall, nor from the headings the festival opened on. */
    private hasPageBack(): boolean {
        return this.view() === 'words' || (this.view() === 'groups' && this.data.mode === 'wall');
    }

    /** Left/Right leave the list for the dialog's walk; Up/Down stay the list's. */
    protected onListKey(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!(event.target instanceof Element) || !event.target.closest('.list')) return;
        event.preventDefault();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    /** Escape, B or Back: words → headings → the wall (or, from the festival, closed). */
    protected back(): void {
        if (this.view() === 'words') {
            this.view.set('groups');
            return;
        }
        if (this.view() === 'groups' && this.data.mode === 'wall') {
            this.showWall();
            return;
        }
        this.close();
    }

    protected close(): void {
        this.ref.close(this.written);
    }

    /** Back to the wall's page, focus on Close: the button that opened the picker may be disabled now. */
    private showWall(): void {
        this.view.set('wall');
        afterNextRender(() => this.closeBtn()?.nativeElement.focus(), { injector: this.injector });
    }
}

/** `LANTERN_DIALOG` is this component (the Landing opens it by key). Provided once, in `app.config.ts`. */
export function provideLanternDialog(): Provider {
    return provideDialog(LanternDialogComponent);
}
