import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';

/**
 * Kangaskhan Storage (doc 08 §4): inspect the recruited roster and the item
 * bag. Item deposit/withdraw splits arrive with the doc 06 item expansion —
 * today the bag IS the carried inventory.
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
                        {{ member.species }} <small>Lv {{ member.level }}</small>
                        @if (member.isBossRecruit) {
                        <span class="badge" title="Legendary recruit">★</span>
                        }
                    </span>
                    <span class="detail">{{ member.moves.join(' · ') || '—' }}</span>
                    <span class="slot">{{ slotLabel(member.partySlot) }}</span>
                </li>
                } @empty {
                <li class="row">No Pokémon in storage yet — recruit some in dungeons!</li>
                }
            </ul>
            } @else {
            <ul class="rows">
                @for (row of bag(); track row.itemId) {
                <li class="row">
                    <span class="name">{{ row.name }}</span>
                    <span class="detail">×{{ row.qty }}</span>
                </li>
                } @empty {
                <li class="row">The item vault is empty.</li>
                }
            </ul>
            }
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 440px;
                max-height: 70vh;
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
            }

            .row {
                display: grid;
                grid-template-columns: 1fr auto;
                grid-template-areas: 'name slot' 'detail slot';
                gap: 0 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .name {
                grid-area: name;
            }

            .detail {
                grid-area: detail;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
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

    protected readonly tab = signal<'pokemon' | 'items'>('pokemon');
    protected readonly roster = signal<PmdRosterEntry[]>([]);
    protected readonly bag = signal<{ itemId: string; name: string; qty: number }[]>([]);

    constructor() {
        void this.refresh();
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'Leader';
        if (slot > 0) return `Party ${slot}`;
        return 'Storage';
    }

    private async refresh(): Promise<void> {
        this.roster.set(await this.save.getRoster());
        const bag = await this.save.getBag();
        this.bag.set(
            bag.map(entry => ({
                itemId: entry.itemId,
                name: ITEM_CONFIGS[entry.itemId]?.name ?? entry.itemId,
                qty: entry.qty,
            })),
        );
    }
}
