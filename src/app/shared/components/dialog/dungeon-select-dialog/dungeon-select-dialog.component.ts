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
    getDungeonById,
    rankBand,
} from '../../../config/dungeon-registry';
import type { RegionDef, ThreadDef } from '../../../config/regions.config';
import { REGIONS, placementFor, threadsInRegion } from '../../../config/regions.config';
import { RANK_TIERS } from '../../../config/rank.config';
import { BALANCE } from '../../../config/balance.config';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import type { LockReason } from '../../../lib/progression/unlock';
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
    /**
     * Why this door is shut, in words (doc 21 §4.3: a locked entry exposes
     * its state as TEXT, never as a dimmed colour). Empty when open.
     */
    lockLabel: string;
    /** One step in for a lateral route's dungeons, so the grouping reads. */
    indent: 0 | 1;
}

/**
 * A region (doc 21 §2.2) or a lateral route (§2.3), as a row of the same
 * list its dungeons are in.
 *
 * It is a BUTTON, like every other row here, and pressing it collapses or
 * expands the group. Two reasons it is not a passive header: the cursor list
 * moves by row index and focuses the row element, so a row that could not
 * take focus would desynchronise "index n is row n" exactly as a `disabled`
 * locked row would (doc 29 §3.2); and with ten regions and ten routes over
 * 104 dungeons, collapsing the parts you are done with is the whole reason
 * to group at all.
 */
interface GroupRow {
    kind: 'region' | 'route';
    /** `region:<id>` / `route:<id>` — the list's track key. */
    id: string;
    groupId: string;
    /** `.index` column: the disclosure triangle, where a dungeon states its number. */
    glyph: string;
    label: string;
    blurb: string;
    band: string;
    /** Tier band for a region, "n of m open" for a route. */
    level: string;
    open: boolean;
    expanded: boolean;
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
    /**
     * Open but not enterable YET — the raid's level floor
     * (`BALANCE.raidMinLevel`). The row stays in the list rather than
     * disappearing, because a mode nobody can see is a mode nobody knows to
     * level for; what it loses is its activation, exactly like a locked
     * dungeon row (same `.locked` class, same `aria-disabled`, same
     * still-focusable row so index n stays row n).
     */
    locked: boolean;
    /**
     * Why it is shut, in words (doc 21 §4.3), on the line the level range
     * uses when it is open. Empty when the row is enterable.
     */
    lockLabel: string;
}

/** Every row of the gate's cursor list, in list order. */
type GateRow = SpecialRow | GroupRow | DungeonRow;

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
                        [class.indented]="row.indent === 1"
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
                            <!-- A shut door says WHY, on the line the level
                                 range uses when it is open (doc 21 §4.3):
                                 "Locked" alone is a state, and a reason is a
                                 next thing to do. Both are words, so neither
                                 depends on the row being dimmed (1.4.1).

                                 The reason PANS rather than ellipses (#211):
                                 "Clear Deep Dark Crater first" truncated to
                                 "Clear Deep Dark…" is the exact promise an
                                 ellipsis cannot keep, and this is the one
                                 line a stuck player is reading the row for. -->
                            <span class="meta-row"><span class="band" appAutoScrollLine>Locked</span></span>
                            <span class="level lock-reason" appAutoScrollLine>{{
                                row.lockLabel
                            }}</span>
                            }
                        </span>
                    </button>
                    } @else if (row.kind === 'region' || row.kind === 'route') {
                    <!-- Region / lateral-route header. Same skeleton and the
                         same height as every other row (that is what
                         pageSize="auto" measures); what tells it apart is its
                         own frame, the disclosure triangle in the glyph slot,
                         and its band WORD. -->
                    <button
                        type="button"
                        class="dungeon-row group-row"
                        [class.region-row]="row.kind === 'region'"
                        [class.route-row]="row.kind === 'route'"
                        [class.shut]="!row.open"
                        [attr.aria-expanded]="row.expanded"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (focus)="list.pointTo(slot.index)"
                        (click)="choose(row)">
                        <span class="index">{{ row.glyph }}</span>
                        <span class="name">
                            <span class="label" appAutoScrollLine>{{ row.label }}</span>
                            <!-- A shut region's blurb is its traveller rumour
                                 and its meta line is the reason its travel
                                 gate gives — both are sentences, and both
                                 pan rather than ellipse (#211). -->
                            <small class="boss" appAutoScrollLine>{{ row.blurb }}</small>
                        </span>
                        <span class="meta">
                            <span class="meta-row"
                                ><span class="band" appAutoScrollLine>{{ row.band }}</span></span
                            >
                            <span class="level" appAutoScrollLine>{{ row.level }}</span>
                        </span>
                    </button>
                    } @else if (row.kind === 'pit' || row.kind === 'raid') {
                    <!-- Same markup skeleton as a dungeon row, on purpose: it
                         is what keeps the rows pixel-uniform, which is what
                         pageSize="auto" measures. What tells a special row
                         apart is its own frame (.special-row), its glyph, and
                         WORDS — its name and its band both say what it is, so
                         nothing here is carried by colour alone (1.4.1).

                         Tested POSITIVELY rather than left as a bare @else,
                         which would be exhaustive but not NARROWING: the
                         template checker would still see GroupRow here, and
                         the lock fields below are SpecialRow's. -->
                    <button
                        type="button"
                        class="dungeon-row special-row"
                        [class.pit-row]="row.kind === 'pit'"
                        [class.raid-row]="row.kind === 'raid'"
                        [class.locked]="row.locked"
                        [attr.aria-disabled]="row.locked ? 'true' : null"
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
                            <!-- A shut special says WHY on the line its level
                                 range would use, the same swap a locked
                                 dungeon row makes: the reason is the next
                                 thing to do, and the range it replaces is
                                 still in the band word beside it. It pans
                                 rather than ellipses (#211) — "Lv50+ for the
                                 whole team" cut to "Lv50+ for the…" is the
                                 half of the sentence that does not help. -->
                            @if (row.locked) {
                            <span class="level lock-reason" appAutoScrollLine>{{
                                row.lockLabel
                            }}</span>
                            } @else if (row.level) {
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


            /* Region / lateral-route headers (doc 21 §2.2 / §2.3).
               Distinguishable without colour, like .special-row: a rule down
               the leading edge, a disclosure triangle in the glyph slot, and
               a band WORD that says "Region" or "Route" — plus aria-expanded,
               which is what a screen reader hears. Exactly the same box as
               every other row, because pageSize="auto" measures one stride
               and applies it to all of them. */
            .region-row {
                background: rgba(255, 255, 255, 0.14);
                border-color: rgba(255, 255, 255, 0.45);
                border-left-width: 3px;
            }

            .route-row {
                background: rgba(128, 216, 255, 0.1);
                border-color: rgba(128, 216, 255, 0.45);
                border-left-width: 3px;
                /* One step in, so a route reads as part of its region. Padding
                   rather than margin: the row keeps its full width, so the
                   inset focus ring still traces the same box (#64). */
                padding-left: 24px;
            }

            /* A group whose gate has not passed. It keeps its full opacity —
               unlike a locked DUNGEON row, this one is still fully
               actionable (it folds and unfolds), and dimming an enabled
               control is a lie about its state. What says it is shut is its
               band word and its reason line. */
            .group-row.shut .label {
                opacity: 0.75;
            }

            .dungeon-list .group-row:hover {
                background: rgba(255, 255, 255, 0.24);
            }

            .dungeon-list .route-row:hover {
                background: rgba(128, 216, 255, 0.22);
            }

            /* A dungeon under a lateral route, indented to match its header. */
            .dungeon-row.indented {
                padding-left: 32px;
            }

            /* The reason a door is shut, on the line an open row spends on
               its level range. Amber rather than the level line's blue: it is
               a different kind of fact, and it is also carried by the word
               "Locked" beside it, so the colour adds nothing load-bearing. */
            .lock-reason {
                color: var(--pmd-gold-bright);
                opacity: 0.85;
            }

            /* Every row line stays ONE line rather than wrapping: a wrapped
               line is a taller row, and one taller row desynchronises the
               measured window from the rows it is measuring. It does not
               ellipse, though — a dungeon's name, its level range and the
               reason a shut door gives are what the player is choosing
               between, so each line pans (appAutoScrollLine, which owns
               their overflow). */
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
                cursor: not-allowed;
            }

            /* The dim is on the NAME, not on the row. It used to be
               "opacity: 0.45" on the whole button, which was fine while a
               locked row said nothing but "Locked" — now it carries the
               reason its gate gives (doc 21 §4.3), and a reason rendered at
               45% opacity is a 1.4.3 contrast failure on the one line a
               stuck player needs to read. The greyed look is preserved
               exactly where it means something: the ??? and its blank boss
               line. */
            .dungeon-row.locked .label,
            .dungeon-row.locked .boss,
            .dungeon-row.locked .index {
                opacity: 0.5;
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
    private readonly progression = inject(ProgressionService);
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

    private dungeonRow(def: DungeonDef, indent: 0 | 1): DungeonRow {
        const dl = dungeonLevel(def.index);
        const unlocked = this.progress.isUnlocked(def.id);
        return {
            kind: 'dungeon',
            id: def.id,
            def,
            unlocked,
            cleared: this.progress.isCleared(def.id),
            recommendedLevel: dl,
            band: rankBand(def.index),
            missionCount: this.missionCounts()[def.id] ?? 0,
            levelMin: enemyLevelForFloor(dl, 1, def.floors),
            levelMax: enemyLevelForFloor(dl, def.floors, def.floors),
            bossLv: bossLevel(dl),
            lockLabel: unlocked
                ? ''
                : this.reasonLabel(this.progression.whyDungeonLocked(def.id)),
            indent,
        };
    }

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
                // The pit clamps every entrant to PIT_ENTRY_LEVEL, so there
                // is no team it can be entered under-levelled with.
                locked: false,
                lockLabel: '',
            });
        }
        if (this.raidUnlocked()) {
            const claimed = this.raidClaimed();
            const underLevelled = this.raidUnderLevelled();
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
                locked: underLevelled,
                lockLabel: underLevelled
                    ? this.t('dungeon_select.raid_lock_level', { level: BALANCE.raidMinLevel })
                    : '',
            });
        }
        return out;
    });

    /**
     * Collapse state the player has set by hand, group id → expanded. Absent
     * means "whatever the default is", which is: an OPEN group is expanded
     * and a shut one is folded away. That default is what keeps the list
     * about three to eight actionable doors (doc 21 §2.5) instead of 104
     * rows, without ever hiding a region — a locked region still has its own
     * row, its rumour and its reason, so the player can see there is a
     * *there* (doc 21 §2.2).
     */
    private readonly expandedOverride = signal<Readonly<Record<string, boolean>>>({});

    private isExpanded(groupId: string, open: boolean): boolean {
        return this.expandedOverride()[groupId] ?? open;
    }

    /**
     * The whole list, in list order: the two specials, then every region,
     * each followed (when expanded) by its spine dungeons and then by each
     * of its lateral routes with their own dungeons under them.
     *
     * Built as one flat array rather than a nested template because the
     * cursor list windows over a flat list of items and numbers them
     * absolutely — `aria-posinset` has to count the rows the player can
     * actually move through, and a hidden row is not one of them.
     */
    protected readonly rows = computed<GateRow[]>(() => {
        const out: GateRow[] = [...this.specialRows()];
        for (const region of REGIONS) {
            const open = this.progress.isRegionArrived(region.id);
            const expanded = this.isExpanded(region.id, open);
            out.push(this.regionRow(region, open, expanded));
            if (!expanded) continue;

            for (const def of DUNGEON_REGISTRY) {
                const placement = placementFor(def.id);
                if (placement?.regionId !== region.id || placement.threadId) continue;
                out.push(this.dungeonRow(def, 0));
            }
            for (const thread of threadsInRegion(region.id)) {
                const routeOpen = thread.dungeonIds.some(id => this.progress.isUnlocked(id));
                const routeExpanded = this.isExpanded(thread.id, routeOpen);
                out.push(this.routeRow(thread, routeOpen, routeExpanded));
                if (!routeExpanded) continue;
                for (const id of thread.dungeonIds) {
                    const def = getDungeonById(id);
                    if (def) out.push(this.dungeonRow(def, 1));
                }
            }
        }
        return out;
    });

    private regionRow(def: RegionDef, open: boolean, expanded: boolean): GroupRow {
        const ids = DUNGEON_REGISTRY.filter(d => placementFor(d.id)?.regionId === def.id);
        const openCount = ids.filter(d => this.progress.isUnlocked(d.id)).length;
        return {
            kind: 'region',
            id: `region:${def.id}`,
            groupId: def.id,
            glyph: expanded ? '▾' : '▸',
            label: this.t(`${def.keyBase}.name`),
            // A shut region shows its traveller rumour, so there is something
            // to want; an open one says how much of it is still ahead.
            blurb: open
                ? this.t('dungeon_select.group_open', { open: openCount, total: ids.length })
                : this.t(`${def.keyBase}.rumour`),
            band: this.t(open ? 'dungeon_select.region_band' : 'dungeon_select.region_band_shut'),
            level: open
                ? this.t('dungeon_select.tier_range', {
                      min: def.tierRange[0],
                      max: def.tierRange[1],
                  })
                : this.reasonLabel(this.progression.whyRegionLocked(def.id)),
            open,
            expanded,
        };
    }

    private routeRow(def: ThreadDef, open: boolean, expanded: boolean): GroupRow {
        const openCount = def.dungeonIds.filter(id => this.progress.isUnlocked(id)).length;
        return {
            kind: 'route',
            id: `route:${def.id}`,
            groupId: def.id,
            glyph: expanded ? '▾' : '▸',
            label: this.t(`${def.keyBase}.name`),
            blurb: this.t(`${def.keyBase}.blurb`),
            band: this.t(open ? 'dungeon_select.route_band' : 'dungeon_select.route_band_shut'),
            level: open
                ? this.t('dungeon_select.group_open', {
                      open: openCount,
                      total: def.dungeonIds.length,
                  })
                : this.reasonLabel(this.progression.whyThreadLocked(def.id)),
            open,
            expanded,
        };
    }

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
        // Re-evaluate the web on open (doc 21 §2). Beats, clears and rank all
        // move from places that do not know this dialog exists, so the gate
        // is where the answer is asked for — and it can only ever ADD doors
        // (ProgressService.applyUnlocks unions), so a late refresh is late,
        // never wrong.
        void this.progression.refresh();
        // Loaded on open rather than on choose(): the confirm panel is one
        // keypress away and must not render an empty party for a frame.
        void this.save.getParty().then(party => this.party.set(party));
    }

    // ─── Why a door is shut (doc 21 §4.3) ───

    /**
     * A `LockReason` as a sentence. Ids never reach the player: a beat id is
     * an engineering string, so "the story hasn't taken you there yet" is
     * both truer and kinder than printing `act2.rayquaza-summons`.
     *
     * `alternatives > 1` means the reason came from an `any` — there is more
     * than one road in, and naming only the first would read as a chore-lock
     * (doc 21 §4.1's whole point is that there is always another way).
     */
    protected reasonLabel(reason: LockReason | null): string {
        if (!reason) return '';
        const base = this.reasonSentence(reason);
        return (reason.alternatives ?? 1) > 1
            ? this.t('dungeon_select.lock.or_other', { reason: base })
            : base;
    }

    private reasonSentence(reason: LockReason): string {
        switch (reason.kind) {
            case 'cleared': {
                const dungeon = getDungeonById(reason.dungeonId ?? '')?.displayName ?? '???';
                return (reason.times ?? 1) > 1
                    ? this.t('dungeon_select.lock.cleared_times', {
                          dungeon,
                          times: reason.times!,
                      })
                    : this.t('dungeon_select.lock.cleared', { dungeon });
            }
            case 'region': {
                const def = REGIONS.find(r => r.id === reason.regionId);
                return this.t('dungeon_select.lock.region', {
                    region: def ? this.t(`${def.keyBase}.name`) : (reason.regionId ?? '???'),
                });
            }
            case 'rank': {
                const tier = RANK_TIERS.find(t => t.tier === reason.tier);
                return this.t('dungeon_select.lock.rank', {
                    rank: tier?.name ?? String(reason.tier ?? ''),
                });
            }
            case 'token':
                return this.t('dungeon_select.lock.token', { count: reason.count ?? 1 });
            case 'key':
                return this.t('dungeon_select.lock.key');
            case 'beat':
                return this.t('dungeon_select.lock.beat');
            case 'choice':
                return this.t('dungeon_select.lock.choice');
            default:
                return this.t('dungeon_select.lock.unknown');
        }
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
    /**
     * The raid's entry gate (BALANCE.raidMinLevel): is anyone who would walk
     * in below the floor?
     *
     * "Who would walk in" is THIS client's active party — the leader and the
     * partners in the party slots, which is exactly what `getParty()`
     * returns. Teammates are not consulted: the gate is per-client, each
     * player answers for their own team, and the host refuses a `runStart`
     * from a peer whose own answer was a lie (PartySessionService).
     *
     * An empty party reads as under-levelled rather than as ready. It is the
     * frame before `getParty()` resolves and the save of somebody who has
     * not taken the quiz, and both of those are "not yet" — opening the gate
     * for a frame is the one that ships a wrong click.
     */
    private readonly raidUnderLevelled = computed(() => {
        const party = this.party();
        return party.length === 0 || party.some(m => m.level < BALANCE.raidMinLevel);
    });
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
        if (row.kind === 'region' || row.kind === 'route') {
            this.expandedOverride.update(state => ({
                ...state,
                [row.groupId]: !row.expanded,
            }));
            return;
        }
        // Negated against 'dungeon' rather than tested for each special:
        // SpecialRow's own discriminant is a union, so excluding 'pit' and
        // then 'raid' one at a time never narrows the union away.
        if (row.kind !== 'dungeon') {
            // Tested POSITIVELY here, even though the two branches above
            // leave nothing else: `!== 'dungeon'` does not narrow GroupRow
            // away, and `row.locked` is a SpecialRow field. The guard is
            // what disables a shut special — `aria-disabled` keeps the row
            // focusable, because a skipped row desynchronises the cursor's
            // index from aria-posinset.
            if (row.kind === 'pit') {
                if (!row.locked) this.enterPit();
            } else if (row.kind === 'raid') {
                if (!row.locked) this.enterRaid();
            }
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
