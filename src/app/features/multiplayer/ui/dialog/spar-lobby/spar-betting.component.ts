import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SparBettingService } from '../../../services/spar-betting.service';
import { DojoSessionService } from '../../../services/dojo-session.service';
import { PartySessionService } from '../../../services/party-session.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { LibGameButtonDirective, LibGameRangeDirective } from '@singularity/ngx-ui';

/** Lives inside the existing dojo/party PmdDialogFrame and its gamepad focus scope. */
@Component({
    imports: [LibGameButtonDirective, LibGameRangeDirective],
    selector: 'app-spar-betting',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h3>{{ t('story.dojo.betting.title') }}</h3>
        <p>{{ t('story.dojo.betting.rules', { payout: rules.winReturn }) }}</p>
        <p>{{ t('story.dojo.betting.trust', { minutes: rules.sparPoolLifetimeMs / 60000 }) }}</p>
        @if (betting.isHost() && !betting.active()) {
        <button type="button" libGameBtn variant="secondary" [disabled]="!canOpen()" (click)="open()">
            {{ t('story.dojo.betting.open') }}
        </button>
        } @if (betting.pool(); as pool) {
        <p>
            {{ t('story.dojo.betting.match', { a: name(pool.seats[0]), b: name(pool.seats[1]) }) }}
        </p>
        <p role="status" aria-live="polite" aria-atomic="true">{{ phaseLabel() }}</p>
        @if (betting.canBet()) {
        <p>{{ t('story.casino.carried', { money: betting.money() }) }}</p>
        <label for="spar-bet">{{ t('story.casino.bet') }}: {{ t('common_units.poke', { amount: amount() }) }}</label>
        <input
            id="spar-bet"
            type="range"
            libGameRange
            [min]="rules.minBet"
            [max]="rules.sparMaxBet"
            [step]="rules.betStep"
            [value]="amount()"
            [disabled]="busy()"
            (input)="setAmount($event)" />
        <div class="actions">
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || amount() > betting.money()"
                (click)="bet('a')">
                {{ t('story.dojo.betting.choose', { name: name(pool.seats[0]) }) }}
            </button>
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || amount() > betting.money()"
                (click)="bet('b')">
                {{ t('story.dojo.betting.choose', { name: name(pool.seats[1]) }) }}
            </button>
        </div>
        } @if (betting.active() && pool.host === session.selfId) {
        <button type="button" libGameBtn variant="secondary" (click)="betting.cancel()">
            {{ t('story.dojo.betting.cancel') }}
        </button>
        } }
        <p role="status" aria-live="polite" aria-atomic="true">{{ receiptLabel() }}</p>
        @if (error() || betting.error()) {
        <p role="alert">{{ t('story.dojo.betting.error') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }
            h3,
            p {
                margin: 0 0 8px;
            }
            h3 {
                font-size: inherit;
                color: var(--pmd-gold-bright);
            }
            .lib-game-range {
                display: block;
                width: 100%;
                margin: 8px 0;
            }
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-bottom: 8px;
            }
        `,
    ],
})
export class SparBettingComponent {
    protected readonly betting = inject(SparBettingService);
    protected readonly dojo = inject(DojoSessionService);
    protected readonly session = inject(PartySessionService);
    private readonly trans = inject(TranslationService);
    protected readonly rules = BALANCE.casino;
    protected readonly amount = signal<number>(BALANCE.casino.defaultBet);
    protected readonly busy = signal(false);
    protected readonly error = signal(false);

    constructor() {
        void this.betting.refresh().catch(() => this.error.set(true));
    }

    protected canOpen(): boolean {
        return (
            this.betting.ready() &&
            this.dojo.blockReason() === null &&
            this.dojo.ruleset().mode === '1v1' &&
            this.dojo.ruleset().bestOf === 1
        );
    }

    protected open(): void {
        this.betting.open(this.dojo.seats(), this.dojo.ruleset());
    }
    protected name(id: string): string {
        return id === this.session.selfId
            ? this.t('story.dojo.lobby.seat-you')
            : this.session.peers().find(peer => peer.peerId === id)?.name ?? id;
    }
    protected setAmount(event: Event): void {
        this.amount.set(Number((event.target as HTMLInputElement).value));
    }
    protected async bet(team: 'a' | 'b'): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        this.error.set(false);
        try {
            await this.betting.bet(team, this.amount());
        } catch {
            this.error.set(true);
            try {
                await this.betting.refresh();
            } catch {
                return;
            }
        } finally {
            this.busy.set(false);
        }
    }
    protected phaseLabel(): string {
        switch (this.betting.pool()?.phase) {
            case 'open':
                return this.t('story.dojo.betting.window');
            case 'running':
                return this.t('story.dojo.betting.locked');
            case 'settled':
                return this.t('story.dojo.betting.settled');
            default:
                return this.t('story.dojo.betting.refunded');
        }
    }
    protected receiptLabel(): string {
        const receipt = this.betting.receipt();
        if (!receipt) return '';
        if (receipt.status === 'pending') {
            const accepted =
                this.betting.pool()?.wagers[this.session.selfId]?.id === receipt.wager.id;
            return this.t(accepted ? 'story.dojo.betting.accepted' : 'story.dojo.betting.pending');
        }
        const outcome =
            receipt.status === 'refund'
                ? this.t('story.dojo.betting.refunded')
                : receipt.status === 'win'
                ? this.t('story.casino.win')
                : this.t('story.casino.loss');
        return this.t('story.casino.result', {
            outcome,
            bet: receipt.wager.amount,
            payout: receipt.payout,
        });
    }
    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
