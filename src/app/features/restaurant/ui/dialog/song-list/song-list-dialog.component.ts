import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import type { Signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { HeadChefMarkComponent } from '../../head-chef/head-chef-mark.component';
import type { SongChoice, SongRow } from '../../../scenes/radio/cafe-song';
import { choiceOf } from '../../../scenes/radio/cafe-song';

/** What the list shows, live: the scene re-derives it as the room changes. */
export interface SongListView {
    readonly rows: readonly SongRow[];
    /** The row playing now (-1: none of them). */
    readonly chosen: number;
    /** Who the head chef is: this player, or someone else by name. */
    readonly headChef: { readonly self: boolean; readonly name: string };
}

export interface SongListDialogData {
    readonly view: Signal<SongListView>;
    /** Ask for a row's song; false when this client may not (it is not the head chef). */
    choose(choice: SongChoice): boolean;
}

/**
 * Spinda's Café's song list (owner 2026-11-26): the head chef picks the song
 * everyone in the café hears, between services and during one.
 *
 * One `lib-game-menu`, radio-style: the row playing now is the chosen row
 * (`aria-selected`) and the cursor starts on it. Arrows, Home/End and
 * typeahead from the keyboard; the d-pad, A and B from the pad, through the
 * dialog's own pad bridge (`DialogService`: the list is its arrow owner);
 * a tap or a click on a row. Enter and Space press the focused row. Escape,
 * B, the frame's X or Close leave it.
 *
 * Everyone can open it, so everyone can read what is playing and who picks.
 * For a chef who is not the head chef every row is still an ordinary row,
 * walked, read and pressed like the head chef's (ngx-ui's `refused` rows are
 * disabled options to the listbox, which the cursor and Enter skip): the
 * press changes nothing, puts the mark back on the song playing and says
 * why ("Only the head chef can change the song") in the live region.
 */
@Component({
    selector: 'app-song-list-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        HeadChefMarkComponent,
        LibGameButtonDirective,
        LibGameMenuComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.songs.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.restaurant.songs.title') }}</h2>
            <p class="chef">
                <app-head-chef-mark class="toque" />
                <span>{{ chefLine() }}</span>
            </p>
            <!-- Only the rows scroll (scroll="child"): the head chef line above
                 and the notice below stay on screen however far down the
                 cursor is. The list owns the arrows (the dialog's row walk
                 stands down, and forwards the d-pad to it as arrow keys), so
                 the pad has ONE route here: the dialog's d-pad, A and B,
                 never also the menu's own pad actions, which would move it
                 twice. -->
            <app-pmd-scroll-shell fill>
                <div class="songs" appPmdDialogScroll data-pmd-arrow-owner>
                    <lib-game-menu
                        [options]="options()"
                        [ariaLabel]="t('story.restaurant.songs.list')"
                        [chosenIndex]="chosen()"
                        [gamepadEnabled]="false"
                        [(activeIndex)]="active"
                        (selected)="onSelected($event)"
                        (back)="close()" />
                </div>
            </app-pmd-scroll-shell>
            <!-- The notice shares the footer row with Close, so it is on screen
                 however short the screen (a landscape phone at a large UI
                 size has no height left for a line of its own). -->
            <div class="actions" pmdDialogFooter>
                <p class="notice" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
                <button type="button" libGameBtn variant="secondary" class="close" (click)="close()">
                    {{ t('story.restaurant.songs.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): type in rem (the player's own font size), explicit line-heights. */
            /* Height: the frame's own room cap, so a short screen gives the list
               every line it can. */
            app-pmd-dialog-frame {
                width: 440px;
                max-width: calc(94vw * var(--ui-dialog-zoom-inv, 0.3333));
            }
            /* The frame body is a flex column that does not scroll here
               (scroll="child"): the head chef line keeps its own height and
               the list's shell (fill) takes what is left. */
            .chef {
                flex: 0 0 auto;
            }
            /* No panel border inside the list: the menu's default 20px band
               is room for a 9-slice this dialog does not draw, and it stood
               as an empty strip under the head chef line and after the last
               row (the frame's own padding already frames the rows). */
            .songs {
                min-height: 0;
                overflow-y: auto;
                --lib-game-menu-border-width: 0;
            }
            .chef {
                display: flex;
                align-items: center;
                gap: 8px;
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.3;
            }
            .toque {
                font-size: 1.125rem;
            }
            .actions {
                display: flex;
                flex: 0 1 auto;
                align-items: center;
                gap: 12px;
            }
            .notice {
                flex: 1 1 auto;
                min-width: 0;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.3;
                color: var(--pmd-gold, #f8d030);
            }
            .close {
                flex: 0 0 auto;
            }
        `,
    ],
})
export class SongListDialogComponent {
    protected readonly data = inject<SongListDialogData>(DIALOG_DATA);
    private readonly dialogRef = inject(DialogRef);
    private readonly trans = inject(TranslationService);

    protected readonly notice = signal('');
    /** The cursor: on the song playing now when the list opens. */
    protected active = Math.max(0, this.data.view().chosen);

    private readonly view = this.data.view;
    /**
     * The row marked playing: the room's, which a press may move only by
     * changing the song. The menu marks a pressed row chosen itself, so a
     * press that changed nothing puts the mark back.
     */
    protected readonly chosen = computed<number | null>(() => {
        const chosen = this.view().chosen;
        return chosen >= 0 ? chosen : null;
    });
    private readonly menu = viewChild(LibGameMenuComponent);

    protected readonly options = computed<LibGameMenuOption<string>[]>(() => {
        const view = this.view();
        return view.rows.map(row => ({ label: this.t(row.titleKey), value: row.id }));
    });

    protected readonly chefLine = computed(() => {
        const chef = this.view().headChef;
        return chef.self
            ? this.t('story.restaurant.songs.headChefYou')
            : this.t('story.restaurant.songs.headChef', { name: chef.name });
    });

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected onSelected(event: LibGameMenuSelectEvent<string>): void {
        const view = this.view();
        const row = view.rows[event.index];
        if (!row) return;
        if (!view.headChef.self || !this.data.choose(choiceOf(row))) {
            this.menu()?.chosenIndex.set(this.chosen());
            this.notice.set(this.t('story.restaurant.songs.onlyHeadChef'));
            return;
        }
        this.notice.set(this.t('story.restaurant.songs.nowPlaying', { title: this.t(row.titleKey) }));
    }

    protected close(): void {
        this.dialogRef.close();
    }
}
