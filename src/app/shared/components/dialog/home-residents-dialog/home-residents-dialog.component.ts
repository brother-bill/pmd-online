import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    HomeResidentsService,
    residentRefusalKey,
} from '../../../../core/services/home/home-residents.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';

/**
 * Who lives here (design doc 22 §7). Chansey's Form 9-C, change of address.
 *
 * Only storage-slot roster members can move in — party members are on
 * expedition by definition — and residents are PURELY cosmetic, so this is
 * never a stat decision, just a "who do you want to come home to" one.
 *
 * ## Two cursor lists (doc 29 §7a / §7b)
 *
 * A row is a name, a level and ONE button, so both halves are
 * `appPmdCursorList`s and not Aria grids. Each windows what fits
 * (`pageSize="auto"`) under its own `app-pmd-cursor-rail`, and the frame
 * declares `scroll="none"`.
 *
 * Two lists in one dialog is the case §3.3's refcount and focus filter were
 * written for, and storage is where they were first exercised: the L1/R1
 * registration is refcounted on the gamepad service, and each pad
 * subscription acts only when its own list holds `document.activeElement`.
 *
 * The candidate side is the one doc 29 §5.1 predicted would converge — the
 * roster can run to a thousand entries, and what is windowed here is the
 * viewport over an array already in hand. Paging the DATA underneath (the
 * register's shape) is a separate ticket; nothing about this list's
 * behaviour changes when it lands, which is the point of the split.
 */
@Component({
    selector: 'app-home-residents-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.home.residents.title')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.residents.title') }}</h2>
            <p class="count" role="status" pmdDialogHeader>
                {{ t('story.home.residents.count', countParams()) }}
            </p>

            <div class="lists">
                <section class="pane">
                    <h3 class="section-title">{{ t('story.home.residents.living-here') }}</h3>
                    <ul
                        class="rows here"
                        [appPmdCursorList]="residents()"
                        pageSize="auto"
                        #hereList="appPmdCursorList"
                        [ariaLabel]="t('story.home.residents.living-here')">
                        @for (slot of hereList.window(); track slot.item.id) {
                        @let entry = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="name">{{ entry.species }}</span>
                            <span class="level">Lv{{ entry.level }}</span>
                            <button
                                type="button"
                                class="pmd-button action"
                                [attr.aria-label]="actionLabel('story.home.residents.move-out-label', entry)"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, hereList, slot.index)"
                                (focus)="hereList.pointTo(slot.index)"
                                (click)="moveOut(entry)">
                                {{ t('story.home.residents.move-out') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ t('story.home.residents.nobody') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="hereList" />
                </section>

                <section class="pane">
                    <h3 class="section-title">{{ t('story.home.residents.could-move-in') }}</h3>
                    <ul
                        class="rows waiting"
                        [appPmdCursorList]="candidates()"
                        pageSize="auto"
                        #waitingList="appPmdCursorList"
                        [ariaLabel]="t('story.home.residents.could-move-in')">
                        @for (slot of waitingList.window(); track slot.item.id) {
                        @let entry = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="name">{{ entry.species }}</span>
                            <span class="level">Lv{{ entry.level }}</span>
                            <!-- aria-disabled, never [disabled]: a full house
                                 must not take these rows out of the cursor's
                                 walk (doc 29 §3.2), and "why can I not move
                                 anyone in" is answered by pressing one. -->
                            <button
                                type="button"
                                class="pmd-button action"
                                [class.blocked]="full()"
                                [attr.aria-disabled]="full() ? 'true' : null"
                                [attr.aria-label]="actionLabel('story.home.residents.move-in-label', entry)"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, waitingList, slot.index)"
                                (focus)="waitingList.pointTo(slot.index)"
                                (click)="moveIn(entry)">
                                {{ t('story.home.residents.move-in') }}
                            </button>
                        </li>
                        } @empty {
                        <li class="row empty">{{ t('story.home.residents.no-candidates') }}</li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="waitingList" />
                </section>
            </div>

            <div class="footer" pmdDialogFooter>
                @if (notice()) {
                <p class="notice" role="status">{{ notice() }}</p>
                }
                <button type="button" class="pmd-button action close" (click)="dialogRef.close()">
                    {{ t('story.home.residents.done') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* A DEFINITE height, not a max-height: pageSize="auto" measures
               the box each list is handed, so that box must come from the
               PANEL rather than from the rows in it. A content-sized panel is
               circular and settles on whatever the first paint measured —
               in practice one row (doc 29 §3.6). */
            app-pmd-dialog-frame {
                width: 420px;
                height: calc(85dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .count {
                margin: 2px 0 6px;
                color: var(--pmd-gold-bright);
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .lists {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            /* The two halves share the body evenly, and the share lives HERE
               rather than on the lists: the directive host-binds flex: 1 1 0
               on the <ul> itself (an inline style, which beats this sheet)
               so that the measured box is "what the container had left"
               rather than "what the rows add up to". The floor is a heading
               plus one row plus the rail, so neither half can be squeezed to
               a list with nothing in it. */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: calc(104px * var(--ui-font-scale, 1));
            }

            .section-title {
                margin: 6px 0 3px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 button  11 x 1 + 12 padding + 2 border = 25
                 row     25 + 6 padding + 2 border      = 33
                 stride  33 + 2 margin                  = 35 */
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: calc(33px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .row.empty {
                color: rgba(255, 255, 255, 0.75);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .name {
                flex: 1;
                /* A flex item's automatic minimum is min-content, wide enough
                   to hold the whole unbroken name — the ellipsis below never
                   engages without this and the row grows instead. */
                min-width: 0;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window from what it measured. */
            .name,
            .level {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                line-height: 1;
            }

            .level {
                color: rgba(255, 255, 255, 0.7);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts), and a button
                   whose box varies with the pane zoom desynchronises the
                   measured window. */
                line-height: 1;
                padding: 6px 12px;
            }

            /* The refusal is said out loud by moveIn() when pressed; the
               dimming is the third signal, never the only one (1.4.1). */
            .action.blocked {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .close {
                margin-top: 6px;
                align-self: flex-end;
            }

            .notice {
                margin: 6px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class HomeResidentsDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly service = inject(HomeResidentsService);
    private readonly trans = inject(TranslationService);

    protected readonly residents = signal<PmdRosterEntry[]>([]);
    protected readonly candidates = signal<PmdRosterEntry[]>([]);
    protected readonly capacity = signal(0);
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected full(): boolean {
        return this.residents().length >= this.capacity();
    }

    protected countParams(): Record<string, string> {
        return { used: String(this.residents().length), total: String(this.capacity()) };
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4) — a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    protected async moveIn(entry: PmdRosterEntry): Promise<void> {
        const result = await this.service.assign(entry.id);
        this.notice.set(
            result.ok
                ? this.t('story.home.residents.moved-in', { item: entry.species })
                : this.t(residentRefusalKey(result.reason), { item: entry.species }),
        );
        await this.refresh();
    }

    protected async moveOut(entry: PmdRosterEntry): Promise<void> {
        await this.service.remove(entry.id);
        this.notice.set(this.t('story.home.residents.moved-out', { item: entry.species }));
        await this.refresh();
    }

    protected actionLabel(key: string, entry: PmdRosterEntry): string {
        return this.t(key, { item: entry.species });
    }

    private async refresh(): Promise<void> {
        const [residents, candidates, capacity] = await Promise.all([
            this.service.residents(),
            this.service.candidates(),
            this.service.capacity(),
        ]);
        this.residents.set(residents);
        this.candidates.set(candidates);
        this.capacity.set(capacity);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
