import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import type { DungeonDef } from '../../../config/dungeon-registry';
import {
    DUNGEON_REGISTRY,
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
    rankBand,
} from '../../../config/dungeon-registry';
import { BALANCE } from '../../../config/balance.config';
import { PIT_BOSS_INTERVAL, PIT_ID, PIT_NAME } from '../../../config/pit-config';
import {
    RAID_FLOORS,
    RAID_ID,
    raidBossLevel,
    raidEnemyLevel,
} from '../../../config/raid-config';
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
    /** Enemy level on the first regular floor (the ramp's entry point). */
    levelMin: number;
    /** Enemy level on the last regular floor. */
    levelMax: number;
    /** The boss's level, above the whole floor ramp. */
    bossLv: number;
}

/** Party-vs-dungeon readiness (null = no party to compare yet). */
type Readiness = 'ready' | 'under';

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
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <!-- Both branches live inside @if/@else, so the confirm-actions row
             cannot reach the footer slot (projection only sees top-level
             nodes) — it stays in the body flow, as before. -->
        <!-- List mode: NOTHING scrolls — .dungeon-list is a cursor list, so it
             renders a window of rows and the rail below says which page they
             are (doc 29). Confirm mode is a short panel; the body owns it. -->
        <app-pmd-dialog-frame
            label="Choose a dungeon"
            [class.confirming]="confirming()"
            [scroll]="confirming() ? 'body' : 'none'">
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
                <span class="meta">
                    <span class="band">{{ raidClaimed() ? 'Help out' : 'Raid' }}</span>
                    <span class="level">{{
                        levelRangeLabel(raidLevels.min, raidLevels.max, raidLevels.boss)
                    }}</span>
                    @if (readiness(raidLevels.min); as r) {
                    <span
                        class="readiness"
                        [class.under]="r === 'under'"
                        [attr.aria-label]="readinessAria(r, raidLevels.min)">
                        <span aria-hidden="true">{{ r === 'under' ? '⚠' : '✓' }}</span>
                        {{ readinessLabel(r) }}
                    </span>
                    }
                </span>
            </button>
            }
            <!-- A list of BUTTONS with the set position on the <li>: an
                 explicit role="option" would both override the implicit
                 button role (e2e/tests/dungeon-run.spec.ts finds rows by
                 button name) and illegally own an interactive descendant. -->
            <ul
                class="dungeon-list"
                [appPmdCursorList]="rows()"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="listLabel()">
                @for (slot of list.window(); track slot.item.def.id) { @let row = slot.item;
                <li [appPmdCursorRow]="slot">
                    <button
                        type="button"
                        class="dungeon-row"
                        [class.locked]="!row.unlocked"
                        [attr.aria-disabled]="row.unlocked ? null : 'true'"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (focus)="list.pointTo(slot.index)"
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
                            <span class="meta-row">
                                @if (row.missionCount > 0) {
                                <span
                                    class="missions"
                                    [title]="row.missionCount + ' accepted mission(s) here'">
                                    📋{{ row.missionCount }}
                                </span>
                                }
                                <span class="band">{{ row.band }}</span>
                                @if (row.cleared) {
                                <span class="cleared" title="Cleared">★</span>
                                }
                            </span>
                            <span class="level">{{
                                levelRangeLabel(row.levelMin, row.levelMax, row.bossLv)
                            }}</span>
                            @if (readiness(row.levelMin); as r) {
                            <span
                                class="readiness"
                                [class.under]="r === 'under'"
                                [attr.aria-label]="readinessAria(r, row.levelMin)">
                                <span aria-hidden="true">{{ r === 'under' ? '⚠' : '✓' }}</span>
                                {{ readinessLabel(r) }}
                            </span>
                            } } @else {
                            <span class="band">Locked</span>
                            }
                        </span>
                    </button>
                </li>
                }
            </ul>
            <!-- Inside this @if branch, like everything else here: content
                 projection only sees top-level nodes. -->
            <app-pmd-cursor-rail [list]="list" />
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

            /* A DEFINITE height in list mode, not a max-height, and that is
               load-bearing rather than cosmetic: pageSize="auto" measures
               the box the frame body hands the list, so the body's height
               must come from the panel and not from the rows. A
               content-sized panel is a circular definition — the rows say
               how tall the body is, the body says how many rows there are —
               which settles on whatever the first paint happened to
               measure, and in practice that was ONE row.

               92dvh rather than the 70dvh this used to cap at: the list is
               104 entries on every save, and a short panel was reserving
               emptiness on exactly the viewports already short of rows.
               Confirm mode is a handful of lines, so it goes back to being
               sized by its content. */
            app-pmd-dialog-frame {
                width: 440px;
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            app-pmd-dialog-frame.confirming {
                height: auto;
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
                /* No scroller and no flex growth: PmdCursorListDirective
                   host-binds overflow: hidden and renders exactly the rows
                   that fit (pageSize="auto"), so the list is as tall as its
                   window and the rail sits directly under it. */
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

            /* Windowed rows must be pixel-uniform or the list's height (and
               with it the rail's position) jumps between pages: an unlocked
               row stacks band/level/readiness in .meta while a locked one
               renders a single "Locked" span. A fixed count of fixed rows is
               the retro shape anyway — and with pageSize="auto" it is also
               what the measured window divides by.

               The pinned pit/raid banners take the same height. They used to
               wrap their blurb to two and three lines, which cost the list
               the better part of two rows before it had rendered anything;
               a banner is one choice, so it is one row tall and its blurb
               ellipses. */
            .dungeon-list .dungeon-row,
            .pit-row,
            .raid-row {
                box-sizing: border-box;
                /* 40, down from 46. The tallest thing in a row is the meta
                   column's three stacked lines (band/level/readiness) at
                   ~24px plus 12px of padding, so 46 was six px of slack
                   priced in rows — and a row is the unit this whole dialog
                   is short of. */
                height: calc(40px * var(--ui-font-scale, 1));
                overflow: hidden;
            }

            .pit-row .boss,
            .raid-row .boss {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .dungeon-row:hover:not([aria-disabled='true']) {
                background: rgba(255, 255, 255, 0.2);
            }

            /* aria-disabled, not [disabled]: a locked row stays focusable so
               index n is always row n (a skipped row desynchronises
               aria-posinset), and its level range is precisely what a
               planning player wants to read. choose() guards activation
               and the visible "Locked" span carries the state in words. */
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
                /* Lets the blurb's ellipsis actually engage: a flex item's
                   automatic minimum is min-content, which is wide enough to
                   hold the whole unbroken line. */
                min-width: 0;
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
                flex-direction: column;
                gap: 2px;
                align-items: flex-end;
            }

            .meta-row {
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
                font-size: calc(11px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }

            .readiness {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.75;
                white-space: nowrap;
            }

            /* Colour is reinforcement only — the text + aria-label carry the
               warning on their own (WCAG 2.2 AA, 1.4.1). */
            .readiness.under {
                color: #ffb74d;
                opacity: 1;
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
    private readonly trans = inject(TranslationService);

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
        DUNGEON_REGISTRY.map(def => {
            const dl = dungeonLevel(def.index);
            return {
                def,
                unlocked: this.progress.isUnlocked(def.index),
                cleared: this.progress.isCleared(def.id),
                recommendedLevel: dl,
                band: rankBand(def.index),
                missionCount: this.missionCounts()[def.id] ?? 0,
                levelMin: enemyLevelForFloor(dl, 1, def.floors),
                levelMax: enemyLevelForFloor(dl, def.floors, def.floors),
                bossLv: bossLevel(dl),
            };
        }),
    );

    /** The cursor list's accessible name; the rail supplies the position. */
    protected readonly listLabel = computed(
        () => this.trans.instant('dungeon_select.list', { total: this.rows().length }) as string,
    );

    constructor() {
        void this.loadMissionCounts();
        void this.loadRaidClaim();
        // The list needs the party up front for the readiness markers.
        void this.save.getParty().then(party => this.party.set(party));
    }

    // ─── Level display + readiness (this ticket: tell the truth up front) ───

    /** `Lv. min–max · Boss Lv. boss`, always derived from config functions. */
    protected levelRangeLabel(min: number, max: number, boss: number): string {
        return this.trans.instant('dungeon_select.level_range', { min, max, boss }) as string;
    }

    /**
     * Local party's average level — the readiness yardstick. Online peers are
     * deliberately ignored: the marker is about YOUR team's exposure, and the
     * roster party is what you bring either way.
     */
    protected readonly partyAvgLevel = computed<number | null>(() => {
        const party = this.party();
        if (party.length === 0) return null;
        return Math.round(party.reduce((sum, m) => sum + m.level, 0) / party.length);
    });

    /** Compare the party average against a dungeon's opening enemy level. */
    protected readiness(openingLevel: number): Readiness | null {
        const avg = this.partyAvgLevel();
        if (avg === null) return null;
        return avg < openingLevel - BALANCE.underLevelWarningMargin ? 'under' : 'ready';
    }

    protected readinessLabel(state: Readiness): string {
        return this.trans.instant(
            state === 'under' ? 'dungeon_select.under_leveled' : 'dungeon_select.in_range',
        ) as string;
    }

    /** Full-sentence accessible name — the glyphs alone say nothing to a SR. */
    protected readinessAria(state: Readiness, openingLevel: number): string {
        return this.trans.instant(
            state === 'under'
                ? 'dungeon_select.readiness_under'
                : 'dungeon_select.readiness_ready',
            { avg: this.partyAvgLevel() ?? 0, min: openingLevel },
        ) as string;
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
    /**
     * The raid's level wall, straight from raid-config — never literals, so
     * the label tracks whatever the separate balance ticket decides.
     */
    protected readonly raidLevels = {
        min: raidEnemyLevel(1),
        max: raidEnemyLevel(RAID_FLOORS),
        boss: raidBossLevel(),
    } as const;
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
        // Party is already loaded on open (readiness markers need it).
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
