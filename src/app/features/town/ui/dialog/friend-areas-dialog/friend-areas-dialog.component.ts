import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { TownPaymentService } from '../../../../../core/services/town-payment/town-payment.service';
import { CampsService, type CampView } from '../../../../home/services/camps.service';
import { friendAreaNameKey, type FriendAreaSlug } from '../../../../../shared/lib/camp-housing/camps.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { FRIEND_AREAS_DIALOG } from '../../../../../core/dialogs/friend-areas.dialog';
import type { FriendAreasMode } from '../../../../../core/dialogs/friend-areas.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import type { Provider } from '@angular/core';

/**
 * Friend Areas (doc 65): the camps your Pokémon live in.
 *
 * Two faces of one list:
 *
 * - **shop** — Sudowoodo's Wares, the Ground shelf's "Friend Areas" row.
 *   Every camp with its price, the ones somebody is WAITING for first (that
 *   is why you came), then by price. Buying asks first: the dear ones cost a
 *   lot of Poké, and the prompt opens on Cancel (doc 19, the money rule).
 * - **visit** — the plot's sign. The camps you own, how many live in each,
 *   and who is still waiting for a home. Choosing one closes with its slug
 *   and the plot walks you there.
 *
 * One list (`PmdCursorList`, windowed, one button per row), so the keyboard,
 * pad and screen-reader paths are the terrain picker's.
 */


interface CampRow {
    readonly slug: FriendAreaSlug;
    readonly name: string;
    /** Right-hand column: the price, or "Yours". */
    readonly tag: string;
    /** The second line: who waits, who lives there, or why it cannot be visited. */
    readonly detail: string;
    readonly owned: boolean;
    /** Soft-disabled (still focusable, still announced). */
    readonly refused: boolean;
    readonly aria: string;
}

@Component({
    selector: 'app-friend-areas-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            <p class="intro" pmdDialogHeader role="note" data-testid="camp-intro">{{ intro() }}</p>
            @if (waitingLine(); as line) {
            <p class="waiting" pmdDialogHeader role="note" data-testid="camp-waiting">{{ line }}</p>
            }

            <div class="pane">
                <ul
                    class="rows"
                    [appPmdCursorList]="rows()"
                    pageSize="auto"
                    #list="appPmdCursorList"
                    cdkFocusInitial
                    [ariaLabel]="title()">
                    @for (slot of list.window(); track slot.item.slug) { @let row = slot.item;
                    <li class="row" [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="card"
                            [class.owned]="row.owned"
                            [attr.data-camp]="row.slug"
                            [disabled]="busy()"
                            [attr.aria-disabled]="row.refused ? 'true' : null"
                            [attr.aria-label]="row.aria"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="list.pointTo(slot.index)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="choose(row)">
                            <span class="card-name">{{ row.name }}</span>
                            <span class="card-detail">{{ row.detail }}</span>
                            <span class="card-tag">{{ row.tag }}</span>
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">{{ t('story.camp.list.none') }}</li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </div>

            <div class="footer" pmdDialogFooter>
                <p class="notice" role="status" data-testid="camp-notice">{{ notice() }}</p>
                @if (mode === 'shop') {
                <p class="money">{{ t('story.camp.list.money', { money: money() }) }}</p>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
                max-width: calc(min(94dvw, var(--pmd-dialog-room-w, 94dvw)) * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(min(85dvh, var(--pmd-dialog-room-h, 85dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .intro,
            .waiting {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .waiting {
                color: var(--pmd-gold-bright);
            }

            /* Definite, never derived from the rows it measures (doc 29 §3.6). */
            .pane {
                display: flex;
                flex-direction: column;
                min-width: 0;
                height: calc(300px * var(--ui-font-scale, 1));
                max-height: calc(52dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 0;
                overflow: hidden;
            }

            .row {
                margin: 0 0 4px;
            }

            /* One line a camp (name, who, price), so a page holds twice the
               camps a two-line card did: 57 camps are a long list. */
            .card {
                display: flex;
                align-items: baseline;
                gap: 12px;
                width: 100%;
                text-align: left;
                padding: 5px 8px;
            }

            .card[aria-disabled='true'] {
                cursor: default;
                opacity: 0.75;
            }

            .card-name {
                flex: 0 0 auto;
                min-width: 0;
                max-width: 40%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .card-tag {
                flex: 0 0 auto;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .card.owned .card-tag {
                color: var(--pmd-gold);
            }

            /* One line, always: a window measures ONE row stride (doc 29 §3.6). */
            .card-detail {
                flex: 1;
                min-width: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .footer {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 6px;
            }

            .notice {
                flex: 1;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .money {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                white-space: nowrap;
            }
        `,
    ],
})
export class FriendAreasDialogComponent {
    static readonly dialogKey = FRIEND_AREAS_DIALOG;

    readonly dialogRef = injectDialogRef(FRIEND_AREAS_DIALOG);
    private readonly data = injectDialogData(FRIEND_AREAS_DIALOG);
    private readonly trans = inject(TranslationService);
    private readonly camps = inject(CampsService);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly till = inject(TownPaymentService);

    readonly mode: FriendAreasMode = this.data?.mode ?? 'shop';

    private readonly views = signal<readonly CampView[]>([]);
    /**
     * The shop's row order, fixed when the list first loads: wanted camps
     * first, then the ones not yet owned, cheapest first. Fixed so a camp
     * just bought stays under the cursor instead of jumping to the end.
     */
    private readonly order = signal<readonly FriendAreaSlug[]>([]);
    readonly money = signal(0);
    readonly busy = signal(false);
    private readonly message = signal<string | null>(null);

    readonly title = computed(() => this.t(`story.camp.list.title.${this.mode}`));

    readonly rows = computed<CampRow[]>(() => {
        const views = this.views();
        if (this.mode === 'visit') return views.filter(view => view.owned).map(view => this.visitRow(view));
        const order = this.order();
        return [...views]
            .sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug))
            .map(view => this.shopRow(view));
    });

    /** Everybody waiting for a home, by name — said once, above the list. */
    readonly waitingLine = computed(() => {
        const waiting = this.views().flatMap(view => view.waiting.map(entry => ({ entry, view })));
        if (waiting.length === 0) return null;
        const names = waiting
            .slice(0, 4)
            .map(({ entry, view }) => this.t('story.camp.list.waiting_one', { name: entry.species, camp: this.campName(view.slug) }))
            .join(', ');
        const more = waiting.length > 4 ? this.t('story.camp.list.waiting_more', { count: waiting.length - 4 }) : '';
        return this.t('story.camp.list.waiting', { names: names + more });
    });

    readonly intro = computed(() => this.t(`story.camp.list.intro.${this.mode}`));

    readonly notice = computed(() => this.message() ?? '');

    constructor() {
        void this.refresh();
    }

    t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private campName(slug: FriendAreaSlug): string {
        return this.t(friendAreaNameKey(slug));
    }

    private names(entries: readonly { species: string }[]): string {
        const shown = entries.slice(0, 3).map(entry => entry.species).join(', ');
        return entries.length > 3 ? `${shown} +${entries.length - 3}` : shown;
    }

    private shopRow(view: CampView): CampRow {
        const name = this.campName(view.slug);
        const tag = view.owned ? this.t('story.camp.list.owned') : this.t('story.camp.list.price', { price: view.price });
        const detail = view.waiting.length > 0
            ? this.t('story.camp.list.wanted', { names: this.names(view.waiting) })
            : view.owned
              ? this.t('story.camp.list.residents', { count: view.residents.length })
              : this.t('story.camp.list.nobody');
        return {
            slug: view.slug, name, tag, detail, owned: view.owned, refused: view.owned,
            aria: `${name}, ${tag}. ${detail}`,
        };
    }

    private visitRow(view: CampView): CampRow {
        const name = this.campName(view.slug);
        const tag = this.t('story.camp.list.residents', { count: view.residents.length });
        const detail = view.residents.length > 0 ? this.names(view.residents) : this.t('story.camp.list.empty_camp');
        return {
            slug: view.slug, name, tag, detail, owned: true, refused: false,
            aria: `${name}, ${tag}. ${detail}`,
        };
    }

    async choose(row: CampRow): Promise<void> {
        if (this.busy()) return;
        if (this.mode === 'visit') {
            this.dialogRef.close(row.slug);
            return;
        }
        if (row.owned) {
            this.message.set(this.t('story.camp.buy.already', { camp: row.name }));
            return;
        }
        const view = this.views().find(candidate => candidate.slug === row.slug);
        if (!view) return;
        this.busy.set(true);
        try {
            // A town price: the bag, then the Persian Bank. Short of both is
            // said before any prompt; a bank share is said IN the prompt,
            // so the one question covers the camp and where its Poké comes from.
            const quote = await this.till.quote(view.price);
            if (!quote.split) {
                this.message.set(this.t('story.camp.buy.short', { price: view.price }));
                return;
            }
            const bankLine = this.till.bankLine(quote);
            const ask = this.t('story.camp.buy.confirm', { camp: row.name, price: view.price });
            const agreed = await this.dialogs.confirm({
                title: row.name,
                body: bankLine ? `${ask} ${bankLine}` : ask,
                confirmLabel: this.t('story.camp.buy.yes'),
                cancelLabel: this.t('story.camp.buy.no'),
                defaultTo: 'cancel',
            });
            if (!agreed) return;
            const result = await this.camps.buy(row.slug, quote.split.bank);
            if (result === 'short') {
                this.message.set(this.t('story.camp.buy.short', { price: view.price }));
                return;
            }
            this.message.set(
                view.waiting.length > 0
                    ? this.t('story.camp.buy.done_waiting', { camp: row.name, names: this.names(view.waiting) })
                    : this.t('story.camp.buy.done', { camp: row.name }),
            );
            await this.refresh();
        } finally {
            this.busy.set(false);
        }
    }

    private async refresh(): Promise<void> {
        const [views, profile] = await Promise.all([this.camps.views(), this.save.getProfile()]);
        if (this.order().length === 0) {
            this.order.set([...views]
                .sort((a, b) => b.waiting.length - a.waiting.length || Number(a.owned) - Number(b.owned) || a.price - b.price)
                .map(view => view.slug));
        }
        this.views.set(views);
        this.money.set(profile.money);
    }
}

/** `FRIEND_AREAS_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideFriendAreasDialog(): Provider {
    return provideDialog(FriendAreasDialogComponent);
}
