import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { DailyCycleService } from '../../../../core/services/daily/daily-cycle.service';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { CasinoTableComponent } from '../casino-dialog/casino-table.component';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { CoinTossComponent } from './coin-toss.component';
import type { CoinSide } from '../../../lib/minigames/casino';
import { BALANCE } from '../../../config/balance.config';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { getItemDef } from '../../../config/item-registry';

/** What the panel is showing right now. */
type FlipPhase = 'loading' | 'ready' | 'flipping' | 'done';

/**
 * Meowth's casino coin counter: paid heads-or-tails above the existing
 * once-a-day reward (design doc 21 §4, §4.3). CasinoTableComponent owns the
 * local wagers; the rules below describe only the free daily reward.
 *
 * The rule this dialog exists to keep: **the outcome is the server's**. It is
 * a one-shot reward, so a client that rolls its own coin is a client that
 * always wins — `POST /pmd/daily/claim` rolls it, stores it against the
 * server's own UTC day, and answers a replay with the stored roll rather than
 * a new one. Everything on this side is a mirror of that row.
 *
 * Which makes this the one surface in the game that is allowed to say "not
 * right now" when the server is unreachable (doc 21 §6 states the exception
 * outright). It does NOT roll locally and discard the result, and it does not
 * roll locally and claim a prize the server never recorded: it says the toss
 * needs a connection and leaves today's flip unspent, so it is still there
 * when the player reconnects. The day's PRIZE, by contrast, is a pure
 * function of the day key shared with api-time — so the panel can advertise
 * what is on offer with the network down.
 *
 * Accessibility (WCAG 2.2 AA): the result is ANNOUNCED through a live region
 * rather than only shown, every state is text (never colour or animation
 * alone), the Flip button is an ordinary focusable button reachable by
 * keyboard, gamepad and touch. Reduced motion shortens the toss and its
 * travel; it still lands on the server's result.
 */
@Component({
    selector: 'app-coin-flip-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, CasinoTableComponent, CoinTossComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.daily.coin.title')">
            <h2 class="title">{{ t('story.daily.coin.title') }}</h2>

            <app-casino-table game="coin" />
            <h3 class="body">{{ t('story.casino.daily') }}</h3>

            @if (phase() === 'loading') {
            <p class="body">{{ t('story.daily.coin.loading') }}</p>
            } @else {
            <p class="body">{{ t('story.daily.coin.intro') }}</p>
            <p class="prize">{{ prizeLine() }}</p>

            <app-coin-toss
                [side]="coinSide()"
                [spinning]="spinning()"
                [duration]="flipDuration"
                [reduced]="reducedMotion" />

            <!-- Announced, not merely displayed -->
            <p class="outcome" role="status" aria-live="polite">{{ notice() }}</p>
            }

            <div class="actions" pmdDialogFooter>
                @if (canFlip()) {
                <button
                    type="button"
                    class="pmd-button pmd-button--primary"
                    [disabled]="phase() === 'flipping'"
                    (click)="flip()">
                    {{ t('story.daily.coin.flip') }}
                </button>
                }
                <button type="button" class="pmd-button" (click)="dialogRef.close()">
                    {{ t('story.daily.coin.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body,
            .prize,
            .outcome {
                margin: 0 0 10px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .prize {
                color: var(--pmd-gold-bright, #ffd54f);
            }

            .outcome:empty {
                margin: 0;
            }

            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class CoinFlipDialogComponent {
    private readonly casinoTable = viewChild(CasinoTableComponent);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly daily = inject(DailyCycleService);
    private readonly town = inject(TownRecordsService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    private readonly trans = inject(TranslationService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly destroyRef = inject(DestroyRef);
    private revealTimer?: ReturnType<typeof setTimeout>;
    private finishReveal?: () => void;
    protected readonly coinSide = signal<CoinSide>('heads');
    protected readonly spinning = signal(false);
    protected reducedMotion = false;
    protected flipDuration: number = BALANCE.casino.coinFlipMs;

    protected readonly phase = signal<FlipPhase>('loading');
    /** The result line, or the refusal line. Empty until something happened. */
    protected readonly notice = signal('');
    private readonly prizeItem = signal('');
    private readonly prizeMoney = signal(0);

    /** Hidden once today's flip is spent: there is nothing left to press. */
    protected readonly canFlip = computed(
        () => this.phase() === 'ready' || this.phase() === 'flipping',
    );

    protected readonly prizeLine = computed(() =>
        this.t('story.daily.coin.prize', {
            item: this.itemName(this.prizeItem()),
            money: String(this.prizeMoney()),
        }),
    );

    constructor() {
        this.destroyRef.onDestroy(() => {
            clearTimeout(this.revealTimer);
            // Closing skips only presentation. A recorded prize is still owed.
            this.finishReveal?.();
        });
        void this.load();
    }

    /**
     * Open on the day's real state. Offline this still resolves — the day,
     * the visitor and the prize are all computed locally — so the panel
     * always renders something true rather than a spinner that never ends.
     */
    private async load(): Promise<void> {
        const day = await this.daily.resolve();
        this.prizeItem.set(day.coinPrize.itemId);
        this.prizeMoney.set(day.coinPrize.money);

        const spent = await this.town.coinFlipOutcome(day.dayKey);
        if (spent) {
            this.coinSide.set(spent.won ? 'heads' : 'tails');
            this.notice.set(this.outcomeLine(spent.won, spent.itemId, spent.money, true));
            this.phase.set('done');
            return;
        }
        this.phase.set('ready');
    }

    protected async flip(): Promise<void> {
        if (this.phase() !== 'ready') return;
        this.phase.set('flipping');
        this.notice.set(this.t('story.daily.coin.loading'));

        const outcome = await this.daily.claimCoinFlip();

        // Neither refusal spends anything, on either side: the flip is still
        // there next time. Back to 'ready' so the button stays pressable the
        // moment the connection comes back.
        if (outcome.kind === 'signed-out') {
            this.notice.set(this.t('story.daily.coin.signed-out'));
            this.phase.set('ready');
            return;
        }
        if (outcome.kind === 'offline') {
            this.notice.set(this.t('story.daily.coin.offline'));
            this.phase.set('ready');
            return;
        }

        // The server's day is the one recorded, not the one we were showing —
        // that is the point of asking it, and it is what a device clock
        // cannot move.
        const won = outcome.kind === 'won';
        const itemId = won ? outcome.prize.itemId : null;
        const money = won ? outcome.prize.money : 0;

        // Record BEFORE crediting: the row is the pay-once bound, and
        // `pay` comes back true exactly once per winning day.
        const { pay } = await this.town.recordCoinFlip({
            dayKey: outcome.dayKey,
            won,
            itemId,
            money,
            at: new Date().toISOString(),
        });
        let needsRoom = false;
        if (pay && itemId) {
            // The pot is OWED through the grant ledger, not pushed into the
            // bag: `pay` comes back true exactly once per winning day, so a
            // full bag used to leave the prize nowhere to go and a reload
            // mid-credit lost it with the server row already spent. The
            // day key is the grant id — the same pay-once bound, now
            // durable on this side too.
            const delivery = await this.grants.grant({
                id: `coin:${outcome.dayKey}`,
                itemId,
                source: 'coin',
                interactive: false,
            });
            needsRoom = delivery === 'pending';
            if (money > 0) await this.save.earnMoney(money);
            this.sync.markDirty();
        }

        // Save/owe everything before the animation so reload cannot lose a
        // reward. Only the make-room prompt waits behind the reveal.
        await this.reveal(won);
        if (this.destroyRef.destroyed) return;
        this.notice.set(this.outcomeLine(won, itemId, money, outcome.alreadyClaimed));
        this.phase.set('done');
        if (pay) await this.casinoTable()?.refresh();
        if (needsRoom) await this.grants.drain({ interactive: true });
    }

    private async reveal(won: boolean): Promise<void> {
        // The server's result and pay-once record precede the visual. Prize
        // prompts wait until landing so a full bag cannot give away the win.
        if (this.destroyRef.destroyed) return;
        this.coinSide.set(won ? 'heads' : 'tails');
        this.reducedMotion =
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        this.flipDuration = this.reducedMotion
            ? BALANCE.casino.coinFlipReducedMs
            : BALANCE.casino.coinFlipMs;
        this.spinning.set(true);
        this.notice.set(this.t('story.daily.coin.flipping'));
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        await new Promise<void>(resolve => {
            this.finishReveal = resolve;
            this.revealTimer = setTimeout(resolve, this.flipDuration);
        });
        this.finishReveal = undefined;
        if (this.destroyRef.destroyed) return;
        this.spinning.set(false);
        this.soundFx.play(won ? 'menuConfirm' : 'menuCancel', {
            volume: UI_SFX_VOLUME.textConfirm,
        });
    }

    /**
     * One sentence for every terminal state. `replay` covers both ways a
     * player meets an already-resolved flip — reopening the dialog, and the
     * server answering a second claim with the stored roll — because they are
     * the same fact and deserve the same words.
     */
    private outcomeLine(
        won: boolean,
        itemId: string | null,
        money: number,
        replay: boolean,
    ): string {
        if (!won) {
            return this.t(replay ? 'story.daily.coin.spent-lost' : 'story.daily.coin.lost');
        }
        return this.t(replay ? 'story.daily.coin.spent-won' : 'story.daily.coin.won', {
            item: this.itemName(itemId ?? ''),
            money: String(money),
        });
    }

    private itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
