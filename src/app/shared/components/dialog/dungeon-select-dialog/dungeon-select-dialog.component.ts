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
import {
    PIT_BOSS_INTERVAL,
    PIT_ENTRY_LEVEL,
    PIT_ID,
    PIT_NAME,
} from '../../../config/pit-config';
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
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';

interface DungeonRow {
    kind: 'dungeon';
    /** `def.id`; the list tracks every row by this, specials included. */
    id: string;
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

/**
 * The pit and the weekly raid, as ROWS of the dungeon list (job 607).
 *
 * They used to be banners PINNED above it. Two pinned banners cost the
 * windowed list a row each, and the list was already short: on a landscape
 * phone (844×390) the gate showed three dungeons closed and ONE with both
 * banners open (probe, 2026-09-15). Folding them in is an
 * information-architecture answer rather than a pixel one — they are two
 * more things you can choose, so they are two more rows of the one list
 * that chooses things, and the window's arithmetic gets its rows back.
 *
 * Everything the row needs is resolved here rather than in the template:
 * the two kinds then render through ONE `@else` branch, so a special row is
 * pixel-identical to a dungeon row (which is what `pageSize="auto"`
 * measures) and cannot drift from it.
 */
interface SpecialRow {
    kind: 'pit' | 'raid';
    /** `PIT_ID` / `RAID_ID` — the sentinel the hub routes on, and the track key. */
    id: string;
    /** `.index` column: ∞ / ✨, where a dungeon states its number. */
    glyph: string;
    label: string;
    blurb: string;
    band: string;
    /** '' for the pit, which is endless and has no ramp to state. */
    level: string;
    /** The header caption's half of this row ("Pit open"). */
    status: string;
}

/** Every row of the gate's cursor list, in list order. */
type GateRow = SpecialRow | DungeonRow;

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
        AutoScrollOverflowDirective,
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
            <!-- The heading and the pinned-content caption share ONE line
                 box. The caption is what is left of the old pinned banners
                 (job 607): it says the pit and the raid are open, it is not
                 a control — their rows are, at the top of the list — and it
                 must not cost the list the row it just gave back. -->
            <div class="gate-head">
                <h2 class="title">Dungeon Gate</h2>
                @if (specialStatus()) {
                <p class="gate-status" appAutoScrollLine>{{ specialStatus() }}</p>
                }
            </div>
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
                @for (slot of list.window(); track slot.item.id) { @let row = slot.item;
                <li [appPmdCursorRow]="slot">
                    @if (row.kind === 'dungeon') {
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
                            <span class="label" appAutoScrollLine>{{
                                row.unlocked ? row.def.displayName : '???'
                            }}</span>
                            <small class="boss" appAutoScrollLine [class.hidden-boss]="!row.cleared">
                                {{ row.unlocked ? bossLabel(row) : '' }}
                            </small>
                        </span>
                        <!-- Two lines, both of them stated boxes: markers on top,
                             the level range under it. Nothing here carries an
                             aria-label — the button's accessible name is its
                             visible text (2.5.3), and a labelled span inside it
                             would REPLACE that text in the computed name. -->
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
                                <span class="band" appAutoScrollLine>{{ row.band }}</span>
                                @if (row.cleared) {
                                <span class="cleared" title="Cleared">★</span>
                                }
                            </span>
                            <span class="level" appAutoScrollLine>{{
                                levelRangeLabel(row.levelMin, row.levelMax, row.bossLv)
                            }}</span>
                            } @else {
                            <span class="meta-row"><span class="band" appAutoScrollLine>Locked</span></span>
                            }
                        </span>
                    </button>
                    } @else {
                    <!-- Same markup skeleton as a dungeon row, on purpose: it
                         is what keeps the rows pixel-uniform, which is what
                         pageSize="auto" measures. What tells a special row
                         apart is its own frame (.special-row), its glyph, and
                         WORDS — its name and its band both say what it is, so
                         nothing here is carried by colour alone (1.4.1). -->
                    <button
                        type="button"
                        class="dungeon-row special-row"
                        [class.pit-row]="row.kind === 'pit'"
                        [class.raid-row]="row.kind === 'raid'"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (focus)="list.pointTo(slot.index)"
                        (click)="choose(row)">
                        <span class="index">{{ row.glyph }}</span>
                        <span class="name">
                            <span class="label" appAutoScrollLine>{{ row.label }}</span>
                            <small class="boss" appAutoScrollLine>{{ row.blurb }}</small>
                        </span>
                        <span class="meta">
                            <span class="meta-row"
                                ><span class="band" appAutoScrollLine>{{ row.band }}</span></span
                            >
                            @if (row.level) {
                            <span class="level" appAutoScrollLine>{{ row.level }}</span>
                            }
                        </span>
                    </button>
                    }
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

            /* Heading and caption on one line, so the caption is free: a
               second line here is a row off a list that is short exactly
               where this matters (a landscape phone). */
            .gate-head {
                display: flex;
                align-items: baseline;
                justify-content: center;
                gap: 10px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
                text-align: center;
            }

            /* Screen space: state the box (ui-scale.config.ts's
               UI_FONT_LINE_HEIGHT note), and 1 rather than 0.625 because the
               caption carries a '·' separator the game font does not have. */
            .gate-status {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                /* One line, panned not ellipsed (appAutoScrollLine, which
                   owns the overflow): this caption is how the gate says a
                   Pit or a Raid is open right now. */
                white-space: nowrap;
                color: var(--pmd-gold-bright);
                opacity: 0.85;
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
                /* 7px + the 1px border = content starts 8px in on every side.
                   The dialog focus ring is drawn INSET (styles.scss: 2px at
                   -3px), so it occupies the 3-5px band inside the border box;
                   at the old 6px/10px the ring was landing ON the row's text
                   rather than beside it (playtest 2026-09-14). */
                padding: 7px 12px;
                margin-bottom: 4px;
                cursor: pointer;
                text-align: left;
            }

            /* Windowed rows must be pixel-uniform or the list's height (and
               with it the rail's position) jumps between pages: an unlocked
               row stacks markers over a level range in .meta while a locked
               one renders a single "Locked" span. A fixed count of uniform
               rows is the retro shape anyway — and with pageSize="auto" it is
               also what the measured window divides by.

               A MIN height, not a height, and no overflow: hidden. The fixed
               40px box used to clip whatever overshot it, which is what ate
               the level range on any row carrying both a ★ and the old
               readiness chip: the budget assumed Pokemon-MD's tight 'normal'
               line box and ★ ⚠ ✓ 📋 are not in that font, so they were laid
               out by a ~1.2-line-height fallback face. Uniformity now comes
               from every line in the row STATING its box (see below) and from
               nothing being allowed to wrap, so the arithmetic is closed:

                 name column  label 13 x 1    + boss 10 x 1   = 23
                 meta column  meta-row min 12 + level 11 x 1  = 23
                 row          23 + 14 padding + 2 border      = 39 <= 40

               The pit and raid rows take the same height — they are rows of
               this list now (job 607), not banners pinned above it, and a
               taller special row would desynchronise the measured window
               from the rows it measures. Their blurb ellipses like every
               other line here rather than wrapping. */
            .dungeon-list .dungeon-row {
                box-sizing: border-box;
                min-height: calc(40px * var(--ui-font-scale, 1));
            }

            /* Distinguishable from a dungeon without relying on colour: a
               gold rule down its leading edge and a raised ground, on top of
               the glyph and the two words (its name and its band) that say
               what it is. No padding of its own — the row's own 7px/12px is
               what clears the inset focus ring (#64). */
            .special-row {
                background: rgba(255, 213, 79, 0.12);
                border-color: var(--pmd-gold, rgba(255, 213, 79, 0.6));
                border-left-width: 3px;
            }


            /* Every row line stays ONE line rather than wrapping: a wrapped
               line is a taller row, and one taller row desynchronises the
               measured window from the rows it is measuring. It does not
               ellipse, though — a dungeon's name and its level range are the
               two things the player is choosing between, so each line pans
               (appAutoScrollLine, which owns their overflow). */
            .label,
            .boss,
            .band,
            .level {
                white-space: nowrap;
            }

            .dungeon-row:hover:not([aria-disabled='true']) {
                background: rgba(255, 255, 255, 0.2);
            }

            /* After the rule above and at least as specific, or the generic
               row hover would repaint a special row as an ordinary one. */
            .dungeon-list .special-row:hover {
                background: rgba(255, 213, 79, 0.24);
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
                /* Stated like every other line here — the pinned rows put ∞
                   and ✨ in this slot, and those are fallback-face glyphs. */
                line-height: 1;
                opacity: 0.7;
            }

            .name {
                flex: 1;
                /* Lets the blurb's ellipsis actually engage: a flex item's
                   automatic minimum is min-content, which is wide enough to
                   hold the whole unbroken line. */
                min-width: 0;
            }

            /* Screen space (a CDK pane is zoomed), so every line states its
               box or 'normal' is re-resolved — and re-rounded to whole device
               pixels — at each used font size: ui-scale.config.ts's
               UI_FONT_LINE_HEIGHT note. These take 1 rather than that 0.625
               because they are NOT all game-font text: a dungeon name can
               carry an em dash ("Aegis Cave — Rock"), a boss line a species
               glyph Pokemon-MD lacks, and 0.625 is the game font's own box —
               it would size those lines by a face they are not rendered in
               and clip the glyph against the ellipsis overflow. */
            .label {
                display: block;
                line-height: 1;
            }

            .boss {
                display: block;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                opacity: 0.6;
            }

            .boss.hidden-boss {
                opacity: 0.35;
            }

            .meta {
                display: flex;
                flex-direction: column;
                /* No gap: .meta-row's min box is the separation, and it is
                   there whether or not the row has markers to show. */
                align-items: flex-end;
            }

            /* A stated box, so a row with a ★ and a row without one are the
               same height: ★ and 📋 fall back to a system face whose line box
               is taller than the game font's, and THAT is what used to push
               the third line out of the old fixed-height row. */
            .meta-row {
                display: flex;
                gap: 8px;
                align-items: center;
                min-height: calc(12px * var(--ui-font-scale, 1));
            }

            .band {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                opacity: 0.8;
            }

            .level {
                color: #80d8ff;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .cleared,
            .missions {
                font-size: calc(10px * var(--ui-font-scale, 1));
                /* Glyphs the game font does not have: line-height 1 against
                   their own size, the same call pmd-cursor-rail makes for
                   ▲/▼, and the row's box is stated above rather than left to
                   whichever fallback face renders them. */
                line-height: 1;
            }

            .cleared {
                color: var(--pmd-gold-bright);
            }

            .missions {
                color: #a5d6a7;
            }

            /* The short-viewport row (job 607).

               Folding the pit and the raid into the list gives the window
               back the two rows they cost it — but on a landscape phone the
               window is only three rows wide to begin with, so the specials
               would simply take both of them. Measured on the built app at
               844×390: the frame's 92dvh is 276 layout px, of which the
               heading takes 21 and the rail's 44px target row takes 48,
               leaving the list 168 — three 44px strides.

               So below this height the row states the SAME facts on one
               line instead of two stacked ones: nothing is dropped (the
               boss line, the markers, the band word a locked row carries
               for 1.4.1, and the level range are all still there, ellipsed
               rather than wrapped), the stride falls to 31, and the window
               becomes five rows — two specials and three gates.

               500px, not 390: a large phone in landscape is ~430 and a
               short desktop window has the identical squeeze, and there is
               no second breakpoint under this one to escalate to. */
            @media (max-height: 500px) {
                .dungeon-list .dungeon-row {
                    /* 13 (the tallest line box) + 12 padding + 2 border.
                       6px, not 7: still clear of the inset focus ring,
                       which is painted 5px in from the border edge (#64). */
                    min-height: calc(27px * var(--ui-font-scale, 1));
                    padding: 6px 12px;
                }

                /* Both columns lay their two lines side by side rather than
                   stacking them. The min-width is what lets the ellipsis
                   engage: a flex item's automatic minimum is min-content,
                   which is wide enough to hold the whole unbroken line. */
                .dungeon-list .name,
                .dungeon-list .meta {
                    display: flex;
                    flex-direction: row;
                    align-items: baseline;
                    gap: 8px;
                }

                .dungeon-list .meta {
                    justify-content: flex-end;
                }

                .dungeon-list .label,
                .dungeon-list .boss {
                    min-width: 0;
                }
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
                padding: 6px 14px;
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

    private readonly dungeonRows = computed<DungeonRow[]>(() =>
        DUNGEON_REGISTRY.map(def => {
            const dl = dungeonLevel(def.index);
            return {
                kind: 'dungeon',
                id: def.id,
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

    /**
     * The pit and the raid, as the list's first rows once they unlock
     * (see `SpecialRow`). Order is fixed — pit, then raid, then the
     * registry — so a player's muscle memory for "the top of the gate"
     * survives the week's raid changing and the pit staying put.
     */
    private readonly specialRows = computed<SpecialRow[]>(() => {
        const out: SpecialRow[] = [];
        if (this.pitUnlocked()) {
            out.push({
                kind: 'pit',
                id: PIT_ID,
                glyph: '∞',
                label: PIT_NAME,
                blurb: this.t('dungeon_select.pit_blurb', {
                    level: PIT_ENTRY_LEVEL,
                    interval: PIT_BOSS_INTERVAL,
                }),
                band: this.t('dungeon_select.pit_band'),
                level: '',
                status: this.t('dungeon_select.status_pit'),
            });
        }
        if (this.raidUnlocked()) {
            const claimed = this.raidClaimed();
            out.push({
                kind: 'raid',
                id: RAID_ID,
                glyph: '✨',
                label: this.raidName(),
                blurb: this.t(
                    claimed
                        ? 'dungeon_select.raid_blurb_claimed'
                        : 'dungeon_select.raid_blurb_unclaimed',
                    { floors: RAID_FLOORS },
                ),
                band: this.t(claimed ? 'dungeon_select.raid_band_claimed' : 'dungeon_select.raid_band'),
                level: this.levelRangeLabel(
                    this.raidLevels.min,
                    this.raidLevels.max,
                    this.raidLevels.boss,
                ),
                status: this.t(
                    claimed ? 'dungeon_select.status_raid_claimed' : 'dungeon_select.status_raid',
                ),
            });
        }
        return out;
    });

    /** What the cursor list renders: specials first, then the registry. */
    protected readonly rows = computed<GateRow[]>(() => [
        ...this.specialRows(),
        ...this.dungeonRows(),
    ]);

    /**
     * The header caption ("Pit open · Raid live"): the one thing pinning the
     * banners bought that a row cannot, which is being visible from page 13.
     * Text only — every control for these is the row itself.
     */
    protected readonly specialStatus = computed(() =>
        this.specialRows()
            .map(row => row.status)
            .join(' · '),
    );

    /** The cursor list's accessible name; the rail supplies the position. */
    protected readonly listLabel = computed(
        () => this.t('dungeon_select.list', { total: this.rows().length }),
    );

    constructor() {
        void this.loadMissionCounts();
        void this.loadRaidClaim();
        // Loaded on open rather than on choose(): the confirm panel is one
        // keypress away and must not render an empty party for a frame.
        void this.save.getParty().then(party => this.party.set(party));
    }

    // ─── Level display (tell the truth up front) ───

    /**
     * `Lv. min–max · Boss Lv. boss`, always derived from config functions.
     *
     * This IS the under-level warning now. The row used to carry a second,
     * derived chip ("In range" / "Under-levelled") comparing the party's
     * average against this range; it was display-only, nothing gated on it,
     * and it was the third stacked line that overflowed the row (playtest
     * 2026-09-14). The numbers say the same thing without a line of their
     * own — and without an aria-label on a span that replaced the button's
     * visible name.
     */
    protected levelRangeLabel(min: number, max: number, boss: number): string {
        return this.t('dungeon_select.level_range', { min, max, boss });
    }

    private t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    /** Boss identity is a mystery until the first clear (doc 08 §1 silhouette). */
    protected bossLabel(row: DungeonRow): string {
        return row.cleared ? `Boss: ${row.def.boss.species}` : 'Boss: ???';
    }

    /** The pit opens once the first dungeon proves the loop. */
    private readonly pitUnlocked = computed(() => this.progress.isCleared('tiny-woods'));

    /**
     * Endless mode (pit-config): closes with an id-only sentinel — the hub
     * routes PIT_ID to startPitRun instead of a registry run.
     */
    private enterPit(): void {
        this.dialogRef.close({ id: PIT_ID } as unknown as DungeonDef);
    }

    // ─── Weekly raid (raid-config) ───

    /**
     * The raid's level wall, straight from raid-config — never literals, so
     * the label tracks whatever the separate balance ticket decides.
     */
    private readonly raidLevels = {
        min: raidEnemyLevel(1),
        max: raidEnemyLevel(RAID_FLOORS),
        boss: raidBossLevel(),
    } as const;
    /** Raids open alongside the pit — both are post-first-clear content. */
    private readonly raidUnlocked = computed(() => this.progress.isCleared('tiny-woods'));
    /** Server-resolved when reachable; the local clock only as a fallback. */
    private readonly raidName = computed(() => {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        return `${week.raid.boss} Raid`;
    });
    /**
     * Whether this profile already took THIS week's legendary. The row stays
     * enabled either way — a claimed player can still run it to carry
     * teammates, which is the mode's whole social loop — but the label says
     * so, since for them there is no prize left this week.
     */
    private readonly raidClaimed = signal(false);

    /** Same id-only sentinel pattern as the pit; the hub routes RAID_ID. */
    private enterRaid(): void {
        this.dialogRef.close({ id: RAID_ID } as unknown as DungeonDef);
    }

    private async loadRaidClaim(): Promise<void> {
        // Resolve the week first: "already claimed" is meaningless until we
        // know WHICH week we are asking about, and the server may disagree
        // with this device's clock.
        const week = await this.raidSchedule.resolve();
        this.raidClaimed.set(await this.save.hasClaimedRaid(week.weekKey));
    }

    /**
     * One activation path for every row of the list. The two specials skip
     * the party-confirmation panel exactly as their banners did — the pit
     * takes a level-5 copy of the party and the raid is a drop-in, so there
     * is no party composition to confirm.
     */
    protected choose(row: GateRow): void {
        // Negated against 'dungeon' rather than tested for each special:
        // SpecialRow's own discriminant is a union, so excluding 'pit' and
        // then 'raid' one at a time never narrows the union away.
        if (row.kind !== 'dungeon') {
            if (row.kind === 'pit') this.enterPit();
            else this.enterRaid();
            return;
        }
        if (!row.unlocked) return;
        this.confirming.set(row);
        void this.loadConfirmPanel();
    }

    protected enter(): void {
        const row = this.confirming();
        if (row) this.dialogRef.close(row.def);
    }

    private async loadConfirmPanel(): Promise<void> {
        // Party is already loaded on open (see the constructor).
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
