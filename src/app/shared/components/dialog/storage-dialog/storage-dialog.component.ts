import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { describeItem } from '../../../config/item-registry';

/**
 * Kangaskhan Storage (doc 08 §4): move items bag ⇄ storage. Storage
 * capacity reads from the team rank tier (doc 04); the bag's slot cap
 * applies on withdraw. Over-cap deliveries (run loot banked past the cap)
 * sit in a locked bin — withdraw-only until space frees up.
 *
 * Pokémon management deliberately lives ONLY in the Chansey team dialog —
 * this used to duplicate the roster list (removed 2026-07-21).
 */
@Component({
    selector: 'app-storage-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <!-- The vault region owns the dialog's scroll (scroll="child"); the
             bag stays a pinned compact strip with its own bounded scroll —
             disjoint regions, never one scrollbar nested in another. -->
        <app-pmd-dialog-frame label="Kangaskhan Storage" scroll="child">
            <h2 class="title" pmdDialogHeader>Kangaskhan Storage</h2>

            <h3 class="section">Your bag</h3>
            <ul class="rows bag">
                @for (row of bag(); track row.itemId) {
                <li class="row inline">
                    <span class="name" (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                    <span class="detail">×{{ row.qty }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="'Deposit one ' + row.name"
                        (mouseenter)="hovered.set(row.itemId)"
                        (focus)="hovered.set(row.itemId)"
                        (click)="deposit(row.itemId)">
                        Deposit
                    </button>
                </li>
                } @empty {
                <li class="row">Your bag is empty.</li>
                }
            </ul>

            <h3 class="section">In storage <span class="usage">{{ used() }}/{{ cap() }}</span></h3>
            <div class="vault-scroll">
            <ul class="rows vault">
                @for (row of storage(); track row.itemId) {
                <li class="row inline">
                    <span class="name" (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                    <span class="detail">×{{ row.qty }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="'Withdraw one ' + row.name"
                        (mouseenter)="hovered.set(row.itemId)"
                        (focus)="hovered.set(row.itemId)"
                        (click)="withdraw(row.itemId)">
                        Withdraw
                    </button>
                </li>
                } @empty {
                <li class="row">The item vault is empty.</li>
                }
            </ul>

            @if (locked().length > 0) {
            <h3 class="section locked-head">
                🔒 Locked away <span class="usage">{{ lockedCount() }}</span>
            </h3>
            <p class="locked-hint">
                Over-cap deliveries from expeditions. Withdraw them, or free vault space and
                they'll move in on their own.
            </p>
            <ul class="rows">
                @for (row of locked(); track row.itemId) {
                <li class="row inline lockedrow">
                    <span class="name" (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                    <span class="detail">×{{ row.lockedQty }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="'Withdraw one locked ' + row.name"
                        (mouseenter)="hovered.set(row.itemId)"
                        (focus)="hovered.set(row.itemId)"
                        (click)="withdrawLocked(row.itemId)">
                        Withdraw
                    </button>
                </li>
                }
            </ul>
            }
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <div class="info" role="note" pmdDialogFooter>{{ infoText() }}</div>
            <button type="button" class="pmd-button close" pmdDialogFooter (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* No max-height of its own — the frame's 92dvh cap is the only
               one. The 80dvh that used to be here was 12dvh of screen this
               dialog refused on a viewport it was already losing rows on. */
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* The body's two lists SHARE what the body has, one part to the
               bag and two to the vault, instead of the bag taking a fixed
               64-128px strip off the top and the vault living on the
               remainder. That remainder was 36 authored px on a 1080p
               desktop — one row — and zero on a landscape phone.
               flex-basis: 0 on both is what makes the split a ratio
               rather than a race between two lists' content heights. */
            .rows.bag {
                flex: 1 1 0;
                min-height: calc(26px * var(--ui-font-scale, 1));
                max-height: calc(128px * var(--ui-font-scale, 1));
                overflow-y: auto;
            }

            /* The dialog's scroll owner (scroll="child" on the frame):
               vault + locked bin scroll together; bag strip, section
               headers, notice and footer stay pinned. Twice the bag's share
               — this is the list the station is for. */
            .vault-scroll {
                flex: 2 1 0;
                min-height: calc(52px * var(--ui-font-scale, 1));
                overflow-y: auto;
            }

            .usage {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .section {
                margin: 6px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .locked-head {
                color: var(--pmd-gold-bright);
                opacity: 1;
            }

            .locked-hint {
                margin: 0 0 4px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .action {
                grid-area: slot;
                align-self: center;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
            }

            .row {
                display: grid;
                grid-template-columns: 1fr auto;
                grid-template-areas: 'name slot';
                gap: 0 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 4px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            /* Item rows fit on one line: name · ×qty · action button. */
            .row.inline {
                grid-template-columns: 1fr auto auto;
                grid-template-areas: 'name detail slot';
                align-items: center;
            }

            .row.lockedrow {
                border-color: rgba(255, 215, 0, 0.35);
                background: rgba(255, 215, 0, 0.06);
            }

            .name {
                grid-area: name;
            }

            .detail {
                grid-area: detail;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            /* Two lines reserved, not three, and the reservation YIELDS.
               This pane is what the ticket calls out: it held a hard
               three-line block from the moment the dialog opened, whether
               or not anything was hovered, and on a landscape phone that
               block plus the Leave button was a 91px footer over a 122px
               body with a vault showing zero rows.

               Why a reservation at all: the text swaps on hover, and a pane
               that sized to each description would resize the lists above
               it on every mouse move. Two lines covers the item
               descriptions measured at this width; a longer one clips as
               the third line always did. flex: 0 1 auto is the yield —
               when the frame is short the pane shrinks to one line rather
               than taking it out of the vault. */
            .info {
                flex: 0 1 auto;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1) + 6px);
                min-height: calc(1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
                margin-top: 8px;
                padding-top: 4px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.85;
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
                padding: 4px 14px;
            }
        `,
    ],
})
export class StorageDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    protected readonly bag = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly storage = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly locked = signal<{ itemId: string; name: string; lockedQty: number }[]>([]);
    protected readonly used = signal(0);
    protected readonly cap = signal(0);
    protected readonly notice = signal('');
    protected readonly hovered = signal<string | null>(null);

    protected readonly lockedCount = computed(() =>
        this.locked().reduce((sum, row) => sum + row.lockedQty, 0),
    );

    protected readonly infoText = computed(() => {
        const key = this.hovered();
        if (!key) return 'Hover an item for details.';
        return describeItem(key);
    });

    constructor() {
        void this.refresh();
    }

    protected async deposit(itemId: string): Promise<void> {
        const moved = await this.save.depositToStorage(itemId, 1);
        this.notice.set(
            moved
                ? `Stored 1 ${this.itemName(itemId)}.`
                : 'Kangaskhan: “The vault is full, dear! Rank up for more room.”',
        );
        if (moved) this.sync.markDirty();
        await this.refresh();
    }

    protected async withdraw(itemId: string): Promise<void> {
        const moved = await this.save.withdrawFromStorage(itemId, 1);
        this.notice.set(
            moved
                ? `Took back 1 ${this.itemName(itemId)}.`
                : 'Kangaskhan: “Your bag has no free slot for that, dear!”',
        );
        if (moved) this.sync.markDirty();
        await this.refresh();
    }

    protected async withdrawLocked(itemId: string): Promise<void> {
        const moved = await this.save.withdrawLockedFromStorage(itemId, 1);
        this.notice.set(
            moved
                ? `Claimed 1 ${this.itemName(itemId)} from the locked deliveries.`
                : 'Kangaskhan: “Your bag has no free slot for that, dear!”',
        );
        if (moved) this.sync.markDirty();
        await this.refresh();
    }

    private itemName(itemId: string): string {
        return ITEM_CONFIGS[itemId]?.name ?? itemId;
    }

    private async refresh(): Promise<void> {
        // Rebalance the locked bin first: pre-v1 over-cap saves demote their
        // excess, and freed vault space promotes waiting deliveries.
        await this.save.normalizeStorageOverflow();
        const toRow = (entry: { itemId: string; qty: number }) => ({
            itemId: entry.itemId,
            name: this.itemName(entry.itemId),
            qty: entry.qty,
        });
        this.bag.set((await this.save.getBag()).map(toRow));
        const stored = await this.save.getStorage();
        this.storage.set(stored.filter(s => s.qty > 0).map(toRow));
        this.locked.set(
            stored
                .filter(s => s.lockedQty > 0)
                .map(s => ({
                    itemId: s.itemId,
                    name: this.itemName(s.itemId),
                    lockedQty: s.lockedQty,
                })),
        );
        const usage = await this.save.getStorageUsage();
        this.used.set(usage.used);
        this.cap.set(usage.cap);
    }
}
