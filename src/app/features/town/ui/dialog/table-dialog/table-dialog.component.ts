import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../../core/services/asset.service';
import { TableSessionService } from '../../../../multiplayer/services/table-session.service';
import { getPersona } from '../../../../../shared/config/yard-personas';
import { YARD_GAMES, YARD_GAME_IDS } from '../../../../../shared/lib/minigames/yard-games';
import type { MinigameArt, MinigameView } from '../../../../../shared/lib/minigames/minigame-def';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { BoardGridComponent, artKey } from './board-grid.component';
import { YardPrizeWallComponent } from './yard-prize-wall.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TABLE_DIALOG } from '../../../../../core/dialogs/table.dialog';
import { injectDialogData, injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import type { Provider } from '@angular/core';

/** Munchlax's two tabs (doc 26 §5): the tables, and the prize wall. */
type YardTab = 'tables' | 'prizes';


/** UI-only clock presets. Off is the default — see the class doc. */
const CLOCK_PRESETS = [0, 5, 10, 30] as const;

/**
 * The Play Yard table (design doc 26 §5): pick a game, fill the seats, play.
 *
 * Three things worth knowing about this surface:
 *
 * - **The clock never decides a game.** Clocks default to OFF and are
 *   adjustable (WCAG 2.2 §2.2.1); when one is running it is a display over
 *   state that has no clock in it (contract rule 4), and running out
 *   *offers* a resignation rather than taking one. A board game that
 *   forfeits itself while you read the board is not accessible, and a timer
 *   that changed the rules would desync two peers on different frame
 *   budgets.
 * - **Results are announced, not just shown.** The status line is a live
 *   region, so "checkmate — you claimed the game" reaches a screen reader
 *   at the moment it happens.
 * - **The board phase is a full-screen dialog; the other two are not.**
 *   A board is a workspace — it wants every pixel — so that phase asks the
 *   frame for `size="full"` and lays the board out beside its read-outs.
 *   The picker and the lobby are four buttons and a seat list, and stay the
 *   520x560 panel they were: `size` is bound per STATE, not per dialog.
 * - **The dialog holds the SELECTION; the game holds the state.** Tap-tap
 *   chess needs a "piece picked up" that must never be shared or hashed, so
 *   it lives here and is fed back through `pick()`.
 * - **The prize wall is the picker's second tab** (doc 26 §5, "Munchlax's
 *   second dialog tab"). The strip lives in the picker branch, not in the
 *   frame header: once a table is picked the lobby and the board own the
 *   dialog, and a prize tab over a live game would be a way to walk away
 *   from one. A yard prop opens straight into its game and so has no strip.
 */
@Component({
    selector: 'app-table-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        BoardGridComponent,
        YardPrizeWallComponent,
    ],
    template: `
        <app-pmd-dialog-frame
            [scroll]="onPrizeWall() ? 'none' : 'body'"
            [size]="onBoard() ? 'full' : 'auto'"
            [title]="t('story.yard.dialog.title')"
            [subtitle]="subtitle()">
            @if (!gameId()) {
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="tabs"
                    [tabs]="tabs"
                    [selected]="tab()"
                    (selectedChange)="tab.set($event)"
                    [ariaLabel]="t('story.yard.dialog.title')" />
                <div
                    class="tab-panel"
                    role="tabpanel"
                    [id]="strip.panelId(tab())"
                    [attr.aria-labelledby]="strip.tabId(tab())">
                    @if (tab() === 'tables') {
                        <!-- Table picker: which board are we sitting at? -->
                        <ul class="games">
                            @for (id of gameIds; track id) {
                                <li>
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary" class="game"
                                        (click)="openGame(id)">
                                        <span class="game-name">{{ t(games[id].nameKey) }}</span>
                                        <span class="game-blurb">{{ t(games[id].blurbKey) }}</span>
                                    </button>
                                </li>
                            }
                        </ul>
                    } @else {
                        <app-yard-prize-wall />
                    }
                </div>
            } @else if (phase() === 'lobby') {
                <!-- Lobby: seats, personas, ready, start -->
                <h3 class="section">{{ t('story.yard.lobby.seats') }}</h3>
                <ul class="seats">
                    @for (seat of seats(); track seat.id) {
                        <li class="seat">
                            <span class="seat-name">{{ seatName(seat.id, seat.kind) }}</span>
                            <span class="seat-state">
                                {{ seat.ready ? t('story.yard.lobby.ready') : t('story.yard.lobby.waiting') }}
                            </span>
                            @if (seat.kind === 'npc') {
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="small"
                                    (click)="table.removeNpc(seat.id)">
                                    {{ t('story.yard.lobby.remove') }}
                                </button>
                            }
                        </li>
                    }
                    @if (seats().length === 0) {
                        <li class="seat empty">{{ t('story.yard.lobby.empty') }}</li>
                    }
                </ul>

                @if (spectators().length > 0) {
                    <p class="spectators">
                        {{ t('story.yard.lobby.spectators', { n: spectators().length }) }}
                    </p>
                }

                <h3 class="section">{{ t('story.yard.lobby.invite') }}</h3>
                <ul class="personas">
                    @for (persona of personas(); track persona.id) {
                        <li>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="small"
                                (click)="table.addNpc(persona.id)">
                                {{ t(persona.keyBase + '.name') }}
                            </button>
                        </li>
                    }
                </ul>
                @if (tellLine(); as tell) {
                    <p class="tell">{{ tell }}</p>
                }

            } @else if (view(); as board) {
                <!-- The game itself. The status line stays above everything
                     (one line, and it is what a player checks first); the
                     board and its read-outs share the rest as a flex ROW
                     that wraps, so a wide dialog spends its width on the
                     board instead of stacking a move list under it. -->
                <p class="status" role="status" aria-live="polite">{{ status() }}</p>

                <div class="play">
                    <app-board-grid
                        [view]="board"
                        [artUrls]="artUrls()"
                        [interactive]="myTurn()"
                        (cellActivated)="onCell($event)" />

                    <div class="meta">
                        @if (promotion(); as promo) {
                            <div
                                class="promo"
                                role="group"
                                [attr.aria-label]="t('story.yard.chess.promote')">
                                <span class="promo-label">{{ t('story.yard.chess.promote') }}</span>
                                @for (option of promoOptions; track option.code) {
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary" class="small"
                                        (click)="confirmPromotion(option.code)">
                                        {{ t(option.key) }}
                                    </button>
                                }
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="small"
                                    (click)="promotion.set(null)">
                                    {{ t('story.yard.chess.promote-cancel') }}
                                </button>
                            </div>
                        }

                        <h3 class="section">{{ t('story.yard.game.moves') }}</h3>
                        <ol class="moves">
                            @for (entry of recentMoves(board); track $index) {
                                <li>{{ t(entry.key, entry.params) }}</li>
                            }
                            @if (board.log.length === 0) {
                                <li class="empty">{{ t('story.yard.game.no-moves') }}</li>
                            }
                        </ol>

                        <div class="clock-row">
                            <label class="clock-label" for="yard-clock">
                                {{ t('story.yard.game.clock') }}
                            </label>
                            <select
                                id="yard-clock"
                                class="clock"
                                [value]="clockMinutes()"
                                (change)="onClockChange($event)">
                                @for (preset of clockPresets; track preset) {
                                    <option [value]="preset">
                                        {{
                                            preset === 0
                                                ? t('story.yard.game.clock-off')
                                                : t('story.yard.game.clock-minutes', { n: preset })
                                        }}
                                    </option>
                                }
                            </select>
                            @if (clockMinutes() > 0) {
                                <span class="clock-value" role="timer" aria-live="off">
                                    {{ t('story.yard.game.clock-left', { time: clockDisplay() }) }}
                                </span>
                            }
                        </div>
                    </div>
                </div>
            }

            <!-- One footer for every state. It has to live OUTSIDE the @if
                 chain: content inside a control-flow block never reaches a
                 projection slot (NG8011), so a per-branch footer silently
                 renders in the body instead of the pinned footer row. -->
            <div class="actions" pmdDialogFooter>
                @if (gameId() && phase() !== 'lobby') {
                    @for (claim of claims(); track claim.claim) {
                        <button type="button" libGameBtn variant="secondary" (click)="table.play(claim)">
                            {{ t(claimLabel(claim.claim)) }}
                        </button>
                    }
                    @if (phase() === 'playing' && seated()) {
                        @if (drawOffered()) {
                            <button type="button" libGameBtn variant="secondary" (click)="table.acceptDraw()">
                                {{ t('story.yard.game.accept-draw') }}
                            </button>
                        } @else {
                            <button type="button" libGameBtn variant="secondary" (click)="table.offerDraw()">
                                {{ t('story.yard.game.offer-draw') }}
                            </button>
                        }
                        <button type="button" libGameBtn variant="secondary" (click)="table.resign()">
                            {{ t('story.yard.game.resign') }}
                        </button>
                    }
                } @else if (gameId()) {
                    <button type="button" libGameBtn variant="secondary" (click)="table.setReady(!amReady())">
                        {{ amReady() ? t('story.yard.lobby.unready') : t('story.yard.lobby.ready-up') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [attr.aria-disabled]="canStart() ? null : 'true'"
                        (click)="start()">
                        {{ t('story.yard.lobby.start') }}
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" (click)="close()">
                    {{ t('story.yard.lobby.leave') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The picker and the lobby are a short column of controls, so
               they keep the panel they always had. The BOARD phase asks the
               frame for size="full" instead — hence :not(), which is also
               what keeps the two rules from fighting over specificity (an
               element+attribute selector here outweighs the frame's own
               :host(.size-full)). */
            app-pmd-dialog-frame:not(.size-full) {
                width: 520px;
                height: 560px;
            }

            /* Board + read-outs. A wrapping ROW: side by side while both
               fit (a full-screen dialog is wide, and the board wants the
               height, not a move list stacked under it), and the familiar
               stack once the line is too narrow — a phone, portrait. The
               bases are what choose the moment: 280 + 180 + the gap wraps
               at ~470px of dialog, well under a desktop's ~610 and well
               over a portrait phone's ~290. */
            .play {
                display: flex;
                flex-wrap: wrap;
                align-items: stretch;
                gap: 8px;
                flex: 1 1 auto;
                min-height: 0;
            }

            app-board-grid {
                flex: 1 1 280px;
            }

            .meta {
                display: flex;
                flex-direction: column;
                flex: 1 1 180px;
                min-width: 0;
            }

            .tabs {
                display: block;
                margin-bottom: 8px;
            }

            /* The prize wall's cursor list sizes itself to the space left,
               so the panel has to hand that space down as a flex column. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: 0;
            }

            .section {
                margin: 10px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                font-weight: normal;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            ul,
            ol {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .games li + li {
                margin-top: 6px;
            }

            .game {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 2px;
                width: 100%;
                text-align: left;
            }

            .game-name {
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .game-blurb {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: rgba(255, 255, 255, 0.75);
                white-space: normal;
            }

            .seat,
            .personas li {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 2px 0;
            }

            .seat-name {
                flex: 1;
            }

            .seat-state {
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            .personas {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }

            .spectators,
            .tell,
            .empty {
                margin: 6px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: rgba(255, 255, 255, 0.75);
            }

            .tell {
                color: var(--pmd-info);
            }

            .status {
                margin: 0 0 8px;
                min-height: calc(15px * var(--ui-font-scale, 1));
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright, #ffd54f);
            }

            /* No scroller of its own: the frame body owns the dialog's only
             * vertical scroll (see PmdDialogFrameComponent + the
             * dialog-scroll-ownership audit). The list is trimmed to the
             * recent moves instead, which is also what a player reads. */
            .moves {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .promo,
            .clock-row {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
                margin-top: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .clock {
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin-top: 10px;
            }

            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            [aria-disabled='true'] {
                opacity: 0.5;
            }
        `,
    ],
})
export class TableDialogComponent {
    static readonly dialogKey = TABLE_DIALOG;

    protected readonly dialogRef = injectDialogRef(TABLE_DIALOG);
    protected readonly table = inject(TableSessionService);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly data = injectDialogData(TABLE_DIALOG);

    protected readonly games = YARD_GAMES;
    protected readonly gameIds = YARD_GAME_IDS;
    protected readonly clockPresets = CLOCK_PRESETS;
    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly PmdTab<YardTab>[] = [
        { key: 'tables', label: this.t('story.yard.dialog.tab-tables') },
        { key: 'prizes', label: this.t('story.yard.dialog.tab-prizes') },
    ];
    protected readonly tab = signal<YardTab>('tables');
    /**
     * Draw-claim labels as a LITERAL map. Building the key by concatenation
     * would hide it from `scripts/validate-story-keys.ts`, whose whole value
     * is that it can see every key by scanning.
     */
    private readonly claimKeys: Record<string, string | undefined> = {
        threefold: 'story.yard.game.claim-threefold',
        'fifty-move': 'story.yard.game.claim-fifty-move',
    };

    protected claimLabel(claim: string): string {
        return this.claimKeys[claim] ?? claim;
    }
    protected readonly promoOptions = [
        { code: 'q', key: 'story.yard.chess.promote-queen' },
        { code: 'r', key: 'story.yard.chess.promote-rook' },
        { code: 'b', key: 'story.yard.chess.promote-bishop' },
        { code: 'n', key: 'story.yard.chess.promote-knight' },
    ] as const;

    /** Tap-tap selection. UI state — never shared, never hashed. */
    protected readonly selected = signal<number | null>(null);
    /** A pending promotion (from/to), awaiting the piece choice. */
    protected readonly promotion = signal<{ from: number; to: number } | null>(null);
    protected readonly clockMinutes = signal(0);
    private readonly clockTick = signal(0);
    private readonly artUrlMap = signal<Record<string, string>>({});
    private clockTimer?: ReturnType<typeof setInterval>;
    private clockStartedAt = 0;

    protected readonly gameId = this.table.gameId;
    protected readonly phase = computed(() => this.table.state()?.phase ?? 'lobby');
    protected readonly seats = computed(() => this.table.state()?.seats ?? []);
    protected readonly spectators = computed(() => this.table.state()?.spectators ?? []);
    protected readonly mySeat = this.table.mySeat;
    protected readonly seated = computed(() => this.mySeat() >= 0);
    protected readonly drawOffered = computed(() => {
        const state = this.table.state();
        return state?.drawOfferSeat !== null && state?.drawOfferSeat !== this.mySeat();
    });
    protected readonly amReady = computed(
        () => this.seats()[this.mySeat()]?.ready === true,
    );
    protected readonly view = computed<MinigameView | null>(() =>
        this.table.view({ seat: this.mySeat() >= 0 ? this.mySeat() : null, selected: this.selected() }),
    );
    protected readonly myTurn = computed(
        () => this.seated() && this.phase() === 'playing' && this.view()?.turnSeat === this.mySeat(),
    );
    /**
     * Is a BOARD on screen? The same condition the template's third branch
     * resolves (`gameId` picked, past the lobby, and a view to render), and
     * the only state that takes the frame's full-screen size — a dialog
     * showing four menu buttons at 96dvw x 92dvh reads as broken, not as
     * generous.
     */
    protected readonly onBoard = computed(
        () => !!this.gameId() && this.phase() !== 'lobby' && !!this.view(),
    );
    protected readonly artUrls = this.artUrlMap.asReadonly();
    /**
     * The wall is a windowed cursor list, which scrolls nothing (doc 29):
     * the frame body is told so, and every other state keeps `body`.
     */
    protected readonly onPrizeWall = computed(() => !this.gameId() && this.tab() === 'prizes');

    constructor() {
        if (this.data?.gameId) this.table.open(this.data.gameId, this.data.tableId);

        // Resolve board art as the position changes. Art is decoration: a
        // failed manifest costs a picture, never a playable board.
        effect(() => {
            const board = this.view();
            if (board) void this.resolveArt(board);
        });

        // A new move restarts the (optional) clock and clears the selection
        // when the board moved out from under it.
        effect(() => {
            const state = this.table.state();
            if (!state) return;
            void state.moveCount;
            this.clockStartedAt = Date.now();
            this.selected.set(null);
            this.promotion.set(null);
        });

        this.dialogRef.closed.subscribe(() => {
            if (this.clockTimer) clearInterval(this.clockTimer);
            this.table.close();
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected subtitle(): string {
        const id = this.gameId();
        if (id) return this.t(YARD_GAMES[id].nameKey);
        return this.tab() === 'prizes'
            ? this.t('story.yard.prizes.subtitle')
            : this.t('story.yard.dialog.pick');
    }

    protected openGame(id: string): void {
        this.table.open(id, this.data?.tableId);
    }

    protected canStart(): boolean {
        return this.table.canStart();
    }

    protected start(): void {
        if (this.table.canStart()) this.table.start();
    }

    protected close(): void {
        this.dialogRef.close();
    }

    protected claims(): { claim: string }[] {
        return this.mySeat() >= 0 ? this.table.claims(this.mySeat()) : [];
    }

    protected personas() {
        return this.table.availablePersonas();
    }

    /** The tail of the move list — the frame body owns the only scroller. */
    protected recentMoves(board: MinigameView) {
        return board.log.slice(-12);
    }

    /** Munchlax's honest tell (doc 21 §4) — dialogue, never colour. */
    protected tellLine(): string | null {
        const seat = this.seats().find(entry => entry.kind === 'npc');
        const persona = seat ? getPersona(seat.id) : undefined;
        return persona ? this.t(`${persona.keyBase}.tell`) : null;
    }

    protected seatName(id: string, kind: 'peer' | 'npc'): string {
        if (kind === 'npc') {
            const persona = getPersona(id);
            return persona ? this.t(`${persona.keyBase}.name`) : id;
        }
        return id === this.table.selfId()
            ? this.t('story.yard.lobby.you')
            : this.t('story.yard.lobby.peer', { id: id.slice(0, 6) });
    }

    /**
     * Everything the player needs to hear, in one live region: whose turn it
     * is, whether a draw is on the table, and the result when it lands.
     */
    protected status(): string {
        const state = this.table.state();
        if (!state) return '';
        if (state.outcome) {
            const result = this.t(state.outcome.reasonKey);
            const award = this.table.award();
            const seat = this.mySeat();
            const verdict =
                state.outcome.winner === seat
                    ? this.t('story.yard.result.claimed')
                    : state.outcome.winner === null
                      ? this.t('story.yard.result.draw')
                      : this.t('story.yard.result.lost');
            const tickets = award?.granted
                ? this.t('story.yard.result.tickets', { n: award.granted })
                : award?.capped
                  ? this.t('story.yard.result.capped')
                  : '';
            return [verdict, result, tickets].filter(Boolean).join(' — ');
        }
        if (this.drawOffered()) return this.t('story.yard.game.draw-offered');
        if (this.myTurn()) return this.t('story.yard.game.your-turn');
        const turn = this.view()?.turnSeat;
        const seat = turn === null || turn === undefined ? null : this.seats()[turn];
        return seat
            ? this.t('story.yard.game.their-turn', { who: this.seatName(seat.id, seat.kind) })
            : this.t('story.yard.game.waiting');
    }

    protected onCell(index: number): void {
        const seat = this.mySeat();
        if (seat < 0) return;
        const result = this.table.pickCell(seat, index, this.selected());
        if (!result) return;
        if (result.move !== undefined) {
            const move = result.move as { from?: number; to?: number; promo?: string };
            // A promotion comes back defaulted to queen; ask before committing.
            if (move.promo !== undefined && move.from !== undefined && move.to !== undefined) {
                this.promotion.set({ from: move.from, to: move.to });
                return;
            }
            this.table.play(result.move);
            this.selected.set(null);
            return;
        }
        this.selected.set(result.select ?? null);
    }

    protected confirmPromotion(promo: string): void {
        const pending = this.promotion();
        if (!pending) return;
        this.promotion.set(null);
        this.selected.set(null);
        this.table.play({ ...pending, promo });
    }

    // ─── the optional, advisory clock ───

    protected onClockChange(event: Event): void {
        const minutes = Number((event.target as HTMLSelectElement).value) || 0;
        this.clockMinutes.set(minutes);
        this.clockStartedAt = Date.now();
        if (this.clockTimer) clearInterval(this.clockTimer);
        if (minutes > 0) {
            this.clockTimer = setInterval(() => this.clockTick.update(n => n + 1), 1000);
        }
    }

    protected clockDisplay(): string {
        void this.clockTick();
        const total = this.clockMinutes() * 60_000;
        if (total === 0) return '';
        const left = Math.max(0, total - (Date.now() - this.clockStartedAt));
        const seconds = Math.floor(left / 1000);
        // Runs out to 0:00 and stops there. Nothing happens — see the class
        // doc: the clock is a courtesy, never a referee.
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }

    private async resolveArt(board: MinigameView): Promise<void> {
        const wanted: MinigameArt[] = [];
        for (const cell of board.cells) {
            if (cell.art && !cell.faceDown && !this.artUrlMap()[artKey(cell.art)]) {
                wanted.push(cell.art);
            }
        }
        if (wanted.length === 0) return;
        const resolved: Record<string, string> = {};
        for (const art of wanted) {
            const key = artKey(art);
            if (resolved[key]) continue;
            if (art.kind === 'item') {
                resolved[key] = this.assets.getAssetUrl(`item/${art.texture}.png`);
                continue;
            }
            // Species pieces and memory cards both wear PORTRAITS: a 40×40
            // face reads at board size, a walk-anim sheet does not.
            try {
                const dex = String(art.dexNo);
                const { variant } = await this.portraits.getTraitsForVariant(dex);
                if (variant) resolved[key] = this.portraits.buildImageUrl(dex, variant, 'Normal');
            } catch {
                /* no portrait — the glyph and the label already carry it */
            }
        }
        if (Object.keys(resolved).length > 0) {
            this.artUrlMap.update(current => ({ ...current, ...resolved }));
        }
    }
}

/** `TABLE_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideTableDialog(): Provider {
    return provideDialog(TableDialogComponent);
}
