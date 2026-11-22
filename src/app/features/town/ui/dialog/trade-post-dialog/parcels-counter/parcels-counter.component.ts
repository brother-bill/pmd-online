import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injectable,
    inject,
    signal,
} from '@angular/core';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Parcel } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../../core/services/dialog/dialog.service';
import { AutoScrollOverflowDirective } from '../../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TradePostStore } from '../trade-post-store';
import type { CounterLoader, VaultPick } from '../trade-post-store';
import { parcelStatusLabel, pickLabel, sideLabel } from '../trade-post-labels';

/** An inbox/outbox row, with the side it came from carried alongside. */
interface ParcelView {
    parcel: Parcel;
    direction: 'incoming' | 'outgoing';
    /** The other team's player id — parcels are addressed by id, never free text. */
    counterparty: number;
}

/**
 * What the Parcels desk keeps between visits to its tab: the inbox and
 * outbox (shown until the refresh lands) and the half-written parcel. The
 * shell provides it.
 */
@Injectable()
export class ParcelsCounterState {
    readonly parcels = signal<ParcelView[]>([]);
    readonly parcelRowKey = signal<string | null>(null);
    readonly recipientId = signal(0);
}

/**
 * The Parcels desk (doc 24 §6): parcels in and out, and a one-sided parcel
 * composed from a vault good. Its rows carry two controls (Accept and
 * Decline), which doc 29 §7a sends to the Aria grid rather than to a cursor
 * list, so it is not windowed yet and keeps the frame's body scroll.
 */
@Component({
    selector: 'app-trade-post-parcels-counter',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, AutoScrollOverflowDirective],
    template: `
        <ul class="rows">
            @for (view of parcels(); track view.parcel.id) {
            <li class="row">
                <span class="good" appAutoScrollLine>{{ parcelLabel(view) }}</span>
                <span class="detail" appAutoScrollLine>
                    {{
                        view.direction === 'incoming'
                            ? t('story.market.parcels.from', { player: view.counterparty })
                            : t('story.market.parcels.to', { player: view.counterparty })
                    }}
                    · {{ parcelStatusLabel(view.parcel.status) }}
                </span>
                @if (view.parcel.status === 'pending') {
                <span class="row-actions">
                    @if (view.direction === 'incoming') {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="frozen()"
                        (click)="acceptParcel(view.parcel)">
                        {{ t('story.market.parcels.accept') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="declineParcel(view.parcel)">
                        {{ t('story.market.parcels.decline') }}
                    </button>
                    } @else {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        (click)="cancelParcel(view.parcel)">
                        {{ t('story.market.parcels.cancel') }}
                    </button>
                    }
                </span>
                }
            </li>
            } @empty {
            <li class="row">{{ t('story.market.empty.parcels') }}</li>
            }
        </ul>
        <h3 class="section">{{ t('story.market.parcels.compose') }}</h3>
        <ul class="rows">
            @for (row of vaultPicks(); track row.key) {
            <li class="row" [class.selected]="parcelRowKey() === row.key">
                <span class="good" appAutoScrollLine>{{ pickLabel(row) }}</span>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="frozen()"
                    [attr.aria-pressed]="parcelRowKey() === row.key"
                    (click)="parcelRowKey.set(row.key)">
                    {{ t('story.market.list.pick') }}
                </button>
            </li>
            } @empty {
            <li class="row">{{ t('story.market.empty.vault') }}</li>
            }
        </ul>
        @if (parcelRowKey()) {
        <div class="price-form">
            <label class="control" for="post-player">
                <span>{{ t('story.market.parcels.player.label') }}</span>
            </label>
            <input
                id="post-player"
                type="number"
                inputmode="numeric"
                min="1"
                [value]="recipientId() || ''"
                aria-describedby="post-player-hint"
                (input)="setRecipientId($event)" />
            <p id="post-player-hint" class="hint">
                {{ t('story.market.parcels.player.hint') }}
            </p>
            <button
                type="button"
                libGameBtn variant="secondary" class="action"
                [disabled]="recipientId() <= 0 || frozen()"
                (click)="compose()">
                {{ t('story.market.parcels.send') }}
            </button>
        </div>
        }
    `,
    styleUrl: '../trade-post-counter.scss',
    styles: [
        `
            .row-actions {
                display: flex;
                gap: 6px;
            }
        `,
    ],
})
export class ParcelsCounterComponent {
    protected readonly store = inject(TradePostStore);
    private readonly dialogService = inject(DialogService);
    private readonly state = inject(ParcelsCounterState);
    private readonly market = this.store.market;

    protected readonly frozen = this.store.frozen;
    protected readonly vaultPicks = this.store.vaultPicks;
    protected readonly parcels = this.state.parcels;
    protected readonly parcelRowKey = this.state.parcelRowKey;
    protected readonly recipientId = this.state.recipientId;

    private readonly load: CounterLoader = async current => {
        const [list, vault] = await Promise.all([this.market.parcels(), this.market.vault()]);
        if (!current()) return false;
        this.parcels.set([
            ...list.data.inbox.map(
                (parcel): ParcelView => ({
                    parcel,
                    direction: 'incoming',
                    counterparty: parcel.fromId,
                }),
            ),
            ...list.data.outbox.map(
                (parcel): ParcelView => ({
                    parcel,
                    direction: 'outgoing',
                    counterparty: parcel.toId,
                }),
            ),
        ]);
        this.store.applyVault(vault.data);
        this.store.source.set(list.source === 'server' ? vault.source : list.source);
        return true;
    };

    constructor() {
        this.store.scroll.set('body');
        void this.store.attach(this.load);
        inject(DestroyRef).onDestroy(() => this.store.detach(this.load));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    protected pickLabel(row: VaultPick): string {
        return pickLabel(this.store.labels, row);
    }

    protected parcelLabel(view: ParcelView): string {
        const side = view.direction === 'incoming' ? view.parcel.offer : view.parcel.ask;
        return sideLabel(this.store.labels, side);
    }

    protected parcelStatusLabel(status: string): string {
        return parcelStatusLabel(this.store.labels, status);
    }

    protected setRecipientId(event: Event): void {
        this.recipientId.set(Math.floor(Number((event.target as HTMLInputElement).value) || 0));
    }

    protected async compose(): Promise<void> {
        const row = this.vaultPicks().find(pick => pick.key === this.parcelRowKey());
        const toUserId = this.recipientId();
        if (!row || toUserId <= 0) return;
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.market.parcels.confirm.title'),
            body: this.t('story.market.parcels.confirm.body', {
                good: this.pickLabel(row),
                player: toUserId,
            }),
            confirmLabel: this.t('story.market.parcels.send'),
            cancelLabel: this.t('story.market.action.dismiss'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        // A one-sided parcel: the ask is empty, so this is a gift rather than
        // a swap. The contract carries both sides; the counter offers the one
        // the old Post offered, and nothing here can name a save row either way.
        const sent = await this.market.compose({
            toUserId,
            offer:
                row.kind === 'item'
                    ? {
                          items: [
                              {
                                  itemId: row.itemId,
                                  qty: Math.min(row.qty, MARKET_CONFIG.maxListingQty),
                              },
                          ],
                          pokemonIds: [],
                          poke: 0,
                      }
                    : { items: [], pokemonIds: [row.pokemonId], poke: 0 },
            ask: { items: [], pokemonIds: [], poke: 0 },
        });
        this.store.notice.set(
            sent
                ? this.t('story.market.parcels.ok')
                : this.store.failLine('story.market.parcels.fail'),
        );
        this.parcelRowKey.set(null);
        await this.store.reload(true);
    }

    protected async acceptParcel(parcel: Parcel): Promise<void> {
        const accepted = await this.market.acceptParcel(parcel.id);
        this.store.notice.set(
            accepted
                ? this.t('story.market.parcels.accepted')
                : this.store.failLine('story.market.parcels.fail'),
        );
        await this.store.reload(true);
    }

    protected async declineParcel(parcel: Parcel): Promise<void> {
        const declined = await this.market.declineParcel(parcel.id);
        this.store.notice.set(
            declined
                ? this.t('story.market.parcels.declined')
                : this.store.failLine('story.market.parcels.fail'),
        );
        await this.store.reload(true);
    }

    protected async cancelParcel(parcel: Parcel): Promise<void> {
        const cancelled = await this.market.cancelParcel(parcel.id);
        this.store.notice.set(
            cancelled
                ? this.t('story.market.parcels.cancelled')
                : this.store.failLine('story.market.parcels.fail'),
        );
        await this.store.reload(true);
    }
}
