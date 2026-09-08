import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { DungeonDef } from '../../../config/dungeon-registry';
import {
    DUNGEON_REGISTRY,
    dungeonLevel,
    rankBand,
} from '../../../config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_ID, PIT_NAME } from '../../../config/pit-config';
import { RAID_FLOORS, RAID_ID } from '../../../config/raid-config';
import { RaidScheduleService } from '../../../../core/services/raid/raid-schedule.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import type { Mission } from '@singularity/pmd-contracts';

interface DungeonRow {
    def: DungeonDef;
    unlocked: boolean;
    cleared: boolean;
    recommendedLevel: number;
    band: string;
    /** Accepted missions targeting this dungeon (doc 08 §1 markers). */
    missionCount: number;
}

/**
 * Dungeon-select list (doc 02 DoD + doc 08 §1): unlocked dungeons with
 * recommended level, rank band, boss silhouette (revealed after first
 * clear), and active-mission markers; locked entries greyed. Selecting a
 * dungeon opens the party-confirmation panel (current party, bag summary)
 * before entering. Closes with the chosen DungeonDef (or undefined).
 */
@Component({
    selector: 'app-dungeon-select-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <!-- Both branches live inside @if/@else, so the confirm-actions row
             cannot reach the footer slot (projection only sees top-level
             nodes) — it stays in the body flow, as before. -->
        <!-- List mode: .dungeon-list owns the scroll (title/pit/raid rows stay
             pinned). Confirm mode has no child scroller, so the body owns it. -->
        <app-pmd-dialog-frame
            role="dialog"
            aria-label="Choose a dungeon"
            [scroll]="confirming() ? 'body' : 'child'">
            @if (!confirming()) {
            <h2 class="title">Dungeon Gate</h2>
            @if (pitUnlocked()) {
            <button type="button" class="dungeon-row pit-row" (click)="enterPit()">
                <span class="index">∞</span>
                <span class="name">
                    {{ pitName }}
                    <small class="boss">Endless · everyone starts at Lv 5 · shiny trials every
                        {{ pitBossInterval }}F</small>
                </span>
                <span class="meta"><span class="band">Special</span></span>
            </button>
            }
            @if (raidUnlocked()) {
            <button type="button" class="dungeon-row raid-row" (click)="enterRaid()">
                <span class="index">✨</span>
                <span class="name">
                    {{ raidName() }}
                    <small class="boss">
                        Weekly raid · {{ raidFloors }}F · shiny legendary
                        @if (raidClaimed()) { · already claimed this week } @else { · unclaimed }
                    </small>
                </span>
                <span class="meta"
                    ><span class="band">{{ raidClaimed() ? 'Help out' : 'Raid' }}</span></span
                >
            </button>
            }
            <ul class="dungeon-list">
                @for (row of rows(); track row.def.id) {
                <li>
                    <button
                        type="button"
                        class="dungeon-row"
                        [class.locked]="!row.unlocked"
                        [disabled]="!row.unlocked"
                        (click)="choose(row)">
                        <span class="index">{{ row.def.index }}</span>
                        <span class="name">
                            {{ row.unlocked ? row.def.displayName : '???' }}
                            <small class="boss" [class.hidden-boss]="!row.cleared">
                                {{ row.unlocked ? bossLabel(row) : '' }}
                            </small>
                        </span>
                        <span class="meta">
                            @if (row.unlocked) {
                            @if (row.missionCount > 0) {
                            <span
                                class="missions"
                                [title]="row.missionCount + ' accepted mission(s) here'">
                                📋{{ row.missionCount }}
                            </span>
                            }
                            <span class="band">{{ row.band }}</span>
                            <span class="level">Lv ~{{ row.recommendedLevel }}</span>
                            @if (row.cleared) {
                            <span class="cleared" title="Cleared">★</span>
                            } } @else {
                            <span class="band">Locked</span>
                            }
                        </span>
                    </button>
                </li>
                }
            </ul>
            } @else {
            <!-- Party confirmation panel (doc 08 §1): party + bag, then enter -->
            <h2 class="title">{{ confirming()!.def.displayName }}</h2>
            <p class="confirm-meta">
                {{ confirming()!.band }} band · Lv ~{{ confirming()!.recommendedLevel }} ·
                {{ confirming()!.def.floors }} floors + boss
            </p>
            <h3 class="section">{{ onlineParty() ? 'Entering together' : 'Your party' }}</h3>
            <ul class="rows">
                @if (onlineParty()) {
                <!-- Online expedition: the REAL entrants — you + connected
                     players. Partners/allies sit out of multiplayer runs. -->
                @for (entrant of onlineEntrants(); track entrant.id) {
                <li class="row">
                    <span>
                        {{ entrant.species }}
                        <small>Lv {{ entrant.level }}</small>
                        @if (entrant.name) { <small>· {{ entrant.name }}</small> }
                    </span>
                    <span class="slot">{{ entrant.slot }}</span>
                </li>
                }
                <li class="row note">Partners stay home during online expeditions.</li>
                } @else { @for (member of party(); track member.id) {
                <li class="row">
                    <span>{{ member.species }} <small>Lv {{ member.level }}</small></span>
                    <span class="slot">{{ member.partySlot === 0 ? 'Leader' : 'Ally' }}</span>
                </li>
                } @empty {
                <li class="row">No party — complete the quiz first!</li>
                } }
            </ul>
            <h3 class="section">Bag</h3>
            <p class="confirm-meta">{{ bagSummary() }}</p>
            <div class="confirm-actions">
                <button type="button" class="pmd-button action" (click)="confirming.set(null)">
                    Back
                </button>
                <button type="button" class="pmd-button action enter" (click)="enter()">
                    Enter!
                </button>
            </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .dungeon-list {
                list-style: none;
                margin: 0;
                padding: 0;
                /* Title/banner live in the same @if branch (projection
                   can't lift them to the header slot), so the LIST owns
                   the scroll and they stay pinned — declared to the frame
                   via scroll="child" in list mode */
                flex: 1;
                min-height: 0;
                overflow-y: auto;
            }

            .dungeon-row {
                width: 100%;
                display: flex;
                align-items: center;
                gap: 10px;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 6px 10px;
                margin-bottom: 4px;
                cursor: pointer;
                text-align: left;
            }

            .dungeon-row:hover:not(:disabled) {
                background: rgba(255, 255, 255, 0.2);
            }

            .dungeon-row.locked {
                opacity: 0.45;
                cursor: not-allowed;
            }

            .index {
                width: 2.2em;
                opacity: 0.7;
            }

            .name {
                flex: 1;
            }

            .boss {
                display: block;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            .boss.hidden-boss {
                opacity: 0.35;
            }

            .meta {
                display: flex;
                gap: 8px;
                align-items: center;
            }

            .band {
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .level {
                color: #80d8ff;
            }

            .cleared {
                color: var(--pmd-gold-bright);
            }

            .missions {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #a5d6a7;
            }

            .confirm-meta {
                margin: 0 0 8px;
                text-align: center;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .section {
                margin: 6px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row.note {
                background: transparent;
                border: 0;
                justify-content: flex-start;
                opacity: 0.65;
                font-size: 0.85em;
            }

            .row {
                display: flex;
                justify-content: space-between;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .slot {
                color: #80d8ff;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .confirm-actions {
                display: flex;
                justify-content: space-between;
                margin-top: 10px;
            }

            .action {
                padding: 4px 14px;
            }

            .action.enter {
                background: rgba(128, 216, 255, 0.25);
            }
        `,
    ],
})
export class DungeonSelectDialogComponent {
    private readonly dialogRef = inject<DialogRef<DungeonDef | undefined>>(DialogRef);
    private readonly progress = inject(ProgressService);
    private readonly save = inject(SaveService);
    private readonly raidSchedule = inject(RaidScheduleService);
    private readonly session = inject(PartySessionService);

    /** dungeonId → accepted-mission count, loaded once on open. */
    private readonly missionCounts = signal<Record<string, number>>({});
    protected readonly confirming = signal<DungeonRow | null>(null);
    protected readonly party = signal<PmdRosterEntry[]>([]);
    protected readonly bagSummary = signal('');

    /** Online expedition: the confirm panel shows real entrants, not the roster. */
    protected readonly onlineParty = computed(
        () => this.session.isActive() && this.session.peers().length > 0,
    );

    /** You + every connected player (allies sit out of multiplayer runs). */
    protected readonly onlineEntrants = computed(() => {
        const leader = this.party().find(m => m.partySlot === 0);
        const you = {
            id: 'self',
            species: leader?.species ?? 'Your leader',
            level: leader?.level ?? 1,
            name: '',
            slot: 'You',
        };
        const peers = this.session.peers().map(p => ({
            id: p.peerId,
            species: p.species,
            level: p.level ?? 1,
            name: p.name,
            slot: 'Online',
        }));
        return [you, ...peers];
    });

    protected readonly rows = computed<DungeonRow[]>(() =>
        DUNGEON_REGISTRY.map(def => ({
            def,
            unlocked: this.progress.isUnlocked(def.index),
            cleared: this.progress.isCleared(def.id),
            recommendedLevel: dungeonLevel(def.index),
            band: rankBand(def.index),
            missionCount: this.missionCounts()[def.id] ?? 0,
        })),
    );

    constructor() {
        void this.loadMissionCounts();
        void this.loadRaidClaim();
    }

    /** Boss identity is a mystery until the first clear (doc 08 §1 silhouette). */
    protected bossLabel(row: DungeonRow): string {
        return row.cleared ? `Boss: ${row.def.boss.species}` : 'Boss: ???';
    }

    protected readonly pitName = PIT_NAME;
    protected readonly pitBossInterval = PIT_BOSS_INTERVAL;
    /** The pit opens once the first dungeon proves the loop. */
    protected readonly pitUnlocked = computed(() => this.progress.isCleared('tiny-woods'));

    /**
     * Endless mode (pit-config): closes with an id-only sentinel — the hub
     * routes PIT_ID to startPitRun instead of a registry run.
     */
    protected enterPit(): void {
        this.dialogRef.close({ id: PIT_ID } as unknown as DungeonDef);
    }

    // ─── Weekly raid (raid-config) ───

    protected readonly raidFloors = RAID_FLOORS;
    /** Raids open alongside the pit — both are post-first-clear content. */
    protected readonly raidUnlocked = computed(() => this.progress.isCleared('tiny-woods'));
    /** Server-resolved when reachable; the local clock only as a fallback. */
    protected readonly raidName = computed(() => {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        return `${week.raid.boss} Raid`;
    });
    /**
     * Whether this profile already took THIS week's legendary. The row stays
     * enabled either way — a claimed player can still run it to carry
     * teammates, which is the mode's whole social loop — but the label says
     * so, since for them there is no prize left this week.
     */
    protected readonly raidClaimed = signal(false);

    /** Same id-only sentinel pattern as the pit; the hub routes RAID_ID. */
    protected enterRaid(): void {
        this.dialogRef.close({ id: RAID_ID } as unknown as DungeonDef);
    }

    private async loadRaidClaim(): Promise<void> {
        // Resolve the week first: "already claimed" is meaningless until we
        // know WHICH week we are asking about, and the server may disagree
        // with this device's clock.
        const week = await this.raidSchedule.resolve();
        this.raidClaimed.set(await this.save.hasClaimedRaid(week.weekKey));
    }

    protected choose(row: DungeonRow): void {
        if (!row.unlocked) return;
        this.confirming.set(row);
        void this.loadConfirmPanel();
    }

    protected enter(): void {
        const row = this.confirming();
        if (row) this.dialogRef.close(row.def);
    }

    private async loadConfirmPanel(): Promise<void> {
        this.party.set(await this.save.getParty());
        const [bag, cap] = await Promise.all([this.save.getBag(), this.save.getBagCap()]);
        const total = bag.reduce((sum, e) => sum + e.qty, 0);
        this.bagSummary.set(`${bag.length}/${cap} slots used · ${total} items carried`);
    }

    private async loadMissionCounts(): Promise<void> {
        const docs = await this.save.getMissions();
        const counts: Record<string, number> = {};
        for (const doc of docs) {
            if (doc.status !== 'accepted') continue;
            const mission = doc.missionJson as unknown as Mission;
            counts[mission.dungeonId] = (counts[mission.dungeonId] ?? 0) + 1;
        }
        this.missionCounts.set(counts);
    }
}
