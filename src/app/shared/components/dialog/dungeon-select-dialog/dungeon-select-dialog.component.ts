import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { hasModifierKey } from '@angular/cdk/keycodes';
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
import { REGIONS, getRegion, placementFor, threadsInRegion } from '../../../config/regions.config';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { StoryQuestService } from '../../../../core/services/story/story-quest.service';
import type { LockReason } from '../../../lib/progression/unlock';
import { lockReasonLabel } from '../../../lib/progression/lock-reason-label';
import {
    PIT_BOSS_INTERVAL,
    PIT_ENTRY_LEVEL,
    PIT_ID,
    PIT_NAME,
    PIT_SEGMENT_FLOORS,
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
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../config/balance.config';
import {
    bossMatchup,
    isUnderLevel,
    raidRecommendedLevel,
    recommendedLevelFor,
    teamTopLevel,
    firstClearCapPreview,
    partyFirstClearCapPreview,
    type PartyFirstClearCapPreview,
} from './dungeon-entry-info';
import { availableStoryQuests, tutorialSettled } from '../../../config/story-quests';
import type { StoryQuestDef } from '../../../config/story-quests';
import { rankForRp } from '../../../lib/dungeon/progression';
import { rowSlotsUsed } from '../../../lib/items/item-stacking';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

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
}

/** Every row of the gate's cursor list, in list order. */
type GateRow = SpecialRow | GroupRow | DungeonRow;

/**
 * What the world map opens this dialog with (doc 41 §7.1): one region's
 * list. With no `regionId` the gate is the whole flat list it always was —
 * kept on purpose, as the fallback surface and for anything that opens the
 * gate without the map.
 *
 * `entry` opens straight onto the Pit's or the Raid's info pane instead of
 * a list: on the map those are nodes rather than rows, and a node used to
 * enter on the press that selected it. With no list behind the pane, its
 * Cancel closes the dialog.
 */
export interface DungeonSelectDialogData {
    regionId?: string;
    entry?: 'pit' | 'raid';
}

/** What the info pane is open on. */
type EntryTarget = { kind: 'dungeon'; row: DungeonRow } | { kind: 'pit' } | { kind: 'raid' };

/** One line of the info pane's fact list. */
interface EntryFact {
    label: string;
    value: string;
}

/** The info pane, resolved: every string translated, every number derived. */
interface EntryInfo {
    kind: EntryTarget['kind'];
    /** What the dialog closes with on Enter (a def, or the Pit/Raid sentinel). */
    result: DungeonDef;
    title: string;
    band: string;
    /** Null for the Pit — everyone enters at the same level, so none is recommended. */
    recommended: number | null;
    /**
     * The first-clear cap (doc 02 §3.1) the party WILL enter under: null once
     * cleared, for the Pit/Raid, and online when only a teammate's record
     * could bring it (the note says so instead — no member reads "capped").
     */
    levelCap: number | null;
    /** Online only: why the party is, or may be, capped (doc 55 §4.7). */
    partyCapNote: string | null;
    facts: EntryFact[];
    rules: string[];
    storyQuests: StoryQuestDef[];
}

/**
 * Dungeon-select list (doc 02 DoD + doc 08 §1): unlocked dungeons with
 * recommended level, rank band, boss silhouette (revealed after first
 * clear), and active-mission markers; locked entries greyed. Closes with the
 * chosen DungeonDef (or undefined).
 *
 * ## Entering is two steps, on every input (player feedback 2026-09-24)
 *
 * Selecting ANY entry — a dungeon, the Pit, the Raid — opens its info pane:
 * the level it is recommended for, its floors, its boss, and the team's own
 * levels beside them. Entering is the pane's Enter, a separate press. When
 * the team's strongest member is under the recommended level the pane says
 * so in the footer, both buttons are described by that warning, and focus
 * opens on Cancel rather than Enter.
 *
 * The pane claims the dialog bridge's input (`DialogService.claimInput`)
 * with `guardConfirm`, which is the Reviver Seed prompt's rule
 * (`ConfirmGrace`): an A or an Enter still held from the press that opened
 * the pane has to be let go before anything confirms, and nothing confirms
 * for `BALANCE.confirmGraceMs`. B and Escape step back to the list — or
 * close the dialog when there is no list behind the pane.
 */
@Component({
    selector: 'app-dungeon-select-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- List mode: NOTHING scrolls — .dungeon-list is a cursor list, so it
             renders a window of rows and the rail below says which page they
             are (doc 29). Info mode is a short panel; the body owns it, and
             its confirm row is the footer (see .entry-confirm). -->
        <app-pmd-dialog-frame
            [label]="t('dungeon_select.dialog_label')"
            [class.confirming]="!!info()"
            [closable]="!entry()"
            [scroll]="info() ? 'body' : 'none'">
            @if (!info()) {
            <!-- The heading and the pinned-content caption share ONE line
                 box. The caption is what is left of the old pinned banners
                 (job 607): it says the pit and the raid are open, it is not
                 a control — their rows are, at the top of the list — and it
                 must not cost the list the row it just gave back. -->
            <div class="gate-head">
                @if (scope(); as scoped) {
                <!-- Scoped to one region by the world map (doc 41 §7.1): the
                     region is the panel's title, so its header row is gone,
                     and the Pit and the Raid are map nodes, not rows. -->
                <h2 class="title">{{ scoped.name }}</h2>
                } @else {
                <h2 class="title">Dungeon Gate</h2>
                } @if (specialStatus()) {
                <p class="gate-status" appAutoScrollLine>{{ specialStatus() }}</p>
                }
            </div>
            @if (scope(); as scoped) {
            <!-- What the region header row used to say, as a caption: the
                 band word and tiers when open; the traveller rumour and the
                 reason its travel gate gives when shut (doc 21 §2.2 — the
                 player can see there is a there, and what it takes). -->
            <p class="region-note" [class.shut]="!scoped.open">
                <span class="region-band">{{ scoped.band }}</span>
                <span class="region-line" appAutoScrollLine>{{ scoped.line }}</span>
            </p>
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
            } @else if (info(); as entry) {
            <!-- The info pane (player feedback 2026-09-24): everything a
                 player needs to decide, stated BEFORE anything is entered —
                 the level it is recommended for, its floors, its boss, and
                 the team's own levels beside them. Selecting a row only ever
                 opens this; entering is the footer's Enter, a second and
                 separate press. -->
            <section class="entry-info" role="group" aria-labelledby="dungeon-entry-title">
                <h2 class="title" id="dungeon-entry-title">{{ entry.title }}</h2>
                <p class="confirm-meta">{{ entry.band }}</p>
                <dl class="facts">
                    @for (fact of entry.facts; track fact.label) {
                    <div class="fact">
                        <dt>{{ fact.label }}</dt>
                        <dd>{{ fact.value }}</dd>
                    </div>
                    }
                </dl>
                @if (entry.rules.length > 0) {
                <h3 class="section">{{ t('dungeon_select.info.rules_heading') }}</h3>
                <ul class="rules">
                    @for (rule of entry.rules; track rule) {
                    <li>{{ rule }}</li>
                    }
                </ul>
                }
                @if (entry.storyQuests.length > 0) {
                <h3 class="section">{{ t('dungeon_select.info.story_quests_heading') }}</h3>
                <ul class="story-quests">
                    @for (quest of entry.storyQuests; track quest.id) {
                    <li class="row">
                        <span>
                            <span appAutoScrollLine>📜 {{ quest.title }}</span>
                            <small appAutoScrollLine>{{
                                t('dungeon_select.info.story_quest_detail', {
                                    floor: quest.mission.targetFloor,
                                    money: quest.reward.money,
                                    rp: quest.reward.rp,
                                })
                            }}</small>
                        </span>
                    </li>
                    }
                </ul>
                }
                @if (storyNotice(); as notice) {
                <p class="story-notice" role="status" aria-live="polite">{{ notice }}</p>
                }
                <h3 class="section">
                    {{
                        t(
                            onlineParty()
                                ? 'dungeon_select.info.party_online'
                                : 'dungeon_select.info.party_heading'
                        )
                    }}
                </h3>
                <ul class="rows">
                    @if (onlineParty()) {
                    <!-- Online expedition: the REAL entrants — you + connected
                         players. Partners/allies sit out of multiplayer runs. -->
                    @for (entrant of onlineEntrants(); track entrant.id) {
                    <li class="row">
                        <span>
                            {{ entrant.species }}
                            <!-- The run has one cap: anyone's first clear
                                 caps EVERY entrant (owner, 2026-10-05). Your
                                 own first clear makes it certain and marks
                                 each row; once you have cleared it only a
                                 teammate's record, which this client cannot
                                 read before the run starts, could bring it,
                                 so the rows stay plain and the note says so. -->
                            <small>{{ memberLevelLabel(entrant.level) }}</small>
                            @if (entrant.name) { <small>· {{ entrant.name }}</small> }
                        </span>
                        <span class="slot">{{ entrant.slot }}</span>
                    </li>
                    }
                    @if (entry.partyCapNote) {
                    <li class="row note">{{ entry.partyCapNote }}</li>
                    }
                    <li class="row note">{{ t('dungeon_select.info.party_online_note') }}</li>
                    } @else { @for (member of party(); track member.id) {
                    <li class="row">
                        <span>{{ member.species }} <small>{{ memberLevelLabel(member.level) }}</small></span>
                        <span class="slot">{{
                            t(member.partySlot === 0 ? 'dungeon_select.info.slot_leader' : 'dungeon_select.info.slot_ally')
                        }}</span>
                    </li>
                    } @empty {
                    <li class="row">{{ t('dungeon_select.info.party_none') }}</li>
                    } }
                </ul>
                <h3 class="section">{{ t('dungeon_select.info.bag_heading') }}</h3>
                <p class="confirm-meta">{{ bagSummary() }}</p>
            </section>
            }
            <!-- The confirm: pinned in the footer so Cancel, Enter and the
                 warning that decides between them never scroll out of view.
                 A top-level node (projection only sees those); it is hidden
                 rather than removed in list mode so the slot stays put. -->
            <div class="entry-confirm" pmdDialogFooter [hidden]="!info()">
                @if (info()) { @if (underLevel()) {
                <!-- Described-by from BOTH buttons: focus opens on Cancel,
                     so a screen reader reads the warning with the first
                     thing it lands on, and again from Enter. -->
                <p class="under-level" id="dungeon-entry-warning">
                    <span aria-hidden="true">⚠ </span>{{ underLevelLabel() }}
                </p>
                }
                @if (info(); as current) { @if (current.storyQuests.length > 0) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action story-action"
                    [attr.aria-disabled]="acceptingStoryQuests() ? 'true' : null"
                    [attr.aria-label]="
                        t('dungeon_select.info.story_quests_action_label', {
                            count: current.storyQuests.length,
                            dungeon: current.title,
                        })
                    "
                    (click)="acceptStoryQuests()">
                    {{
                        t('dungeon_select.info.story_quests_action', {
                            count: current.storyQuests.length,
                        })
                    }}
                </button>
                } }
                <div class="confirm-actions">
                    <button
                        #cancelButton
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-describedby]="underLevel() ? 'dungeon-entry-warning' : null"
                        (click)="back()">
                        {{ t('dungeon_select.info.cancel') }}
                    </button>
                    <button
                        #enterButton
                        type="button"
                        libGameBtn variant="secondary" class="action enter"
                        [attr.aria-describedby]="underLevel() ? 'dungeon-entry-warning' : null"
                        (click)="enter()">
                        {{ t('dungeon_select.info.enter') }}
                    </button>
                </div>
                }
            </div>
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
            /* The scoped panel's caption (doc 41 §7.1). One line, panned
               rather than ellipsed like every sentence here (#211) — a shut
               region's reason is the thing a stuck player opened it for.
               Screen space, so the box is stated: 1, not 0.625, because a
               reason can carry a dash the game font lacks. */
            .region-note {
                display: flex;
                align-items: baseline;
                gap: 8px;
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .region-band {
                flex: none;
                opacity: 0.8;
            }

            .region-line {
                min-width: 0;
                white-space: nowrap;
                color: var(--pmd-info);
            }

            .region-note.shut .region-line {
                color: var(--pmd-gold-bright);
            }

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
                color: var(--pmd-info);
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
                color: var(--pmd-ok);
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
                color: var(--pmd-info);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            /* The info pane's facts: a label column and a value column.
               Screen space, so every line states its box (the values carry
               an en dash and a slash the game font may lack — 1, not
               0.625, for the same reason as the rows above). */
            .facts {
                display: grid;
                grid-template-columns: auto 1fr;
                gap: 4px 12px;
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .fact {
                display: contents;
            }

            .fact dt {
                opacity: 0.8;
            }

            .fact dd {
                margin: 0;
                color: var(--pmd-info);
            }

            .rules {
                margin: 0 0 8px;
                padding-left: 18px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .rules li {
                margin-bottom: 2px;
            }

            .story-quests {
                list-style: none;
                margin: 0 0 8px;
                padding: 0;
            }

            .story-quests .row {
                display: block;
            }

            .story-quests small {
                display: block;
                margin-top: 2px;
                color: var(--pmd-info);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .entry-confirm {
                padding-top: 8px;
            }

            /* The under-level warning: amber AND a glyph AND a sentence, so
               nothing about it rests on colour (1.4.1). It wraps — it is the
               one line on this pane a player must read whole. */
            .under-level {
                margin: 0 0 8px;
                padding: 6px 8px;
                border: 1px solid var(--pmd-gold, rgba(255, 213, 79, 0.6));
                border-radius: 4px;
                background: rgba(255, 213, 79, 0.12);
                color: var(--pmd-gold-bright);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .confirm-actions {
                display: flex;
                justify-content: space-between;
            }

            .action {
                padding: 6px 14px;
            }

            .action.enter {
                background: rgba(128, 216, 255, 0.25);
            }

            .story-action {
                margin-bottom: 8px;
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .story-notice {
                margin: 0 0 8px;
                color: var(--pmd-info);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
        `,
    ],
})
export class DungeonSelectDialogComponent {
    private readonly dialogRef = inject<DialogRef<DungeonDef | undefined>>(DialogRef);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly storyQuestService = inject(StoryQuestService);
    private readonly save = inject(SaveService);
    private readonly raidSchedule = inject(RaidScheduleService);
    private readonly session = inject(PartySessionService);
    private readonly trans = inject(TranslationService);
    private readonly data = inject<DungeonSelectDialogData | null>(DIALOG_DATA, { optional: true });

    /**
     * The one region the world map opened this for, or undefined for the
     * whole gate. Resolved once: a dialog is opened FOR a region and never
     * changes which.
     */
    private readonly scopedRegion: RegionDef | undefined = this.data?.regionId
        ? getRegion(this.data.regionId)
        : undefined;

    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /** dungeonId → accepted-mission count, loaded once on open. */
    private readonly missionCounts = signal<Record<string, number>>({});
    /** The entry whose info pane is open, or null for the list. */
    protected readonly entry = signal<EntryTarget | null>(null);
    /** Story missions that can be taken now, refreshed from the unlock web. */
    private readonly storyQuests = signal<StoryQuestDef[]>([]);
    protected readonly acceptingStoryQuests = signal(false);
    protected readonly storyNotice = signal('');
    protected readonly party = signal<PmdRosterEntry[]>([]);
    /** Resolves once `party` holds the save's party, not the empty default. */
    private readonly partyLoaded: Promise<void>;
    protected readonly bagSummary = signal('');

    /** Opened straight onto the Pit's or the Raid's pane, with no list behind it. */
    private readonly standalone = this.data?.entry ?? null;
    /** The list's cursor when the pane opened, so Cancel puts it back there. */
    private listCursor = 0;
    private releaseClaim: (() => void) | null = null;

    private readonly list = viewChild(PmdCursorListDirective);
    private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');
    private readonly enterButton = viewChild<ElementRef<HTMLButtonElement>>('enterButton');

    /** Online expedition: the confirm panel shows real entrants, not the roster. */
    protected readonly onlineParty = computed(
        () => this.session.isActive() && this.session.peers().length > 0,
    );

    /** You + every connected player (allies sit out of multiplayer runs). */
    protected readonly onlineEntrants = computed(() => {
        const leader = this.party().find(m => m.partySlot === 0);
        const you = {
            id: 'self',
            species: leader?.species ?? this.t('dungeon_select.info.your_leader'),
            level: leader?.level ?? 1,
            name: '',
            slot: this.t('dungeon_select.info.slot_you'),
        };
        const peers = this.session.peers().map(p => ({
            id: p.peerId,
            species: p.species,
            level: p.level ?? 1,
            name: p.name,
            slot: this.t('dungeon_select.info.slot_online'),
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
        // On the map the Pit and the Raid are NODES (doc 41 §2.3); a region's
        // list does not repeat them.
        if (this.scopedRegion) return out;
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
        const scoped = this.scopedRegion;
        // Scoped (doc 41 §7.1): one region's contents with no header row
        // above them — the region is the panel's title.
        if (scoped) return this.regionContents(scoped);
        const out: GateRow[] = [...this.specialRows()];
        for (const region of REGIONS) {
            const open = this.progress.isRegionArrived(region.id);
            const expanded = this.isExpanded(region.id, open);
            out.push(this.regionRow(region, open, expanded));
            if (expanded) out.push(...this.regionContents(region));
        }
        return out;
    });

    /**
     * A region's rows under its header: its spine dungeons, then each of its
     * lateral routes with that route's dungeons under it. The one builder
     * for both the flat gate and the map's scoped panel, so the two cannot
     * disagree about what is in a region.
     */
    private regionContents(region: RegionDef): GateRow[] {
        const out: GateRow[] = [];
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
        return out;
    }

    /**
     * The scoped panel's heading and caption (doc 41 §7.1) — what the
     * region's header row said, now that the region is the whole panel.
     */
    protected readonly scope = computed(() => {
        const region = this.scopedRegion;
        if (!region) return null;
        const open = this.progress.isRegionArrived(region.id);
        const row = this.regionRow(region, open, true);
        return {
            name: row.label,
            open,
            band: row.band,
            // Open: tiers + how much is open. Shut: the rumour, then why.
            line: open ? `${row.level} · ${row.blurb}` : `${row.blurb} ${row.level}`,
        };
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
    protected readonly listLabel = computed(() => {
        const scoped = this.scope();
        return scoped
            ? this.t('dungeon_select.list_region', {
                  region: scoped.name,
                  total: this.rows().length,
              })
            : this.t('dungeon_select.list', { total: this.rows().length });
    });

    constructor() {
        void this.loadMissionCounts();
        void this.loadRaidClaim();
        // Re-evaluate the web on open (doc 21 §2). Beats, clears and rank all
        // move from places that do not know this dialog exists, so the gate
        // is where the answer is asked for — and it can only ever ADD doors
        // (ProgressService.applyUnlocks unions), so a late refresh is late,
        // never wrong.
        void this.progression.refresh();
        void this.loadStoryQuests();
        // Loaded on open rather than on choose(): the info pane is one
        // keypress away and must not render an empty party for a frame.
        this.partyLoaded = this.save.getParty().then(party => this.party.set(party));

        // Escape and a backdrop tap are Cancel while the pane is up — back to
        // the list, not out of the gate. `disableClose` is what stops the CDK
        // closing the whole dialog on them first (see `openInfo`).
        this.dialogRef.keydownEvents.pipe(takeUntilDestroyed()).subscribe(event => {
            if (event.key !== 'Escape' || !this.entry() || hasModifierKey(event)) return;
            event.preventDefault();
            this.back();
        });
        this.dialogRef.backdropClick.pipe(takeUntilDestroyed()).subscribe(() => {
            if (this.entry()) this.back();
        });
        inject(DestroyRef).onDestroy(() => this.releaseInput());

        if (this.standalone) this.openInfo({ kind: this.standalone });
    }

    // ─── Why a door is shut (doc 21 §4.3) ───

    /**
     * A `LockReason` as a sentence — the one helper the world map's info
     * card shares (doc 41 §8), so both surfaces give a shut door the same
     * reason. See `lockReasonLabel` for why ids never reach the player.
     */
    protected reasonLabel(reason: LockReason | null): string {
        return lockReasonLabel(reason, (key, params) => this.t(key, params));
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

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }

    /** Boss identity is a mystery until the first clear (doc 08 §1 silhouette). */
    protected bossLabel(row: DungeonRow): string {
        return row.cleared ? `Boss: ${row.def.boss.species}` : 'Boss: ???';
    }

    /** The pit opens once the first dungeon proves the loop. */
    private readonly pitUnlocked = computed(() => this.progress.isCleared('tiny-woods'));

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

    private async loadRaidClaim(): Promise<void> {
        // Resolve the week first: "already claimed" is meaningless until we
        // know WHICH week we are asking about, and the server may disagree
        // with this device's clock.
        try {
            const week = await this.raidSchedule.resolve();
            this.raidClaimed.set(await this.save.hasClaimedRaid(week.weekKey));
        } catch {
            /* the row still shows; it just cannot say "claimed" */
        }
    }

    /**
     * One activation path for every row of the list. A group row folds; every
     * other row opens its info pane — the Pit and the Raid included, which
     * used to enter on this one press. The Pit and the Raid still close with
     * an id-only sentinel (`PIT_ID` / `RAID_ID`) that the hub routes to its
     * own launch, rather than a registry def.
     */
    protected choose(row: GateRow): void {
        if (row.kind === 'region' || row.kind === 'route') {
            this.expandedOverride.update(state => ({
                ...state,
                [row.groupId]: !row.expanded,
            }));
            return;
        }
        // The row's own index, not the list's cursor: a tap does not focus
        // a button on every browser (Safari), so the cursor can be elsewhere.
        this.listCursor = Math.max(0, this.rows().findIndex(r => r.id === row.id));
        // Negated against 'dungeon' rather than tested for each special:
        // SpecialRow's own discriminant is a union, so excluding 'pit' and
        // then 'raid' one at a time never narrows the union away.
        if (row.kind !== 'dungeon') {
            this.openInfo({ kind: row.kind === 'pit' ? 'pit' : 'raid' });
            return;
        }
        if (!row.unlocked) return;
        this.openInfo({ kind: 'dungeon', row });
    }

    /**
     * Step one of two: the info pane. Nothing is entered here — see the
     * class header for the input rules the claim brings with it.
     */
    private openInfo(target: EntryTarget): void {
        this.entry.set(target);
        this.storyNotice.set('');
        this.dialogRef.disableClose = true;
        this.releaseInput();
        this.releaseClaim = this.dialogs.claimInput({
            element: this.host.nativeElement,
            cancel: () => this.back(),
            guardConfirm: true,
        });
        void this.loadBagSummary();
        // Focus waits for the party: whether the team is under-levelled is
        // what decides between Cancel and Enter, and the party is still
        // loading when the map opens a pane straight away.
        void this.partyLoaded.then(() => {
            afterNextRender(
                {
                    write: () => {
                        if (this.entry() !== target) return;
                        const button = this.underLevel() ? this.cancelButton() : this.enterButton();
                        button?.nativeElement.focus();
                    },
                },
                { injector: this.injector },
            );
        });
    }

    /** Cancel, B, Escape: back to the list — or out, with no list behind. */
    protected back(): void {
        if (!this.entry()) return;
        if (this.standalone) {
            this.dialogRef.close(undefined);
            return;
        }
        this.releaseInput();
        this.entry.set(null);
        this.dialogRef.disableClose = false;
        const cursor = this.listCursor;
        afterNextRender(
            {
                write: () => {
                    const list = this.list();
                    list?.moveTo(cursor);
                    list?.focusCursor();
                },
            },
            { injector: this.injector },
        );
    }

    /** Step two: the explicit confirm. */
    protected enter(): void {
        const info = this.info();
        if (info) this.dialogRef.close(info.result);
    }

    /** Take every currently available story quest for this dungeon. */
    protected async acceptStoryQuests(): Promise<void> {
        if (this.acceptingStoryQuests()) return;
        const quests = this.info()?.storyQuests ?? [];
        if (quests.length === 0) return;

        this.acceptingStoryQuests.set(true);
        try {
            for (const quest of quests) {
                const result = await this.storyQuestService.accept(quest);
                this.storyNotice.set(this.storyQuestService.notice(result, quest.title));
                // SaveService checks this before writing, so a parked run or a
                // full board leaves the remaining quests available for later.
                if (result === 'expedition' || result === 'full') break;
            }
            await Promise.all([this.loadMissionCounts(), this.loadStoryQuests()]);
        } finally {
            this.acceptingStoryQuests.set(false);
        }
    }

    private releaseInput(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    private async loadBagSummary(): Promise<void> {
        const [bag, cap] = await Promise.all([this.save.getBag(), this.save.getBagCap()]);
        const items = bag.reduce((sum, e) => sum + e.qty, 0);
        // Slots, not rows: 120 Oran Berries are two (doc 57 §3)
        this.bagSummary.set(
            this.t('dungeon_select.info.bag_summary', { used: rowSlotsUsed(bag), cap, items }),
        );
    }

    private storyQuestsFor(dungeonId: string): StoryQuestDef[] {
        return this.storyQuests().filter(quest => quest.mission.dungeonId === dungeonId);
    }

    private async loadStoryQuests(): Promise<void> {
        try {
            const [missions, profile] = await Promise.all([
                this.save.getMissions(),
                this.save.getProfile(),
            ]);
            const unlockState = await this.progression.refresh();
            const unlockedIds = unlockState
                ? [...unlockState.dungeons]
                : DUNGEON_REGISTRY.filter(dungeon => this.progress.isUnlocked(dungeon.id)).map(
                      dungeon => dungeon.id,
                  );
            const clearedIds = DUNGEON_REGISTRY.filter(dungeon =>
                this.progress.isCleared(dungeon.id),
            ).map(dungeon => dungeon.id);
            const storyIds = (status: (id: string) => boolean) =>
                missions
                    .filter(mission => mission.id.startsWith('story-') && status(mission.status))
                    .map(mission => mission.id.replace(/^story-/, ''));
            this.storyQuests.set(
                availableStoryQuests({
                    tutorialSettled: tutorialSettled(profile.story),
                    unlockedIds,
                    clearedIds,
                    rankTier: rankForRp(profile.rankPoints).tier,
                    storyFlags: profile.storyFlags,
                    claimedQuestIds: storyIds(status => status === 'claimed'),
                    acceptedQuestIds: storyIds(status => status !== 'claimed'),
                }),
            );
        } catch {
            // The entry pane remains usable when a profile is unavailable;
            // story actions appear on the next successful refresh.
        }
    }

    // ─── The info pane ───

    /** Every level the team entering would bring: the entrants online, else the party. */
    private readonly teamLevels = computed(() =>
        this.onlineParty()
            ? this.onlineEntrants().map(entrant => entrant.level)
            : this.party().map(member => member.level),
    );

    protected readonly teamTop = computed(() => teamTopLevel(this.teamLevels()));

    protected readonly underLevel = computed(() => {
        const info = this.info();
        return !!info && isUnderLevel(this.teamTop(), info.recommended);
    });

    protected readonly underLevelLabel = computed(() => {
        const info = this.info();
        if (!info || info.recommended === null) return '';
        return this.t(
            info.kind === 'raid'
                ? 'dungeon_select.info.under_level_raid'
                : 'dungeon_select.info.under_level',
            { team: this.teamTop() ?? 0, recommended: info.recommended },
        );
    });

    protected levelLabel(level: number): string {
        return this.t('dungeon_select.info.member_level', { level });
    }

    /**
     * A member's level in the pane: over the first-clear cap it names both
     * numbers and says "capped" in words, so the row reads the same with no
     * colour or styling at all.
     */
    protected memberLevelLabel(level: number): string {
        const cap = this.info()?.levelCap ?? null;
        if (cap === null || level <= cap) return this.levelLabel(level);
        return this.t('dungeon_select.info.member_level_capped', { level, cap });
    }

    /**
     * What the first-clear cap does here: to your party, or online to every
     * entrant — partners stay home, and any entrant's first clear caps
     * everyone, you included (`partyFirstClearCapPreview`).
     */
    private firstClearPreview(row: DungeonRow): PartyFirstClearCapPreview | null {
        if (this.onlineParty()) {
            return partyFirstClearCapPreview(row.def, row.cleared, this.onlineEntrants());
        }
        const solo = firstClearCapPreview(row.def, row.cleared, this.party());
        return solo && { ...solo, certain: true };
    }

    /**
     * The pane's first-clear lines (doc 02 §3.1): the cap, who it touches, the
     * terms — in the conditional when only a teammate's first clear could
     * bring it.
     */
    private firstClearRules(cap: PartyFirstClearCapPreview): string[] {
        const names = cap.affected
            .map(member =>
                this.t('dungeon_select.info.first_clear.member', {
                    species: member.species,
                    level: member.ownLevel,
                }),
            )
            .join(', ');
        const affects =
            cap.affected.length === 0
                ? this.t('dungeon_select.info.first_clear.affects_none')
                : cap.certain
                  ? this.t('dungeon_select.info.first_clear.affects', { level: cap.level, names })
                  : this.t('dungeon_select.info.first_clear.affects_party', { level: cap.level, names });
        return [
            cap.certain
                ? this.t('dungeon_select.info.first_clear.rule', { level: cap.level })
                : this.t('dungeon_select.info.first_clear.rule_party', { level: cap.level }),
            affects,
            this.t('dungeon_select.info.first_clear.terms', {
                min: BALANCE.firstClearCapMinRecommendedLevel,
            }),
        ];
    }

    /** Online: why the party is, or may be, capped. Solo has nothing to add. */
    private partyCapNote(cap: PartyFirstClearCapPreview | null): string | null {
        if (!cap || !this.onlineParty()) return null;
        return cap.certain
            ? this.t('dungeon_select.info.first_clear.party_self', { level: cap.level })
            : this.t('dungeon_select.info.first_clear.party_any', { level: cap.level });
    }

    protected readonly info = computed<EntryInfo | null>(() => {
        const target = this.entry();
        if (!target) return null;
        if (target.kind === 'dungeon') return this.dungeonInfo(target.row);
        return target.kind === 'pit' ? this.pitInfo() : this.raidInfo();
    });

    private fact(key: string, value: string): EntryFact {
        return { label: this.t(`dungeon_select.info.label.${key}`), value };
    }

    /** Boss type and weaknesses — only for a boss the player may already name. */
    private matchupFacts(species: string): EntryFact[] {
        const matchup = bossMatchup(species);
        if (!matchup) return [];
        const facts = [this.fact('boss_type', matchup.types.join(' / '))];
        if (matchup.weakTo.length > 0) facts.push(this.fact('weak_to', matchup.weakTo.join(', ')));
        return facts;
    }

    private dungeonInfo(row: DungeonRow): EntryInfo {
        const recommended = recommendedLevelFor(row.def);
        const cap = this.firstClearPreview(row);
        const boss = row.def.boss;
        const bossValue = !row.cleared
            ? this.t('dungeon_select.info.value.boss_hidden', { level: row.bossLv })
            : (boss.count ?? 1) > 1
              ? this.t('dungeon_select.info.value.boss_swarm', {
                    species: boss.species,
                    count: boss.count ?? 1,
                    level: row.bossLv,
                })
              : this.t('dungeon_select.info.value.boss', { species: boss.species, level: row.bossLv });
        return {
            kind: 'dungeon',
            result: row.def,
            title: row.def.displayName,
            band: this.t('dungeon_select.info.band', { band: row.band }),
            recommended,
            levelCap: cap?.certain ? cap.level : null,
            partyCapNote: this.partyCapNote(cap),
            facts: [
                this.fact('recommended', this.t('dungeon_select.info.value.recommended', { level: recommended })),
                this.fact(
                    'enemies',
                    this.t('dungeon_select.info.value.enemies', { min: row.levelMin, max: row.levelMax }),
                ),
                this.fact('floors', this.t('dungeon_select.info.value.floors', { floors: row.def.floors })),
                this.fact('boss', bossValue),
                // The boss is a silhouette until the first clear (doc 08
                // §1), and its types would name it — so they wait too.
                ...(row.cleared ? this.matchupFacts(boss.species) : []),
            ],
            rules: cap ? this.firstClearRules(cap) : [],
            storyQuests: this.storyQuestsFor(row.def.id),
        };
    }

    private pitInfo(): EntryInfo {
        return {
            kind: 'pit',
            result: { id: PIT_ID } as unknown as DungeonDef,
            title: PIT_NAME,
            band: this.t('dungeon_select.pit_band'),
            recommended: null,
            levelCap: null,
            partyCapNote: null,
            facts: [
                this.fact('floors', this.t('dungeon_select.info.value.floors_endless')),
                this.fact(
                    'entry_level',
                    this.t('dungeon_select.info.value.pit_level', { level: PIT_ENTRY_LEVEL }),
                ),
                this.fact(
                    'boss',
                    this.t('dungeon_select.info.value.pit_boss', { interval: PIT_BOSS_INTERVAL }),
                ),
            ],
            rules: [
                this.t('dungeon_select.info.pit_rule.copies', { level: PIT_ENTRY_LEVEL }),
                this.t('dungeon_select.info.pit_rule.segments', { floors: PIT_SEGMENT_FLOORS }),
                this.t('dungeon_select.info.pit_rule.items'),
            ],
            storyQuests: [],
        };
    }

    private raidInfo(): EntryInfo {
        const week = this.raidSchedule.current() ?? this.raidSchedule.localWeek();
        const boss = week.raid.boss;
        const recommended = raidRecommendedLevel();
        const claimed = this.raidClaimed();
        return {
            kind: 'raid',
            result: { id: RAID_ID } as unknown as DungeonDef,
            title: this.raidName(),
            band: this.t(claimed ? 'dungeon_select.raid_band_claimed' : 'dungeon_select.raid_band'),
            recommended,
            levelCap: null,
            partyCapNote: null,
            facts: [
                this.fact('recommended', this.t('dungeon_select.info.value.recommended', { level: recommended })),
                this.fact(
                    'enemies',
                    this.t('dungeon_select.info.value.enemies', {
                        min: this.raidLevels.min,
                        max: this.raidLevels.max,
                    }),
                ),
                this.fact('floors', this.t('dungeon_select.info.value.floors', { floors: RAID_FLOORS })),
                this.fact(
                    'boss',
                    this.t('dungeon_select.info.value.boss_shiny', {
                        species: boss,
                        level: this.raidLevels.boss,
                    }),
                ),
                // A raid names its legendary up front — it is the headline.
                ...this.matchupFacts(boss),
            ],
            rules: [
                this.t(
                    claimed ? 'dungeon_select.info.raid_rule.claimed' : 'dungeon_select.info.raid_rule.claim',
                    { boss },
                ),
                this.t('dungeon_select.info.raid_rule.hp'),
                this.t('dungeon_select.info.raid_rule.enrage', {
                    percent: Math.round(BALANCE.raidBossEnrageAtHpFraction * 100),
                }),
            ],
            storyQuests: [],
        };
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
