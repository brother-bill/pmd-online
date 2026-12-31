import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import {
    PmdTabStripComponent,
    type PmdTab,
} from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { MoveDetailsComponent } from '../../../../../shared/components/move-details/move-details.component';
import { MoveColumnsDirective } from '../../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../../shared/components/move-row/move-row.component';
import {
    moveRowAriaLabel,
    moveRowFacts,
    type MoveRowFacts,
    type MoveRowPp,
} from '../../../../../shared/components/move-row/move-row-label';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PIT_ENTRY_LEVEL } from '../../../../../shared/config/pit-config';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { pokemonName } from '../../../../../shared/lib/team/pokemon-nickname';
import { MAX_MOVES } from '../../../../../shared/types/pokemon';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import { PitGateWaitService } from '../../../../multiplayer/services/pit-gate-wait.service';
import { clearPitMovePick, readPitMovePick, writePitMovePick } from '../../../lib/progression/pit-move-picks';
import {
    enteringPitMoves,
    hasPitMoveChoice,
    openingPitDraft,
    pitMoveSheet,
    togglePitMove,
    type PitMoveSheet,
} from './pit-move-sheet';

/** One move of the list: what `app-move-row` draws, and the button's name. */
interface PitMoveRow extends MoveRowFacts {
    readonly name: string;
    /** Its full PP: a Pit copy enters with every move full. */
    readonly pp: MoveRowPp;
    readonly chosen: boolean;
    /** "Chosen", or ''. */
    readonly state: string;
    readonly aria: string;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}

/**
 * The Pit move picker (doc 97 §4), opened from the Pit's pane on Set Out:
 * a tab per team member, the moves its species can know by
 * `PIT_ENTRY_LEVEL`, and the details of the one under the cursor.
 *
 * Pressing a move chooses it, pressing it again takes it off; the
 * footer names what is chosen in slot order. The list opens on the moves
 * the copy would enter with as things stand, so changing one of four is two
 * presses. A fifth is refused with the reason rather than greyed: the list
 * usually opens full, and greying every other row would read as "not for
 * you". Only Save writes, for the member on screen; what was chosen for the
 * others stays while the dialog is open.
 *
 * With four or fewer moves to know there is nothing to choose: the same rows
 * show what the copy enters with, for their details only, with no Save.
 *
 * While it is open a teammate who sets out for the Pit waits for it (doc 97
 * §5.4, `PitGateWaitService`), and it closes by itself, saving nothing, on a
 * player who is away.
 *
 * Nothing is asked at the door: the run reads the pick off this device when
 * it starts (`pitCopyOf`), a follower's too.
 *
 * A chosen row says "Chosen" in words and is `aria-pressed`. The status line
 * is always rendered, outside every `@if`. Screen space (a CDK pane): real
 * px, and every text states its line box.
 */
@Component({
    selector: 'app-pit-moves-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
        MoveColumnsDirective,
        MoveRowComponent,
        MoveDetailsComponent,
        MoveWaitLineComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('set_out.pit_moves.title')" scroll="none" fillBody="rest">
            <h2 class="title" pmdDialogHeader>{{ t('set_out.pit_moves.title') }}</h2>
            <app-move-wait-line pmdDialogHeader />
            <p class="lede" pmdDialogHeader>{{ t('set_out.pit_moves.lede', { level, max }) }}</p>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="memberId()"
                (selectedChange)="selectMember($event)"
                [ariaLabel]="t('set_out.pit_moves.members')" />

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(memberId())"
                [attr.aria-labelledby]="strip.tabId(memberId())">
                @if (loaded() && !member()) {
                <p class="fixed">{{ t('set_out.pit_moves.none') }}</p>
                }
                <!-- Where a pick is kept, whose it is, and what it does not touch. -->
                <p class="notes" data-pit-moves-notes>
                    {{ t('set_out.pit_moves.note_device') }} {{ t('set_out.pit_moves.note_party') }}
                    {{ t('set_out.pit_moves.note_parked') }}
                </p>
                @if (fixedLine(); as line) {
                <p class="fixed" data-pit-moves-fixed>{{ line }}</p>
                }
                <div class="layout">
                    <div class="pane">
                        <ul
                            class="moves"
                            [appPmdCursorList]="rows()"
                            [appMoveColumns]="rows()"
                            pageSize="auto"
                            #list="appPmdCursorList"
                            [ariaLabel]="listLabel()">
                            @for (slot of list.window(); track slot.item.name) { @let row = slot.item;
                            <li class="row" [appPmdCursorRow]="slot">
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    class="move"
                                    [attr.data-pit-move]="row.name"
                                    [attr.aria-label]="row.aria"
                                    [attr.aria-pressed]="choosable() ? row.chosen : null"
                                    [attr.aria-describedby]="slot.active ? detailsId : null"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (pointerenter)="hoverRow($event, list, slot.index)"
                                    (focus)="list.pointTo(slot.index)"
                                    (click)="press(list, slot.index, row.name)">
                                    <app-move-row
                                        [name]="row.name"
                                        [type]="row.type"
                                        [category]="row.category"
                                        [power]="row.power"
                                        [pp]="row.pp"
                                        [state]="row.state" />
                                </button>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="list" />
                    </div>

                    <!-- The dialog's one prose region beside its windowed list
                         (dialog-scroll-ownership.spec.ts). -->
                    <app-pmd-scroll-shell class="detail-shell">
                        <div
                            class="detail-scroll"
                            role="region"
                            [attr.aria-labelledby]="detailsLabelId"
                            appAutoScrollOverflow
                            autoScrollAxis="y"
                            appPmdDialogScroll>
                            <span class="sr-only" [id]="detailsLabelId">{{ t('set_out.pit_moves.details') }}</span>
                            @if (shownMove(); as move) {
                            <app-move-details [id]="detailsId" [move]="move" />
                            }
                        </div>
                    </app-pmd-scroll-shell>
                </div>
            </div>

            <div class="foot" pmdDialogFooter>
                <div class="lines" data-pmd-foot-line>
                    <p class="count" data-pit-moves-count aria-live="polite">{{ countLine() }}</p>
                    <p class="announce" role="status" aria-live="polite" aria-atomic="true" [class.refused]="refused()">{{ announcement() }}</p>
                </div>
                <div class="actions">
                    @if (canClear()) {
                    <button type="button" libGameBtn variant="secondary" class="action" data-pit-moves-usual (click)="useUsual()">
                        {{ t('set_out.pit_moves.usual') }}
                    </button>
                    }
                    @if (choosable()) {
                    <button type="button" libGameBtn class="action" data-pit-moves-save (click)="savePick()">
                        {{ t('set_out.pit_moves.save') }}
                    </button>
                    }
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* A definite height, held under the frame's own cap: the windowed
               list measures what the rest of the dialog leaves it. */
            app-pmd-dialog-frame {
                width: 600px;
                height: 400px;
                /* A phone held sideways: room for a few rows, and the column
                   scrolls to Save, rather than one row at a time. */
                --pmd-frame-fill-body-min: calc(270 * var(--ui-real-px, 1px));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .lede,
            .notes,
            .fixed,
            .count,
            .announce {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.25;
            }

            .lede {
                margin-bottom: 6px;
            }

            .tabs {
                display: block;
            }

            .tab-panel {
                container-type: inline-size;
                display: flex;
                flex-direction: column;
                gap: 6px;
                flex: 1 1 0;
                min-height: 0;
            }

            .notes,
            .fixed {
                flex: none;
                color: var(--pmd-info);
            }

            .layout {
                display: flex;
                gap: 12px;
                flex: 1 1 0;
                min-height: 0;
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 55%;
                min-width: 0;
                min-height: 0;
            }

            /* No bleed: the shell sits a level under the frame's body. */
            .detail-shell {
                --pmd-scroll-shell-bleed: 0px;
                flex: 1 1 45%;
                min-width: 0;
                min-height: 0;
            }

            .detail-scroll {
                padding-right: 10px;
            }

            /* A phone: the list above, the details under it. */
            @container (max-width: 400px) {
                .layout {
                    flex-direction: column;
                    gap: 6px;
                }

                .pane {
                    flex: 3 1 0;
                }

                .detail-shell {
                    flex: 2 1 0;
                }
            }

            .moves {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                margin-bottom: 3px;
            }

            /* The padding clears the 5px inset focus ring. */
            .move {
                --move-row-wrap: wrap;
                display: flex;
                align-items: center;
                box-sizing: border-box;
                width: 100%;
                min-height: max(var(--ui-target-min, 24px), 26px);
                padding: 5px 8px;
                text-align: left;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .foot {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px 12px;
            }

            .lines {
                flex: 1 1 220px;
                min-width: 0;
            }

            .announce {
                min-height: 1.25em;
                color: var(--pmd-ok);
            }

            /* The words refuse; the color is the second signal. */
            .announce.refused {
                color: var(--pmd-warn);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
                margin-inline-start: auto;
            }

            .action {
                min-height: max(var(--ui-target-min, 24px), 32px);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
        `,
    ],
})
export class PitMovesDialogComponent {
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    /** Read by `t`, so every line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    constructor() {
        const dialogRef = inject<DialogRef<void>>(DialogRef);
        inject(DestroyRef).onDestroy(inject(PitGateWaitService).choosing(() => dialogRef.close()));
    }

    private static seq = 0;
    private readonly uid = ++PitMovesDialogComponent.seq;
    protected readonly detailsId = `pit-moves-${this.uid}-details`;
    protected readonly detailsLabelId = `pit-moves-${this.uid}-details-label`;

    protected readonly level = PIT_ENTRY_LEVEL;
    protected readonly max = MAX_MOVES;

    private readonly list = viewChild<PmdCursorListDirective<PitMoveRow>>(PmdCursorListDirective);

    /** The whole roster's ids: a pick for anyone outside it is dropped when one is saved. */
    private rosterIds: readonly string[] = [];
    private readonly party = signal<readonly PmdRosterEntry[]>([]);
    private readonly sheets = signal<ReadonlyMap<string, PitMoveSheet>>(new Map());
    /** What is chosen on screen, by member; absent until a move is pressed. */
    private readonly drafts = signal<ReadonlyMap<string, readonly string[]>>(new Map());
    protected readonly loaded = signal(false);
    protected readonly memberId = signal('');
    protected readonly announcement = signal('');
    /** The status line is a refusal, not an outcome. */
    protected readonly refused = signal(false);

    /** The team and its moves, read once; a spec awaits it (the first learnset load is real I/O). */
    protected readonly ready: Promise<void> = this.load().catch(
        this.crashReports.reportRejection('PitMovesDialog.load'),
    );

    protected readonly tabs = computed<readonly PmdTab[]>(() =>
        this.party().map(entry => ({ key: entry.id, label: pokemonName(entry) })),
    );
    protected readonly member = computed(() => this.party().find(entry => entry.id === this.memberId()) ?? null);
    private readonly sheet = computed(() => this.sheets().get(this.memberId()) ?? null);
    protected readonly choosable = computed(() => {
        const sheet = this.sheet();
        return !!sheet && hasPitMoveChoice(sheet);
    });
    /** A pick can always be cleared, even one with nothing left to choose. */
    protected readonly canClear = computed(() => this.choosable() || !!this.sheet()?.pick);

    private readonly draft = computed<readonly string[]>(() => {
        const sheet = this.sheet();
        return this.drafts().get(this.memberId()) ?? (sheet ? openingPitDraft(sheet) : []);
    });

    protected readonly rows = computed<readonly PitMoveRow[]>(() => {
        const sheet = this.sheet();
        if (!sheet) return [];
        const choosable = this.choosable();
        const draft = this.draft();
        return (choosable ? sheet.learnable : enteringPitMoves(sheet)).map(name =>
            this.row(name, choosable && draft.includes(name)),
        );
    });

    protected readonly shownMove = computed<string | null>(() => this.rows()[this.list()?.cursor() ?? 0]?.name ?? null);

    protected readonly fixedLine = computed(() =>
        this.sheet() && !this.choosable()
            ? this.t('set_out.pit_moves.fixed', { name: this.name(), max: this.max, level: this.level })
            : '',
    );

    protected readonly listLabel = computed(() =>
        this.t('set_out.pit_moves.list', { name: this.name(), level: this.level }),
    );

    /**
     * "3 of 4 chosen: Feint, Detect, Counter. Not saved yet.": what is chosen,
     * in slot order, and whether that is what the copy enters with. With
     * nothing to choose, only what it enters with.
     */
    protected readonly countLine = computed(() => {
        const sheet = this.sheet();
        if (!sheet) return '';
        if (!this.choosable()) {
            const params = { name: this.name(), moves: this.joined(enteringPitMoves(sheet)) };
            return sheet.pick
                ? this.t('set_out.pit_moves.enters_picked', params)
                : this.t('set_out.pit_moves.enters_usual', params);
        }
        const draft = this.draft();
        const count =
            draft.length === 0
                ? this.t('set_out.pit_moves.count_none')
                : this.t('set_out.pit_moves.count', { count: draft.length, max: this.max, moves: this.joined(draft) });
        const standing = !sameList(draft, openingPitDraft(sheet))
            ? this.t('set_out.pit_moves.unsaved')
            : sheet.pick
              ? this.t('set_out.pit_moves.is_pick')
              : this.t('set_out.pit_moves.is_usual');
        return `${count} ${standing}`;
    });

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    private async load(): Promise<void> {
        const [party, roster] = await Promise.all([this.save.getParty(), this.save.getRoster()]);
        this.rosterIds = roster.map(entry => entry.id);
        const sheets = await Promise.all(party.map(async entry => [entry.id, await pitMoveSheet(entry)] as const));
        this.sheets.set(new Map(sheets));
        this.party.set(party);
        this.memberId.set(party[0]?.id ?? '');
        this.loaded.set(true);
    }

    private name(): string {
        const member = this.member();
        return member ? pokemonName(member) : '';
    }

    private joined(moves: readonly string[]): string {
        return moves.length === 0 ? '' : moves.reduce((a, b) => this.t('set_out.pit_moves.join', { a, b }));
    }

    private row(name: string, chosen: boolean): PitMoveRow {
        const full = getPMDMove(name).pp;
        const facts = { name, ...moveRowFacts(name), pp: { now: full, max: full } };
        const state = chosen ? this.t('set_out.pit_moves.chosen') : '';
        const aria = moveRowAriaLabel({ ...facts, states: [state] }, (key, params) =>
            this.t(key, params as Record<string, string | number>),
        );
        return { ...facts, chosen, state, aria };
    }

    protected selectMember(id: string): void {
        this.memberId.set(id);
        this.list()?.pointTo(0);
        this.say('');
    }

    /** The mouse moves the cursor, so the details follow it; a touch waits for its tap. */
    protected hoverRow(event: PointerEvent, list: { pointTo(i: number): void }, index: number): void {
        if (event.pointerType === 'mouse') list.pointTo(index);
    }

    protected press(list: { pointTo(i: number): void }, index: number, move: string): void {
        list.pointTo(index);
        if (!this.choosable()) return;
        const next = togglePitMove(this.draft(), move);
        if (!next) {
            this.say(this.t('set_out.pit_moves.refuse_full', { max: this.max, move }), true);
            return;
        }
        this.setDraft(next);
        this.say('');
    }

    protected savePick(): void {
        const id = this.memberId();
        const draft = this.draft();
        if (draft.length === 0) {
            this.say(this.t('set_out.pit_moves.refuse_none'), true);
            return;
        }
        writePitMovePick(id, draft, this.rosterIds);
        // Blocked storage forgets in silence; the player is told instead.
        if (!sameList(readPitMovePick(id) ?? [], draft)) {
            this.say(this.t('set_out.pit_moves.not_kept'), true);
            return;
        }
        this.setPick(draft);
        this.say(this.t('set_out.pit_moves.saved', { name: this.name(), moves: this.joined(draft) }));
    }

    protected useUsual(): void {
        const sheet = this.sheet();
        if (!sheet) return;
        clearPitMovePick(this.memberId());
        this.setPick(null);
        this.say(this.t('set_out.pit_moves.cleared', { name: this.name(), moves: this.joined(sheet.usual) }));
    }

    /** What is on the device now; the list goes back to showing it. */
    private setPick(pick: readonly string[] | null): void {
        const id = this.memberId();
        const sheet = this.sheets().get(id);
        if (!sheet) return;
        this.sheets.update(sheets => new Map(sheets).set(id, { ...sheet, pick }));
        this.setDraft(null);
    }

    private setDraft(draft: readonly string[] | null): void {
        const id = this.memberId();
        this.drafts.update(drafts => {
            const next = new Map(drafts);
            if (draft) next.set(id, draft);
            else next.delete(id);
            return next;
        });
    }

    private say(text: string, refused = false): void {
        this.refused.set(refused);
        this.announcement.set(text);
    }
}
