import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    signal,
} from '@angular/core';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { LibGameButtonDirective, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { MINIGAME_VISITS } from '../../../../../core/services/play-numbers/minigame-visits';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { DAILY_DIG, DAILY_DIG_UI } from '../../../../../shared/config/daily-dig.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import {
    WhackMachine,
    digSchedule,
    moleReward,
    tierTargets,
    type ActiveMole,
    type DigSchedule,
    type MoleKind,
} from '../../../../../shared/lib/minigames/whack-a-mole';
import { hashString } from '@singularity/pmd-contracts';

/** What the panel is showing right now. */
type DigPhase = 'loading' | 'ready' | 'countdown' | 'playing' | 'done';

/** Whose face each mole shows. */
const MOLE_SPECIES: Readonly<Record<MoleKind, string>> = { diglett: 'Diglett', dugtrio: 'Dugtrio' };

/** One rendered hole. `mole` is null when nothing is up. */
interface Hole {
    index: number;
    mole: MoleKind | null;
    /** Brief post-event tint: 'hit' | 'miss' | null. */
    flash: 'hit' | 'miss' | null;
}

/**
 * The Daily Dig — Meowth's free once-a-day ten-second whack-a-mole, and the
 * casino dialog's third tab (doc 34 §Daily Dig).
 *
 * Replaces the daily COIN TOSS, which shared the dialog with the paid
 * heads-or-tails table and confused the two (owner, 2026-09-20: "the only
 * coin toss should be the 50/50 gambling one"). The paid toss is now the
 * dialog's Coin toss tab and this is the daily.
 *
 * ## Presentation only — the rules are in `whack-a-mole.ts`
 *
 * Everything with a number in it lives in the machine: what pops where and
 * when (`digSchedule`), what a whack is worth (`WhackMachine.whack`), and
 * what a score takes home (`moleReward`). This component owns exactly three
 * things the machine refuses to: a clock (`requestAnimationFrame` feeding
 * absolute round positions in), a board, and the save writes. That split is
 * why a ten-second game has unit tests that run in microseconds.
 *
 * ## Client-authoritative, and honestly so
 *
 * The coin flip it replaces was resolved by `POST /pmd/daily/claim`, because
 * a client that rolls its own coin always wins. A skill round cannot be
 * traded that way — the server cannot see which moles were hit — so scoring,
 * pricing and the once-a-day bound are all on this side
 * (`daily-records.ts`). What the server still decides is WHICH DAY it is and
 * what that day's pot holds, both of which `DailyCycleService` asks for and
 * both of which fall back to the identical local computation offline. So
 * this tab works with the API down, which the coin toss never could.
 *
 * ## Accessibility (WCAG 2.2 AA)
 *
 * - **SC 2.2.1 Timing Adjustable — Essential exception.** The ten seconds
 *   are the activity; extending them, or slowing the moles, would not be the
 *   same game scored more kindly. The reasoning is written out at the top of
 *   `whack-a-mole.ts`. What is NOT excused by that, and is handled here:
 *   the clock never starts on its own (explicit Start, then an announced
 *   3-2-1), and the round is free — losing it costs nothing but the day.
 * - **SC 2.1.1 / 2.5.7.** The board is an `@angular/aria` `role="grid"`, so
 *   arrows move a roving cursor and Enter/Space whacks — the same widget the
 *   shop and the register use, which also means the D-pad drives it through
 *   `DialogService`'s arrow forwarding with nothing registered here. Keys
 *   **1-9** whack a hole outright, so a keyboard player never spends the
 *   mole's life travelling to it.
 * - **SC 2.5.8 Target Size.** A hole tracks the window between 28 and 56
 *   authored px, inside a pane whose `zoom` is never below
 *   `MIN_UI_MAGNIFICATION` (1.3) — so the smallest one ever painted is ~36
 *   CSS px, against a 24px floor. The spec audits both clamp bounds.
 * - **SC 1.4.1 / 1.4.11.** A mole is a PORTRAIT plus a text label, never a
 *   colour; the hit/miss flash is a tint on top of a state the label already
 *   carries.
 * - **SC 2.3.1.** Nothing flashes: the flash is a single 180ms fade on one
 *   hole, and a hole cannot change more than about three times a second by
 *   construction (`gapMinMs` 380 across nine holes).
 * - **Reduced motion.** The rise animation is dropped in CSS; the mole
 *   simply is or is not there, which is the one thing the round cannot do
 *   without.
 */
@Component({
    selector: 'app-daily-dig',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        @if (phase() === 'loading') {
        <p class="line">{{ t('story.daily.dig.loading') }}</p>
        } @else {
        <!-- Clock and score first, then board LEFT and everything you read
             RIGHT. Measured, not guessed: the dialog body is ~200 authored
             px at desktop magnification and 124 on a landscape phone, and a
             stacked layout put the board and the Start button below the fold
             (probe, 2026-09-20). A timed game you have to scroll to is not a
             game — so the prose went behind a disclosure, the rest went
             beside the holes, and the two things that may never scroll away
             — how long is left, and the button that starts it — sit above
             both. -->
        <div class="hud">
            <p class="clock" role="timer" [attr.aria-label]="t('story.daily.dig.clock')">
                {{ clockLine() }}
            </p>
            <p class="score">{{ t('story.daily.dig.score', { score: score() }) }}</p>
            @if (phase() === 'ready') {
            <button type="button" libGameBtn (click)="begin()">
                {{ t('story.daily.dig.start') }}
            </button>
            }
        </div>

        <div class="play">
            <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- a role=grid composite: keydown is delegated from its focused gridcells -->
            <div
                class="board"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="nowrap"
                [class.live]="phase() === 'playing'"
                [ariaLabel]="t('story.daily.dig.board')"
                (keydown)="onBoardKeydown($event)">
                @for (row of rows(); track $index; let rowIndex = $index) {
                <div class="board-row" ngGridRow [rowIndex]="rowIndex">
                    @for (hole of row; track hole.index) {
                    <span class="cell" ngGridCell [colIndex]="hole.index % 3">
                        <button
                            type="button"
                            class="hole"
                            ngGridCellWidget
                            [class.up]="!!hole.mole"
                            [class.dugtrio]="hole.mole === 'dugtrio'"
                            [class.flash-hit]="hole.flash === 'hit'"
                            [class.flash-miss]="hole.flash === 'miss'"
                            [attr.aria-label]="holeLabel(hole)"
                            (click)="whack(hole.index)">
                            <span class="dirt" aria-hidden="true"></span>
                            @if (hole.mole; as mole) { @if (portraitUrl(mole); as url) {
                            <img class="mole" [src]="url" alt="" />
                            } @else {
                            <span class="mole glyph" aria-hidden="true">{{
                                mole === 'dugtrio' ? '❊' : '❂'
                            }}</span>
                            } }
                            <span class="key" aria-hidden="true">{{ hole.index + 1 }}</span>
                        </button>
                    </span>
                    }
                </div>
                }
            </div>

            <div class="side">
                <p class="pot">{{ potLine() }}</p>

                <!-- The bands, in points, BEFORE the round: they are shares
                     of the board, so this is a promise that can be kept on a
                     thin day. -->
                <ul class="bands">
                    @for (band of bands(); track band.tier) {
                    <li>{{ t(bandKey(band.tier), { n: band.target }) }}</li>
                    }
                </ul>
            </div>
        </div>

        <!-- Announced, not merely shown. Nothing announces mid-round: a
             judgement every half second would bury the result under itself. -->
        <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>

        <details>
            <summary tabindex="0">{{ t('story.daily.dig.how') }}</summary>
            <p class="line">{{ t('story.daily.dig.intro') }}</p>
            <p class="hint">{{ t('story.daily.dig.keys') }}</p>
        </details>
        }
    `,
    styles: [
        `
            /* One hole size, stated once, and sized from the window rather
               than from a guess. The frame is 92dvh tall, so the body a tab
               gets is proportional to the viewport height — measured at 197
               authored px on a 1440x900 desktop, 427 on a phone in portrait
               and 124 in landscape (probe, 2026-09-20). A board that cannot
               be seen without scrolling is not playable in ten seconds, so
               the cell tracks the viewport and clamps at both ends.

               THE dvh HERE NEEDS --ui-dialog-zoom-inv and has it: this is
               screen space, the pane carries zoom, and zoom multiplies
               viewport units — a bare 11dvh would be right at exactly one
               magnification (see ui-scale.config.ts). Both clamp bounds are
               plain authored px and both are audited against 2.5.8.
               (No backticks in this block: one inside a styles template
               literal ends it, and the compiler then blames an unrelated
               file — see the app CLAUDE.md.) */
            :host {
                --dig-cell: clamp(28px, calc(11dvh * var(--ui-dialog-zoom-inv, 0.3333)), 56px);
                display: block;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .line,
            .pot,
            .notice,
            .hint {
                margin: 0 0 8px;
            }

            .pot {
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .notice:empty {
                margin: 0;
            }

            .hint {
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            details {
                margin-bottom: 8px;
            }

            summary {
                cursor: pointer;
                min-height: var(--ui-target-min, 24px);
            }

            /* One line per band, no bullet column: the list is three short
               promises, and 16px of marker gutter is 16px the board wanted. */
            .bands {
                margin: 0 0 8px;
                padding: 0;
                list-style: none;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .play {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                margin-bottom: 8px;
            }

            .side {
                flex: 1 1 160px;
                min-width: 0;
            }

            .hud {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                margin-bottom: 6px;
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .hud .score {
                margin-right: auto;
            }

            .hud button {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                min-height: var(--ui-target-min, 24px);
            }

            .hud p {
                margin: 0;
            }

            .clock {
                font-variant-numeric: tabular-nums;
            }

            .board {
                display: flex;
                flex-direction: column;
                gap: 5px;
                flex: 0 0 auto;
            }

            .board-row {
                display: flex;
                gap: 5px;
            }

            /* The Aria grid cell is a wrapper, not a control: it never takes
               focus itself (the button inside it is the cell widget), so the
               pane-wide --lib-game-ring-clearance padding that styles.scss gives
               every [tabindex] is dead space here — it was widening the
               board by 36px. */
            .cell {
                display: block;
                padding: 0;
            }

            /* 2.5.8 Target Size: the SMALLEST step is 32 authored px inside
               a pane whose zoom never drops below MIN_UI_MAGNIFICATION
               (1.3), so the painted target never falls under 41 CSS px —
               comfortably over the 24px floor. No viewport unit anywhere in
               this component, so none of it needs the --ui-dialog-zoom-inv
               correction.

               Padding is deliberately NOT stated: styles.scss gives every
               pane control --lib-game-ring-clearance, and the inset focus ring
               is painted in exactly that band. A fixed box that centres its
               art was never at risk of the ring crossing its content — but
               it takes the clearance anyway, for the reason that rule
               states: an exemption list rots, and with border-box the
               padding costs this control nothing. The absolutely positioned
               art below therefore resolves against the PADDING box. */
            .hole {
                position: relative;
                display: block;
                box-sizing: border-box;
                width: var(--dig-cell);
                height: var(--dig-cell);
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 6px;
                background: color-mix(in srgb, var(--pmd-panel-bg) 85%, black);
                cursor: pointer;
                overflow: hidden;
            }

            .dirt {
                position: absolute;
                left: 10%;
                right: 10%;
                bottom: 0;
                height: 20%;
                border-radius: 50%;
                background: #3a2a18;
                box-shadow: inset 0 3px 4px rgba(0, 0, 0, 0.6);
            }

            .mole {
                position: absolute;
                left: 2%;
                right: 2%;
                bottom: 4%;
                height: 84%;
                image-rendering: pixelated;
                object-fit: contain;
                animation: dig-rise 140ms ease-out both;
            }

            .mole.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(var(--dig-cell) * 0.45);
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .hole.dugtrio {
                border-color: var(--pmd-gold-bright, #ffd54f);
            }

            .key {
                position: absolute;
                top: 0;
                right: 0;
                font-size: max(var(--ui-text-floor, 0px), 10px);
                line-height: 1;
                opacity: 0.55;
            }

            /* A tint ON TOP of a label that already says what happened —
               never the only channel (1.4.1). One 180ms fade, so nothing
               here can reach three changes a second (2.3.1). */
            .flash-hit {
                background: color-mix(in srgb, var(--pmd-gold, #c8a951) 45%, black);
            }

            .flash-miss {
                background: color-mix(in srgb, #7a2f2f 45%, black);
            }

            .board.live .hole {
                border-color: var(--pmd-gold, #c8a951);
            }

            @keyframes dig-rise {
                from {
                    transform: translateY(14px);
                    opacity: 0.4;
                }
                to {
                    transform: translateY(0);
                    opacity: 1;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .mole {
                    animation: none;
                }
            }
        `,
    ],
})
export class DailyDigComponent {
    private readonly daily = inject(DailyCycleService);
    private readonly town = inject(TownRecordsService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    private readonly trans = inject(TranslationService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly destroyRef = inject(DestroyRef);
    /** This stay at the patch, for the player numbers. */
    private readonly visit = inject(MINIGAME_VISITS).open('daily-dig');

    protected readonly phase = signal<DigPhase>('loading');
    protected readonly notice = signal('');
    protected readonly score = signal(0);
    protected readonly holes = signal<Hole[]>(
        Array.from({ length: DAILY_DIG.holes }, (_, index) => ({ index, mole: null, flash: null })),
    );
    protected readonly rows = computed(() => {
        const all = this.holes();
        return [all.slice(0, 3), all.slice(3, 6), all.slice(6, 9)];
    });
    /** Seconds left, or the countdown number before the round starts. */
    protected readonly remaining = signal(DAILY_DIG.durationMs);
    protected readonly countdown = signal(0);
    private readonly potItem = signal('');
    private readonly potMoney = signal(0);
    /** The two moles' faces (`SpeciesArtCache`); a missing one leaves the glyph. */
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    private board: DigSchedule = digSchedule(0);
    protected readonly bands = signal(
        tierTargets(this.board).filter(band => band.target > 0),
    );
    private machine: WhackMachine | null = null;
    private dayKey = '';
    private startedAt = 0;
    private frame = 0;
    private readonly flashTimers = new Map<number, ReturnType<typeof setTimeout>>();
    private countdownTimer?: ReturnType<typeof setTimeout>;

    protected readonly potLine = computed(() =>
        this.t('story.daily.dig.pot', {
            item: this.itemName(this.potItem()),
            money: String(this.potMoney()),
        }),
    );

    protected readonly clockLine = computed(() => {
        if (this.phase() === 'countdown') {
            return this.t('story.daily.dig.countdown', { n: String(this.countdown()) });
        }
        return this.t('story.daily.dig.time', {
            s: (Math.ceil(this.remaining() / 100) / 10).toFixed(1),
        });
    });

    constructor() {
        this.destroyRef.onDestroy(() => {
            this.stopClock();
            this.visit.close();
        });
        void this.load();
        void this.art.load(Object.values(MOLE_SPECIES).map(species => speciesPortrait(species)));
    }

    /**
     * Open on the day's real state. Offline this still resolves — the day
     * and the pot are both computed locally — so the tab always renders
     * something true rather than a spinner that never ends.
     */
    private async load(): Promise<void> {
        const day = await this.daily.resolve();
        if (this.destroyRef.destroyed) return;
        this.dayKey = day.dayKey;
        this.potItem.set(day.prize.itemId);
        this.potMoney.set(day.prize.money);
        // The board is the DAY's, not this visit's: everybody who plays
        // today plays the same moles, and reopening the tab cannot reroll a
        // thin round into a generous one.
        this.board = digSchedule(hashString(`dig:${day.dayKey}`));
        this.bands.set(tierTargets(this.board).filter(band => band.target > 0));

        const played = await this.town.dailyDigResult(day.dayKey);
        if (this.destroyRef.destroyed) return;
        if (played) {
            this.score.set(played.score);
            this.remaining.set(0);
            this.notice.set(
                this.t('story.daily.dig.spent', {
                    score: String(played.score),
                    result: this.tierLine(played.tier, played.itemId, played.money),
                }),
            );
            this.phase.set('done');
            return;
        }
        this.phase.set('ready');
    }

    /** 3-2-1, then the clock. Nothing times out on its own before this. */
    protected begin(): void {
        if (this.phase() !== 'ready') return;
        this.phase.set('countdown');
        const steps = Math.max(1, Math.round(DAILY_DIG.countdownMs / DAILY_DIG_UI.countdownStepMs));
        const step = (left: number): void => {
            if (this.destroyRef.destroyed) return;
            this.countdown.set(left);
            this.notice.set(this.t('story.daily.dig.countdown', { n: String(left) }));
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
            if (left <= 1) {
                this.countdownTimer = setTimeout(() => this.run(), DAILY_DIG_UI.countdownStepMs);
                return;
            }
            this.countdownTimer = setTimeout(() => step(left - 1), DAILY_DIG_UI.countdownStepMs);
        };
        step(steps);
    }

    /** The round itself: one rAF loop, absolute positions into the machine. */
    private run(): void {
        if (this.destroyRef.destroyed) return;
        this.machine = new WhackMachine(this.board);
        this.startedAt = performance.now();
        this.phase.set('playing');
        this.visit.roundStarted();
        this.score.set(0);
        this.remaining.set(this.board.durationMs);
        this.notice.set(this.t('story.daily.dig.go'));
        this.soundFx.play('menuConfirm', { volume: UI_SFX_VOLUME.textConfirm });
        const loop = (): void => {
            if (this.destroyRef.destroyed || !this.machine) return;
            const at = performance.now() - this.startedAt;
            this.machine.tick(at);
            this.paint(this.machine.active(at));
            const snapshot = this.machine.snapshot(at);
            this.score.set(snapshot.score);
            this.remaining.set(snapshot.remainingMs);
            if (this.machine.finished(at)) {
                void this.finish();
                return;
            }
            this.frame = requestAnimationFrame(loop);
        };
        this.frame = requestAnimationFrame(loop);
    }

    /** Pointer, Enter/Space on the focused cell, and the 1-9 keys all land here. */
    protected whack(hole: number): void {
        if (this.phase() !== 'playing' || !this.machine) return;
        const event = this.machine.whack(hole, performance.now() - this.startedAt);
        this.score.set(this.machine.snapshot(performance.now() - this.startedAt).score);
        this.flash(hole, event.kind === 'hit' ? 'hit' : 'miss');
        this.soundFx.play(event.kind === 'hit' ? 'menuConfirm' : 'menuCancel', {
            volume: UI_SFX_VOLUME.menuNav,
        });
    }

    /**
     * 1-9 whack a hole outright.
     *
     * The board is an arrow owner, so Aria already has the arrows and the
     * dialog walk already has Tab; the digits are the accelerator that keeps
     * a keyboard round about the moles rather than about travel. Stopped as
     * well as prevented — a digit means nothing else in this dialog, and a
     * bubbled keypress would reach the pane's own handlers.
     */
    protected onBoardKeydown(event: KeyboardEvent): void {
        if (this.phase() !== 'playing') return;
        const digit = Number(event.key);
        if (!Number.isInteger(digit) || digit < 1 || digit > DAILY_DIG.holes) return;
        event.preventDefault();
        event.stopPropagation();
        this.whack(digit - 1);
    }

    /** Close the round, price it, record it, then credit it. */
    private async finish(): Promise<void> {
        const machine = this.machine;
        if (!machine) return;
        this.machine = null;
        this.stopClock();
        this.paint([]);
        this.phase.set('done');
        this.visit.roundEnded('done');
        this.remaining.set(0);
        const result = machine.result();
        this.score.set(result.score);
        const pot = { itemId: this.potItem(), money: this.potMoney() };
        const reward = moleReward(result.score, this.board, pot);
        this.notice.set(
            this.t('story.daily.dig.done', {
                score: String(result.score),
                hits: String(result.hits),
                pops: String(result.pops),
                result: this.tierLine(reward.tier, reward.itemId, reward.money),
            }),
        );

        // Record BEFORE crediting: the row is both the play-once and the
        // pay-once bound, and `pay` comes back true exactly once per day.
        const { pay } = await this.town.recordDailyDig({
            dayKey: this.dayKey,
            score: result.score,
            tier: reward.tier,
            itemId: reward.itemId,
            money: reward.money,
            at: new Date().toISOString(),
        });
        if (!pay) return;
        let needsRoom = false;
        if (reward.itemId) {
            // The pot is OWED through the grant ledger, not pushed into the
            // bag: a full bag would otherwise leave the prize nowhere to go
            // with the day already spent. The day key is the grant id — the
            // same pay-once bound, durable on this side too.
            const delivery = await this.grants.grant({
                id: `dig:${this.dayKey}`,
                itemId: reward.itemId,
                source: 'dig',
                interactive: false,
            });
            needsRoom = delivery === 'pending';
        }
        if (reward.money > 0) await this.save.earnMoney(reward.money);
        this.sync.markDirty();
        if (needsRoom && !this.destroyRef.destroyed) {
            await this.grants.drain({ interactive: true });
        }
    }

    private paint(active: readonly ActiveMole[]): void {
        const up = new Map(active.map(mole => [mole.hole, mole.kind] as const));
        this.holes.update(holes =>
            holes.map(hole => {
                const mole = up.get(hole.index) ?? null;
                return mole === hole.mole ? hole : { ...hole, mole };
            }),
        );
    }

    private flash(hole: number, kind: 'hit' | 'miss'): void {
        clearTimeout(this.flashTimers.get(hole));
        this.holes.update(holes =>
            holes.map(entry => (entry.index === hole ? { ...entry, flash: kind } : entry)),
        );
        this.flashTimers.set(
            hole,
            setTimeout(() => {
                if (this.destroyRef.destroyed) return;
                this.holes.update(holes =>
                    holes.map(entry => (entry.index === hole ? { ...entry, flash: null } : entry)),
                );
            }, DAILY_DIG_UI.flashMs),
        );
    }

    private stopClock(): void {
        cancelAnimationFrame(this.frame);
        clearTimeout(this.countdownTimer);
        for (const timer of this.flashTimers.values()) clearTimeout(timer);
        this.flashTimers.clear();
    }

    /**
     * Whole literal keys rather than a `story.daily.dig.*.${id}` template:
     * `validate:story-keys` scans for string literals, and a key it cannot
     * see is a key it cannot guard (the rule `make-room-dialog` states).
     */
    private static readonly BAND_KEYS: Record<string, string> = {
        gold: 'story.daily.dig.band.gold',
        silver: 'story.daily.dig.band.silver',
        bronze: 'story.daily.dig.band.bronze',
    };
    private static readonly HOLE_KEYS: Record<string, string> = {
        empty: 'story.daily.dig.hole.empty',
        diglett: 'story.daily.dig.hole.diglett',
        dugtrio: 'story.daily.dig.hole.dugtrio',
    };
    private static readonly TIER_KEYS: Record<string, string> = {
        gold: 'story.daily.dig.tier.gold',
        silver: 'story.daily.dig.tier.silver',
        bronze: 'story.daily.dig.tier.bronze',
        none: 'story.daily.dig.tier.none',
    };

    protected bandKey(tier: string): string {
        return DailyDigComponent.BAND_KEYS[tier] ?? tier;
    }

    /** Every hole says what is in it, so the board is text before it is art. */
    protected holeLabel(hole: Hole): string {
        return this.t(DailyDigComponent.HOLE_KEYS[hole.mole ?? 'empty'], {
            n: String(hole.index + 1),
        });
    }

    protected portraitUrl(mole: MoleKind): string | undefined {
        return this.art.url(speciesPortrait(MOLE_SPECIES[mole])) ?? undefined;
    }

    private tierLine(tier: string, itemId: string | null, money: number): string {
        return this.t(DailyDigComponent.TIER_KEYS[tier] ?? tier, {
            item: this.itemName(itemId ?? ''),
            money: String(money),
        });
    }

    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
