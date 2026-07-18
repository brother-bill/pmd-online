import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { getPMDSpecies } from '../../../lib/pokemon-data';

/**
 * Kangaskhan Storage (doc 08 §4): inspect the recruited roster, and move
 * items bag ⇄ storage. Storage capacity reads from the team rank tier
 * (doc 04); the bag's slot cap applies on withdraw.
 */
@Component({
    selector: 'app-storage-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Kangaskhan Storage">
            <h2 class="title">Kangaskhan Storage</h2>
            <div class="tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === 'pokemon'"
                    [class.active]="tab() === 'pokemon'"
                    (click)="tab.set('pokemon')">
                    Pokémon
                </button>
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === 'items'"
                    [class.active]="tab() === 'items'"
                    (click)="tab.set('items')">
                    Items
                </button>
            </div>

            @if (tab() === 'pokemon') {
            <ul class="rows">
                @for (member of roster(); track member.id) {
                <li class="row">
                    <span class="name">
                        @if (member.shiny) {✨ } {{ member.species }} <small>Lv {{ member.level }}</small>
                        @if (member.isBossRecruit) {
                        <span class="badge" title="Legendary recruit">★</span>
                        }
                    </span>
                    <span class="detail">{{ member.moves.join(' · ') || '—' }}</span>
                    <span class="ability">{{ abilityName(member.species) }}</span>
                    <span class="slot">{{ slotLabel(member.partySlot) }}</span>
                </li>
                } @empty {
                <li class="row">No Pokémon in storage yet — recruit some in dungeons!</li>
                }
            </ul>
            } @else {
            <h3 class="section">Your bag</h3>
            <ul class="rows bag">
                @for (row of bag(); track row.itemId) {
                <li class="row inline">
                    <span class="name">{{ row.name }}</span>
                    <span class="detail">×{{ row.qty }}</span>
                    <button
                        type="button"
                        class="action"
                        [attr.aria-label]="'Deposit one ' + row.name"
                        (click)="deposit(row.itemId)">
                        Deposit
                    </button>
                </li>
                } @empty {
                <li class="row">Your bag is empty.</li>
                }
            </ul>
            <h3 class="section">In storage <span class="usage">{{ used() }}/{{ cap() }}</span></h3>
            <ul class="rows vault">
                @for (row of storage(); track row.itemId) {
                <li class="row inline">
                    <span class="name">{{ row.name }}</span>
                    <span class="detail">×{{ row.qty }}</span>
                    <button
                        type="button"
                        class="action"
                        [attr.aria-label]="'Withdraw one ' + row.name"
                        (click)="withdraw(row.itemId)">
                        Withdraw
                    </button>
                </li>
                } @empty {
                <li class="row">The item vault is empty.</li>
                }
            </ul>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            } }
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 440px;
                /* Fixed (not max-) height: pokemon/items tabs hold one frame size */
                height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
                display: flex;
                flex-direction: column;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                padding: 4px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                overflow-y: auto;
                min-height: 0;
            }

            /* Bag stays a compact strip (~4 rows); the vault gets the rest
               of the panel — but never squeezes the bag below two rows
               (a full vault used to crush an empty bag to a sliver). */
            .rows.bag {
                flex: 0 1 auto;
                max-height: 128px;
                min-height: 64px;
            }

            .rows.vault {
                flex: 1 1 auto;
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

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .action {
                grid-area: slot;
                align-self: center;
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
                cursor: pointer;
            }

            .row {
                display: grid;
                grid-template-columns: 1fr auto;
                grid-template-areas: 'name slot' 'detail slot' 'ability slot';
                gap: 0 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            /* Item rows fit on one line: name · ×qty · action button. */
            .row.inline {
                grid-template-columns: 1fr auto auto;
                grid-template-areas: 'name detail slot';
                align-items: center;
            }

            .name {
                grid-area: name;
            }

            .detail {
                grid-area: detail;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .ability {
                grid-area: ability;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #ffd54f;
                opacity: 0.85;
            }

            .slot {
                grid-area: slot;
                align-self: center;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .badge {
                color: #ffd54f;
            }

            .action.close {
                margin-top: 10px;
                align-self: flex-end;
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 4px 14px;
                cursor: pointer;
            }
        `,
    ],
})
export class StorageDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    protected readonly tab = signal<'pokemon' | 'items'>('pokemon');
    protected readonly roster = signal<PmdRosterEntry[]>([]);
    protected readonly bag = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly storage = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly used = signal(0);
    protected readonly cap = signal(0);
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'Leader';
        if (slot > 0) return `Party ${slot}`;
        return 'Storage';
    }

    /** Primary (slot-0) ability name for the stored species, e.g. "Static". */
    protected abilityName(species: string): string {
        const name = getPMDSpecies(species)?.abilities['0'];
        return name ? `⭑ ${name}` : '';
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

    private itemName(itemId: string): string {
        return ITEM_CONFIGS[itemId]?.name ?? itemId;
    }

    private async refresh(): Promise<void> {
        this.roster.set(await this.save.getRoster());
        const toRow = (entry: { itemId: string; qty: number }) => ({
            itemId: entry.itemId,
            name: this.itemName(entry.itemId),
            qty: entry.qty,
        });
        this.bag.set((await this.save.getBag()).map(toRow));
        this.storage.set((await this.save.getStorage()).map(toRow));
        const usage = await this.save.getStorageUsage();
        this.used.set(usage.used);
        this.cap.set(usage.cap);
    }
}
