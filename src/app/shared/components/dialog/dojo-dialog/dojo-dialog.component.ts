import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { getItemDef } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import {
    DOJO_BELTS,
    DOJO_BOUTS,
    DOJO_RULESETS,
    dojoBoutUnlocked,
    getDojoRuleset,
} from '../../../config/dojo.config';
import type { DojoBout } from '../../../config/dojo.config';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { ColosseumGateService } from '../../../../core/services/colosseum/colosseum-gate.service';
import type { PmdDojoRecord } from '../../../lib/economy/dojo-tickets';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

type DojoTab = 'mazes' | 'spar' | 'colosseum' | 'belts';

/** What the dialog closes with: which bout, and under which terms. */
export interface DojoBoutChoice {
    boutId: string;
    /** Open mat — no level sync, own bag, nothing earned (doc 25 §5.1). */
    unrestricted: boolean;
}

/** "Walk to the arena": the Colosseum tab's way out (doc 64 §7). */
export interface DojoColosseumChoice {
    kind: 'colosseum';
}

export type DojoChoice = DojoBoutChoice | DojoColosseumChoice;

export function isColosseumChoice(choice: DojoChoice | undefined): choice is DojoColosseumChoice {
    return !!choice && 'kind' in choice && choice.kind === 'colosseum';
}

/**
 * The Marowak Dojo (doc 19 §1, T5a).
 *
 * Three tabs: **Mazes** (the belt ladder of solo bouts against the town's
 * cast), **Spar** (player-versus-player, T5b — one authored line until it
 * lands, because an empty tab that says nothing reads as a bug), and
 * **Belts & Prizes** (the ladder as a page: what each belt opened and what
 * the next one costs).
 *
 * Closing with a `DojoBoutChoice` starts that bout on those terms; closing
 * with undefined walks away.
 *
 * WCAG 2.2 AA: real `tablist`/`tab` semantics, every row a focusable
 * button with its own accessible name, the ruleset spelled out as text on
 * every row (a locked row must never be locked by colour alone), and the
 * ticket state announced in a live region.
 *
 * ## Only the ladder is a chooser (doc 29 §7a / §7b)
 *
 * The Mazes tab is an `appPmdCursorList` — a bout row is three stated lines
 * and ONE button, so not a grid — windowed with `pageSize="auto"` under an
 * `app-pmd-cursor-rail`. Belts & Prizes is not a chooser at all: nothing on
 * those rows can be pressed, and a cursor on a row that selects nothing is
 * the thing §8 fences. So `[scroll]` is BOUND — `none` on the ladder, where
 * the list windows itself, and `body` on the reading tabs, where the frame
 * scrolls as it always did. That is the same two-mode shape the dungeon
 * gate uses for its confirm panel and the register for its sub-panels.
 *
 * A locked bout keeps a focusable button rather than an inert `<span>`
 * (§3.2): a row that cannot take focus breaks the cursor's "index n is row
 * n", and the belt it wants is exactly what a planning player reads. It
 * carries `aria-disabled` and `fight()` guards the press.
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
    ],
    template: `
        <!-- The ladder windows its rows and nothing scrolls; the reading
             tabs are prose and the body owns them (doc 29 §7b). -->
        <app-pmd-dialog-frame
            [label]="t('story.dojo.title')"
            [scroll]="tab() === 'mazes' ? 'none' : 'body'">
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
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (tab() === 'mazes') {
                <p class="lede">{{ t('story.dojo.mazes.lede') }}</p>
                <!-- Level sync is stated HERE as well as in the pre-bout
                     brief: a rule that only appears at the door is one the
                     player cannot plan a team around. -->
                <p class="lede">{{ t('story.dojo.mazes.sync-lede') }}</p>
                <!-- Open mat: the same fights with the cap switched off, for
                     a player who wants their build tested rather than
                     levelled down. aria-pressed (not colour) carries the
                     state, and the consequence is spelled out beside it. -->
                <p class="open-mat">
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="tiny"
                        [attr.aria-pressed]="openMat()"
                        (click)="toggleOpenMat()">
                        {{ openMat() ? '✓ ' : '' }}{{ t('story.dojo.mazes.open-mat') }}
                    </button>
                    <span class="open-mat-note">
                        {{
                            openMat()
                                ? t('story.dojo.mazes.open-mat-on')
                                : t('story.dojo.mazes.open-mat-off')
                        }}
                    </span>
                </p>
                <p class="tickets" role="status" aria-live="polite">
                    {{ t('story.dojo.mazes.tickets', { tickets: tickets(), remaining: remaining() }) }}
                </p>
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
                <p class="lede empty">{{ t('story.dojo.spar.empty') }}</p>
                } @else if (tab() === 'colosseum') {
                <p class="lede">{{ t('story.dojo.colosseum.lede') }}</p>
                <ul class="rows">
                    <li class="row">
                        <span class="row-title">{{ t('story.dojo.colosseum.card') }}</span>
                        <span class="row-detail">{{ t('story.dojo.colosseum.money') }}</span>
                    </li>
                    <li class="row">
                        <span class="row-title">{{ t('story.dojo.colosseum.kit') }}</span>
                        <span class="row-detail">{{ t('story.dojo.colosseum.kit-detail') }}</span>
                    </li>
                </ul>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="walk"
                    data-testid="dojo-colosseum-walk"
                    (click)="walkToArena()">
                    {{ t('story.dojo.colosseum.walk') }}
                </button>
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

            <button type="button" libGameBtn variant="secondary" pmdDialogFooter (click)="dialogRef.close()">
                {{ t('story.dojo.leave') }}
            </button>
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

            .lede {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            .lede.empty {
                opacity: 0.7;
                font-style: italic;
            }

            .tickets {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            .open-mat {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 0 0 8px;
            }

            .open-mat .tiny {
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 6px 8px;
                flex: none;
            }

            .open-mat-note {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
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
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .rows.ladder .action {
                font-size: calc(10px * var(--ui-font-scale, 1));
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
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.75;
            }

            [pmdDialogFooter] {
                align-self: flex-end;
                margin-left: auto;
            }
        `,
    ],
})
export class DojoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<DojoChoice | undefined>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(TownRecordsService);
    private readonly colosseumGate = inject(ColosseumGateService);

    /** Labels resolved once: the strip prints strings, not keys. The Colosseum's tab waits for its launch (`ColosseumGateService`). */
    protected readonly tabs: readonly PmdTab<DojoTab>[] = (['mazes', 'spar', 'colosseum', 'belts'] as const)
        .filter(key => key !== 'colosseum' || this.colosseumGate.open())
        .map(key => ({ key, label: this.tabLabel(key) }));
    protected readonly tab = signal<DojoTab>('mazes');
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
        return getItemDef(itemId)?.name ?? itemId;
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

    protected toggleOpenMat(): void {
        this.openMat.update(on => !on);
    }

    protected walkToArena(): void {
        this.dialogRef.close({ kind: 'colosseum' });
    }

    /** Guarded, because a locked row stays focusable and pressable (§3.2). */
    protected fight(bout: DojoBout): void {
        if (!this.unlocked(bout)) return;
        this.dialogRef.close({ boutId: bout.id, unrestricted: this.openMat() });
    }
}
