import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { rankProgress } from '../../../lib/dungeon/progression';
import type { RankProgress } from '../../../lib/dungeon/progression';
import { getItemDef } from '../../../config/item-registry';
// Direct file import: the turn-system barrel pulls Phaser into jsdom suites
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';

/**
 * Team management (doc 08 §5): choose the leader + up to 2 party members
 * from the roster. Party editing is only allowed here, in the hub.
 */
@Component({
    selector: 'app-team-management-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Team management">
            <h2 class="title">Team</h2>
            @if (rank(); as r) {
            <p class="rank-card" role="status">
                {{ r.tier.badge }} {{ r.tier.name }} Rank
                @if (r.nextTier) {
                <span class="rank-progress">
                    · {{ r.rpIntoTier }} RP — {{ r.rpForNextTier }} RP for {{ r.nextTier.name }}
                </span>
                }
            </p>
            }
            <p class="hint">Leader + up to 2 members enter dungeons together.</p>
            <ul class="roster-list">
                @for (member of roster(); track member.id) {
                <li class="member" [class.leader]="member.partySlot === 0">
                    <span class="slot" aria-hidden="true">
                        {{ slotLabel(member.partySlot) }}
                    </span>
                    <span class="name">
                        @if (member.shiny) {✨ } {{ member.species }} <small>Lv {{ member.level }}</small>
                        @if (member.heldItem; as held) {
                        <small class="held">holds {{ itemName(held) }}</small>
                        }
                    </span>
                    <span class="stats">{{ statLine(member) }}</span>
                    <span class="moves">{{ member.moves.join(' · ') || '—' }}</span>
                    @if (givingTo() === member.id) {
                    <span class="give-picker">
                        @for (entry of bagHeldItems(); track entry.itemId) {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Give ' + entry.name + ' to ' + member.species"
                            (click)="give(member, entry.itemId)">
                            {{ entry.name }} ×{{ entry.qty }}
                        </button>
                        } @empty {
                        <span class="empty-hint">No held items in the bag.</span>
                        }
                        <button type="button" class="action" (click)="givingTo.set(null)">
                            Cancel
                        </button>
                    </span>
                    }
                    <span class="actions">
                        @if (member.partySlot !== 0) {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Make ' + member.species + ' the leader'"
                            (click)="makeLeader(member)">
                            Lead
                        </button>
                        } @if (member.partySlot === -1) {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Add ' + member.species + ' to the party'"
                            (click)="toParty(member)">
                            Join
                        </button>
                        } @if (member.partySlot > 0) {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Send ' + member.species + ' to storage'"
                            (click)="toStorage(member)">
                            Rest
                        </button>
                        } @if (member.heldItem) {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Take ' + itemName(member.heldItem) + ' from ' + member.species"
                            (click)="take(member)">
                            Take
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Give a held item to ' + member.species"
                            (click)="givingTo.set(member.id)">
                            Give
                        </button>
                        }
                    </span>
                </li>
                } @empty {
                <li class="member">No Pokémon recruited yet.</li>
                }
            </ul>
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 480px;
                max-height: calc(70vh * var(--ui-dialog-zoom-inv, 0.3333));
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
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .rank-card {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: #ffd54f;
            }

            .rank-progress {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .hint {
                margin: 0 0 10px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .roster-list {
                list-style: none;
                margin: 0;
                padding: 0;
                overflow-y: auto;
            }

            .member {
                display: grid;
                grid-template-columns: 3.5em 1fr auto;
                grid-template-areas: 'slot name actions' 'slot stats actions' 'slot moves actions' 'picker picker picker';
                gap: 0 8px;
                align-items: center;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .member.leader {
                border-color: #ffd54f;
            }

            .slot {
                grid-area: slot;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .name {
                grid-area: name;
            }

            .stats {
                grid-area: stats;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #9fe8a8;
            }

            .moves {
                grid-area: moves;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .held {
                color: #ffd54f;
                margin-left: 6px;
            }

            .give-picker {
                grid-area: picker;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                padding-top: 6px;
                align-items: center;
            }

            .empty-hint {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .actions {
                grid-area: actions;
                display: flex;
                gap: 4px;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
                cursor: pointer;
            }

            .action:hover {
                background: rgba(255, 255, 255, 0.25);
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffab91;
            }
        `,
    ],
})
export class TeamManagementDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    protected readonly roster = signal<PmdRosterEntry[]>([]);
    protected readonly notice = signal('');
    protected readonly rank = signal<RankProgress | null>(null);
    protected readonly givingTo = signal<string | null>(null);
    protected readonly bagHeldItems = signal<{ itemId: string; name: string; qty: number }[]>([]);

    constructor() {
        void this.refresh();
        void this.save.getProfile().then(p => this.rank.set(rankProgress(p.rankPoints)));
    }

    /**
     * Battle stats for the roster card (doc 08 §5): derived from species +
     * level exactly like dungeon entry does, plus held-item bonuses — the
     * numbers this member actually fights with.
     */
    protected statLine(member: PmdRosterEntry): string {
        const s = createEntityStats(member.species, member.level);
        const held = getItemDef(member.heldItem ?? '')?.held;
        const atk = s.atk + (held?.atk ?? 0);
        const def = s.def + (held?.def ?? 0);
        const spAtk = s.spAtk + (held?.spAtk ?? 0);
        const spDef = s.spDef + (held?.spDef ?? 0);
        return `HP ${s.maxHp} · ATK ${atk} · DEF ${def} · SP.A ${spAtk} · SP.D ${spDef} · SPE ${s.speed}`;
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'LEAD';
        if (slot > 0) return `P${slot}`;
        return 'REST';
    }

    protected async makeLeader(member: PmdRosterEntry): Promise<void> {
        await this.save.setLeader(member.id);
        this.notice.set(`${member.species} is now the leader.`);
        await this.refresh();
    }

    protected async toParty(member: PmdRosterEntry): Promise<void> {
        const ok = await this.save.moveToParty(member.id);
        this.notice.set(ok ? `${member.species} joined the party.` : 'The party is full (leader + 1).');
        await this.refresh();
    }

    protected async toStorage(member: PmdRosterEntry): Promise<void> {
        await this.save.moveToStorage(member.id);
        this.notice.set(`${member.species} is resting in storage.`);
        await this.refresh();
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    /** Give a held item from the bag (swapping any current one back in). */
    protected async give(member: PmdRosterEntry, itemId: string): Promise<void> {
        const taken = await this.save.removeFromBag(itemId, 1);
        if (!taken) {
            this.notice.set('That item is no longer in the bag.');
            this.givingTo.set(null);
            await this.refresh();
            return;
        }
        if (member.heldItem) {
            await this.save.addToBag(member.heldItem, 1);
        }
        await this.save.updateRosterEntry(member.id, { heldItem: itemId });
        this.notice.set(`${member.species} is now holding the ${this.itemName(itemId)}.`);
        this.givingTo.set(null);
        await this.refresh();
    }

    protected async take(member: PmdRosterEntry): Promise<void> {
        if (!member.heldItem) return;
        await this.save.addToBag(member.heldItem, 1);
        await this.save.updateRosterEntry(member.id, { heldItem: null });
        this.notice.set(`Took the ${this.itemName(member.heldItem)} back.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const roster = await this.save.getRoster();
        this.roster.set(
            [...roster].sort((a, b) => {
                const rank = (slot: number) => (slot === 0 ? 0 : slot > 0 ? slot : 99);
                return rank(a.partySlot) - rank(b.partySlot);
            }),
        );
        const bag = await this.save.getBag();
        this.bagHeldItems.set(
            bag
                .filter(e => e.qty > 0 && getItemDef(e.itemId)?.category === 'held')
                .map(e => ({ itemId: e.itemId, name: this.itemName(e.itemId), qty: e.qty })),
        );
    }
}
