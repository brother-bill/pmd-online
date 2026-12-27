import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    DOJO_BELTS,
    DOJO_BOUTS,
    DOJO_RULESETS,
    dojoBoutUnlocked,
    getDojoRuleset,
} from '../../../../../shared/config/dojo/dojo.config';
import type { DojoBout } from '../../../../../shared/config/dojo/dojo.config';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { sparTally } from '../../../../../shared/lib/records/dojo-tickets';
import type { DojoSparTally, PmdDojoRecord } from '../../../../../shared/lib/records/dojo-tickets';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective, LibInfoTipComponent } from '@singularity/ngx-ui';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { DojoPrizeWallComponent } from './dojo-prize-wall.component';

type DojoTab = 'mazes' | 'spar' | 'belts' | 'prizes';

/** What the dialog closes with: which bout, and under which terms. */
export interface DojoBoutChoice {
    boutId: string;
    /** Open mat — no level sync, own bag, nothing earned (doc 25 §5.1). */
    unrestricted: boolean;
}

/**
 * What the dialog closes with. The Colosseum is not Marowak's dojo and has
 * no tab here (owner 2026-10-27): the arena building on the Guild Grounds,
 * through Hitmonchan at its gate, is the way in (doc 64 §7).
 */
export type DojoChoice = DojoBoutChoice;

/**
 * The Marowak Dojo (doc 19 §1, T5a).
 *
 * Four tabs: **Mazes** (the belt ladder of solo bouts against the town's
 * cast), **Spar** (this save's spar record, wins, losses and draws, and the
 * one line that sends the player to where sparring starts: the Spar tab of
 * Play Together, the party dialog, which the town feature does not import),
 * **Belts** (the ladder as a page: what each belt opened, and the
 * first-clear prizes) and **Prizes** (what the tickets buy,
 * `DojoPrizeWallComponent`).
 *
 * Closing with a `DojoBoutChoice` starts that bout on those terms; closing
 * with undefined walks away.
 *
 * WCAG 2.2 AA: real `tablist`/`tab` semantics, every row a focusable
 * button with its own accessible name, the ruleset spelled out as text on
 * every row (a locked row must never be locked by colour alone), and the
 * ticket state announced in a live region.
 *
 * ## Only the ladder and the prizes are choosers (doc 29 §7a / §7b)
 *
 * The Mazes tab is an `appPmdCursorList` — a bout row is three stated lines
 * and ONE button, so not a grid — windowed with `pageSize="auto"` under an
 * `app-pmd-cursor-rail`, and so is the prize wall. Belts is not a chooser at
 * all: nothing on those rows can be pressed, and a cursor on a row that
 * selects nothing is the thing §8 fences (which is why the prizes a ticket
 * buys have a tab of their own). So `[scroll]` is BOUND — `none` on the two
 * lists, which window themselves, and `body` on the reading tabs, where the frame
 * scrolls as it always did. That is the same two-mode shape the dungeon
 * gate uses for its confirm panel and the register for its sub-panels.
 *
 * A locked bout keeps a focusable button rather than an inert `<span>`
 * (§3.2): a row that cannot take focus breaks the cursor's "index n is row
 * n", and the belt it wants is exactly what a planning player reads. It
 * carries `aria-disabled` and `fight()` guards the press.
 *
 * ## A short screen keeps three rows (hub UI audit 2026-11-06)
 *
 * Over the ladder sit two paragraphs, the Open mat toggle with its sentence
 * and the tickets line. On an 844x390 phone those filled the pane and the
 * window settled on ONE row ("Page 1 / 7"). On a short screen
 * (`UI_SHORT_SCREEN_QUERY`) they fold into one line: the Open mat toggle,
 * the tickets, and an ngx-ui info tip holding the two paragraphs and the
 * Open mat sentence. A screen reader still hears all three as the tip's
 * description, and the toggle states itself (✓ and `aria-pressed`). The
 * frame then takes the full height it may and the ladder's pane takes what
 * the line leaves, and its rows sit a little tighter, so the window
 * measures three rows down to a 640x360 phone rather than the 52dvh cap's
 * one or two. A tall screen, a phone held upright included, is
 * unchanged.
 */
@Component({
    selector: 'app-dojo-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        LibInfoTipComponent,
        DojoPrizeWallComponent,
    ],
    host: {
        '[class.short]': 'short()',
    },
    template: `
        <!-- The ladder and the prizes window their rows and nothing scrolls;
             the reading tabs are prose and the body owns them (doc 29 §7b).
             On a phone the prizes take what the title and the tabs leave, so
             the balance, the result and the rows are one screen. -->
        <app-pmd-dialog-frame
            [label]="t('story.dojo.title')"
            [scroll]="windowed() ? 'none' : 'body'"
            [fillBody]="tab() === 'prizes' ? 'rest' : 'screen'">
            <h2 class="title" pmdDialogHeader>{{ t('story.dojo.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                [ariaLabel]="t('story.dojo.title')" />

            <div
                class="tab-panel"
                [class.list-tab]="windowed()"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (tab() === 'mazes') {
                @if (!short()) {
                <p class="lede">{{ t('story.dojo.mazes.lede') }}</p>
                <!-- Level sync is stated HERE as well as in the pre-bout
                     brief: a rule that only appears at the door is one the
                     player cannot plan a team around. -->
                <p class="lede">{{ t('story.dojo.mazes.sync-lede') }}</p>
                }
                <!-- On a short screen, ONE line: the toggle, the tickets and
                     the info tip the prose folded into (see the class doc).
                     Elsewhere this wrapper is display: contents and the two
                     lines stack as they always did. -->
                <div class="mazes-bar" [class.compact]="short()">
                <!-- Open mat: the same fights with the cap switched off, for
                     a player who wants their build tested rather than
                     levelled down. aria-pressed (not colour) carries the
                     state, and the consequence is spelled out beside it (in
                     the info tip, on a short screen). -->
                <p class="open-mat">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        [attr.aria-pressed]="openMat()"
                        (click)="toggleOpenMat()">
                        {{ openMat() ? '✓ ' : '' }}{{ t('story.dojo.mazes.open-mat') }}
                    </button>
                    @if (!short()) {
                    <span class="open-mat-note">{{ openMatNote() }}</span>
                    }
                </p>
                <p class="tickets" role="status" aria-live="polite">
                    {{ t('story.dojo.mazes.tickets', { tickets: tickets(), remaining: remaining() }) }}
                </p>
                @if (short()) {
                <!-- The spaces between the paragraphs are for the tip's
                     DESCRIPTION, which is read from the closed (hidden)
                     bubble's text, where display: block parts nothing. -->
                <lib-info-tip class="about" [label]="t('story.dojo.mazes.about')">
                    <span class="tip-para">{{ t('story.dojo.mazes.lede') }}</span>&ngsp;
                    <span class="tip-para">{{ t('story.dojo.mazes.sync-lede') }}</span>&ngsp;
                    <span class="tip-para">{{ openMatNote() }}</span>
                </lib-info-tip>
                }
                </div>
                <div class="pane">
                    <ul
                        class="rows ladder"
                        [appPmdCursorList]="bouts"
                        pageSize="auto"
                        #list="appPmdCursorList"
                        [ariaLabel]="t('story.dojo.mazes.lede')">
                        @for (slot of list.window(); track slot.item.id) { @let bout = slot.item;
                        <li class="row" [appPmdCursorRow]="slot">
                            <span class="lines">
                                <span class="row-title" appAutoScrollLine>
                                    {{ boutName(bout) }}
                                    @if (clears(bout) > 0) {
                                    <small class="won">{{ t('story.dojo.mazes.won', { count: clears(bout) }) }}</small>
                                    }
                                </span>
                                <span class="row-detail" appAutoScrollLine>{{ rulesetLine(bout) }}</span>
                                <span class="row-detail" appAutoScrollLine>{{ teamLine(bout) }}</span>
                            </span>
                            <!-- aria-disabled, never [disabled]: a locked bout
                                 stays focusable so cursor index n is row n, and
                                 the belt it wants is what a planning player
                                 came to read. fight() guards the press. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [class.locked]="!unlocked(bout)"
                                [attr.aria-disabled]="unlocked(bout) ? null : 'true'"
                                [attr.aria-label]="boutAria(bout)"
                                [attr.aria-current]="slot.active ? 'true' : null"
                                [attr.tabindex]="slot.active ? 0 : -1"
                                (pointerenter)="hoverRow($event, list, slot.index)"
                                (focus)="list.pointTo(slot.index)"
                                (click)="fight(bout)">
                                {{ boutAction(bout) }}
                            </button>
                        </li>
                        }
                    </ul>
                    <app-pmd-cursor-rail [list]="list" />
                </div>
                } @else if (tab() === 'spar') {
                <!-- Nothing here is pressable, so nothing takes a cursor;
                     the tab strip keeps focus, and the body scrolls. -->
                <p class="lede">{{ t('story.dojo.spar.start') }}</p>
                @let tally = sparRecord();
                <h3 class="spar-heading" id="dojo-spar-record">{{ t('story.dojo.spar.record') }}</h3>
                <dl class="spar-record" aria-labelledby="dojo-spar-record">
                    <div class="tally">
                        <dt>{{ t('story.dojo.spar.wins') }}</dt>
                        <dd>{{ tally.wins }}</dd>
                    </div>
                    <div class="tally">
                        <dt>{{ t('story.dojo.spar.losses') }}</dt>
                        <dd>{{ tally.losses }}</dd>
                    </div>
                    <div class="tally">
                        <dt>{{ t('story.dojo.spar.draws') }}</dt>
                        <dd>{{ tally.draws }}</dd>
                    </div>
                </dl>
                @if (tally.wins + tally.losses + tally.draws === 0) {
                <p class="lede empty">{{ t('story.dojo.spar.empty') }}</p>
                }
                <p class="lede">{{ t('story.dojo.spar.claimed') }}</p>
                } @else if (tab() === 'prizes') {
                <app-dojo-prize-wall [(record)]="record" />
                } @else {
                <p class="lede">{{ t('story.dojo.belts.lede') }}</p>
                <ul class="rows">
                    @for (belt of belts; track belt) {
                    <li class="row">
                        <span class="row-title">
                            {{ beltName(belt) }}
                            <small class="won">
                                {{
                                    held(belt)
                                        ? t('story.dojo.belts.held')
                                        : t('story.dojo.belts.not-held')
                                }}
                            </small>
                        </span>
                        <span class="row-detail">{{ beltOpensLine(belt) }}</span>
                    </li>
                    }
                </ul>
                <p class="lede">{{ t('story.dojo.belts.prizes') }}</p>
                <ul class="rows">
                    @for (bout of boutsWithPrizes; track bout.id) {
                    <li class="row">
                        <span class="row-title">{{ boutName(bout) }}</span>
                        <span class="row-detail">
                            {{
                                t('story.dojo.belts.prize', {
                                    item: itemName(bout.firstClearItem!.itemId),
                                    qty: bout.firstClearItem!.qty
                                })
                            }}
                        </span>
                    </li>
                    }
                </ul>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                margin: 0 0 6px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
                margin-bottom: 8px;
            }

            /* A floor rather than a fixed height: the ladder states its own
               box below (.pane), and the reading tabs are prose the frame
               body scrolls. The floor is what keeps a tab switch from
               collapsing the dialog to the height of two paragraphs. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                min-height: calc(40dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The ladder's box, stated HERE and not on the panel. A measured
               window cannot be derived from the rows it measures (doc 29
               §3.6) — that is circular and settles on one row — but definite
               is the whole requirement, and a definite pane leaves the
               reading tabs content-sized. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(300px * var(--ui-font-scale, 1));
                max-height: calc(52dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The prize wall's box, definite for the same reason: three rows
               under the balance and the result. */
            app-dojo-prize-wall {
                height: calc(270px * var(--ui-font-scale, 1));
                max-height: calc(58dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .lede {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
            }

            .lede.empty {
                opacity: 0.7;
                font-style: italic;
            }

            .spar-heading {
                margin: 4px 0 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                font-weight: normal;
            }

            /* Three tallies side by side, each a label over its count; they
               wrap rather than clip if a language runs long. */
            .spar-record {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin: 0 0 10px;
            }

            .tally {
                flex: 1 1 0;
                min-width: calc(80px * var(--ui-font-scale, 1));
                padding: 6px 8px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
            }

            .tally dt {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            .tally dd {
                margin: 2px 0 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .tickets {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .open-mat {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 0 0 8px;
            }

            .open-mat .tiny {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 8px;
                flex: none;
            }

            .open-mat-note {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            /* A tall screen: no box of its own, so the toggle and the
               tickets stack exactly as they did before the short layout. */
            .mazes-bar {
                display: contents;
            }

            /* A short screen: the toggle, the tickets and the info tip on
               one line. The tickets take the slack and wrap rather than
               clip if a language runs long. */
            .mazes-bar.compact {
                display: flex;
                align-items: center;
                gap: 8px;
                margin: 0 0 4px;
            }

            /* The toggle a size slimmer, down to the target floor: 5px is
               as close as the focus ring (painted 5px in) allows, and a
               stated line box rather than the button's own. */
            .mazes-bar.compact .open-mat .tiny {
                padding: 5px 8px;
                min-height: var(--ui-target-min, 24px);
                line-height: 1.1;
            }

            /* The header's own bottom margin already parts it from the body;
               on a short screen the strip's extra 8px goes to the ladder. */
            :host(.short) .tabs {
                margin-bottom: 0;
            }

            .mazes-bar.compact .open-mat,
            .mazes-bar.compact .tickets {
                margin: 0;
            }

            .mazes-bar.compact .tickets {
                flex: 1 1 auto;
                min-width: 0;
                line-height: 1.2;
            }

            .mazes-bar.compact .about {
                flex: none;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* The info tip's paragraphs. They render in its bubble, outside
               this pane, but keep this component's style scope. */
            .tip-para {
                display: block;
            }

            .tip-para + .tip-para {
                margin-top: 0.5em;
            }

            /* A short screen: the frame takes the full height it may, and
               the ladder's pane takes whatever the one line above leaves
               instead of its 300px box capped at 52dvh (a measured window
               needs a definite box, and a flex share of a definite frame is
               one). The floor is one row's stride (see .rows.ladder .row),
               so the rail can never push the last row out. */
            :host(.short) app-pmd-dialog-frame {
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            :host(.short) .tab-panel.list-tab {
                flex: 1 1 auto;
                min-height: 0;
            }

            :host(.short) app-dojo-prize-wall {
                flex: 1 1 0;
                height: auto;
                max-height: none;
            }

            :host(.short) .tab-panel.list-tab .pane {
                flex: 1 1 0;
                height: auto;
                max-height: none;
                min-height: calc(39px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0 0 10px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            /* The windowed one: no margin under it (the rail sits there) and
               no gap — a gap is a stride the measurement has to account for
               and a row's own margin says the same thing more simply. */
            .rows.ladder {
                margin: 0;
                gap: 0;
            }

            .row {
                display: flex;
                flex-direction: column;
                gap: 2px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
                padding-bottom: 6px;
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1). The
               action moved BESIDE the three text lines rather than under
               them, which is what makes the row a fixed shape:

                 text    title 12 + ruleset 10 + team 10   = 32
                 button  10 x 1 + 12 padding + 2 border    = 24
                 row     max(32, 24) + 6 padding + 1 rule  = 39
                 stride  39 + 4 margin                     = 43 */
            .rows.ladder .row {
                flex-direction: row;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: calc(39px * var(--ui-font-scale, 1));
                padding: 3px 4px;
                margin-bottom: 4px;
            }

            /* A short screen tightens the stride, so a 640x360 phone (the
               shortest landscape the audit checks) holds three rows:

                 row     max(32, 24) + 4 padding + 1 rule  = 37
                 stride  37 + 2 margin                     = 39 */
            :host(.short) .rows.ladder .row {
                min-height: calc(37px * var(--ui-font-scale, 1));
                padding: 2px 4px;
                margin-bottom: 2px;
            }

            .rows.ladder .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.14);
            }

            .lines {
                display: flex;
                flex-direction: column;
                flex: 1;
                /* A flex item's automatic minimum is min-content, wide
                   enough to hold the whole unbroken line — without this the
                   ellipsis below never engages and the row grows. */
                min-width: 0;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window from what it measured.
               Both state their box, because a bout line can carry a species
               glyph Pokemon-MD does not have and 'normal' is re-rounded at
               every used font size (ui-scale.config.ts).
               The LADDER only — the belts and prizes lists below are not
               windowed and wrap freely. And not ellipsed: a bout's ruleset
               line is what a planning player came to read, so it pans
               instead (appAutoScrollLine, which owns the overflow). */
            .rows.ladder .row-title,
            .rows.ladder .row-detail {
                white-space: nowrap;
                line-height: 1;
            }

            .row-title {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row-detail {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }

            .rows.ladder .action {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1;
                padding: 6px 10px;
                white-space: nowrap;
            }

            /* Stated in words by boutAction(), never by the dimming alone
               (1.4.1) — the dimming is the third signal. */
            .rows.ladder .action.locked {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .won {
                margin-left: 6px;
                opacity: 0.75;
            }

            .locked {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.75;
            }
        `,
    ],
})
export class DojoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<DojoChoice | undefined>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(TownRecordsService);

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly PmdTab<DojoTab>[] = (['mazes', 'spar', 'belts', 'prizes'] as const).map(key => ({ key, label: this.tabLabel(key) }));
    protected readonly tab = signal<DojoTab>('mazes');
    /** The tab windows a cursor list, so the frame's body does not scroll. */
    protected readonly windowed = computed(() => this.tab() === 'mazes' || this.tab() === 'prizes');
    protected readonly bouts = DOJO_BOUTS;
    protected readonly belts = DOJO_BELTS;
    protected readonly boutsWithPrizes = DOJO_BOUTS.filter(bout => bout.firstClearItem);

    protected readonly record = signal<PmdDojoRecord | null>(null);
    protected readonly remaining = signal<number>(BALANCE.dojoTicketCapPerDay);
    /**
     * Open mat (doc 25 §5.1): fight the same team with level sync switched
     * off — your levels, your moves, your bag — for nothing. Off by default,
     * because the ladder is what the tab is FOR; the toggle is the escape
     * hatch for "I want to see what my build actually does".
     */
    protected readonly openMat = signal(false);

    /** A short screen: the prose over the ladder folds into an info tip. */
    protected readonly short = inject(PmdPointerMediaService).shortScreen;

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4). A phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    protected hoverRow(event: PointerEvent, list: { pointTo(i: number): void }, index: number): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    /** The button's word: Fight, or the belt it is waiting for. */
    protected boutAction(bout: DojoBout): string {
        return this.unlocked(bout)
            ? this.t('story.dojo.mazes.fight')
            : this.t('story.dojo.mazes.locked', { belt: this.beltName(bout.requiresBelt ?? '') });
    }

    protected boutAria(bout: DojoBout): string {
        return this.unlocked(bout)
            ? this.t('story.dojo.mazes.fight-a11y', { name: this.boutName(bout) })
            : `${this.boutName(bout)} — ${this.boutAction(bout)}`;
    }

    constructor() {
        void this.load();
    }

    private async load(): Promise<void> {
        const [record, remaining] = await Promise.all([
            this.records.dojo(),
            this.records.dojoTicketsRemainingToday(),
        ]);
        this.record.set(record);
        this.remaining.set(remaining);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** This save's spar record; an old save, or one not loaded yet, reads 0. */
    protected sparRecord(): DojoSparTally {
        return sparTally(this.record());
    }

    protected tickets(): number {
        return this.record()?.tickets ?? 0;
    }

    protected clears(bout: DojoBout): number {
        return this.record()?.clears[bout.id] ?? 0;
    }

    protected held(belt: string): boolean {
        return this.record()?.belts.includes(belt) ?? false;
    }

    protected unlocked(bout: DojoBout): boolean {
        return dojoBoutUnlocked(bout, this.record()?.belts ?? []);
    }

    protected beltName(belt: string): string {
        return belt ? this.t(`story.dojo.belt.${belt}`) : '';
    }

    protected tabLabel(tab: DojoTab): string {
        return this.t(`story.dojo.tab.${tab}`);
    }

    protected boutName(bout: DojoBout): string {
        return this.t(`story.dojo.bout.${bout.id}.name`);
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** The ruleset in words — every rule the arena will apply, spelled out. */
    protected rulesetLine(bout: DojoBout): string {
        const ruleset = getDojoRuleset(bout.ruleset);
        const hazards = [
            ruleset.pillars ? this.t('story.dojo.rule.pillars') : null,
            ruleset.water ? this.t('story.dojo.rule.water') : null,
            ruleset.traps ? this.t('story.dojo.rule.traps') : null,
        ].filter((entry): entry is string => entry !== null);
        return this.t('story.dojo.mazes.ruleset', {
            cap: ruleset.levelCap,
            hazards: hazards.length > 0 ? hazards.join(', ') : this.t('story.dojo.rule.bare'),
        });
    }

    /** Who is on the other side, and at what level. */
    protected teamLine(bout: DojoBout): string {
        return bout.team.map(member => `${member.species} Lv${member.level}`).join(' · ');
    }

    /** What earning this belt opens — the Gate, stated on the page. */
    protected beltOpensLine(belt: string): string {
        const opened = Object.values(DOJO_RULESETS)
            .filter(ruleset => ruleset.requiresBelt === belt)
            .map(ruleset => this.t(`story.dojo.ruleset.${ruleset.id}`));
        if (opened.length === 0) return this.t('story.dojo.belts.opens-nothing');
        return this.t('story.dojo.belts.opens', { rulesets: opened.join(', ') });
    }

    /** What Open mat does in its current state, in words. */
    protected openMatNote(): string {
        return this.openMat()
            ? this.t('story.dojo.mazes.open-mat-on')
            : this.t('story.dojo.mazes.open-mat-off');
    }

    protected toggleOpenMat(): void {
        this.openMat.update(on => !on);
    }

    /** Guarded, because a locked row stays focusable and pressable (§3.2). */
    protected fight(bout: DojoBout): void {
        if (!this.unlocked(bout)) return;
        this.dialogRef.close({ boutId: bout.id, unrestricted: this.openMat() });
    }
}
