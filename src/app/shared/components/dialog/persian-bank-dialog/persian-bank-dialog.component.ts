import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';

/**
 * Persian Bank (doc 08): deposit carried Poké so it survives a team
 * collapse — the doc 03 §4 penalty only takes what you carry. Withdraw
 * before shopping; Kecleon only takes cash.
 */
@Component({
    selector: 'app-persian-bank-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Persian Bank">
            <h2 class="title">Persian Bank</h2>
            <p class="balances">
                <span class="balance" role="status">👜 Carried: {{ money() }} Poké</span>
                <span class="balance banked" role="status">🏦 Banked: {{ banked() }} Poké</span>
            </p>
            <p class="hint">Banked Poké is safe even if your team is defeated in a dungeon.</p>

            <div class="amount-row">
                <label class="amount-label" for="bank-amount">Amount</label>
                <input
                    id="bank-amount"
                    class="amount"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    [value]="amount()"
                    (input)="onAmountInput($event)" />
            </div>

            <div class="actions">
                <button
                    type="button"
                    class="action"
                    [disabled]="amount() < 1 || money() < amount()"
                    (click)="deposit(amount())">
                    Deposit
                </button>
                <button
                    type="button"
                    class="action"
                    [disabled]="amount() < 1 || banked() < amount()"
                    (click)="withdraw(amount())">
                    Withdraw
                </button>
                <button
                    type="button"
                    class="action"
                    [disabled]="money() === 0"
                    (click)="deposit(money())">
                    Deposit All
                </button>
                <button
                    type="button"
                    class="action"
                    [disabled]="banked() === 0"
                    (click)="withdraw(banked())">
                    Withdraw All
                </button>
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="action close" (click)="dialogRef.close()">Leave</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 420px;
                display: flex;
                flex-direction: column;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .balances {
                display: flex;
                gap: 16px;
                margin: 2px 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .balance {
                color: #ffd54f;
            }

            .balance.banked {
                color: #80d8ff;
            }

            .hint {
                margin: 0 0 10px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.75);
            }

            .amount-row {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 8px;
            }

            .amount-label {
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .amount {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 4px 8px;
            }

            .actions {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 4px;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 4px 12px;
                cursor: pointer;
            }

            .action:hover:not(:disabled) {
                background: rgba(255, 255, 255, 0.25);
            }

            .action:disabled {
                opacity: 0.4;
                cursor: not-allowed;
            }

            .close {
                margin-top: 10px;
                align-self: flex-end;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }
        `,
    ],
})
export class PersianBankDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    protected readonly money = signal(0);
    protected readonly banked = signal(0);
    private readonly amountRaw = signal('100');
    protected readonly amount = computed(() => {
        const n = Math.floor(Number(this.amountRaw()));
        return Number.isFinite(n) && n > 0 ? n : 0;
    });
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected onAmountInput(event: Event): void {
        this.amountRaw.set((event.target as HTMLInputElement).value);
    }

    protected async deposit(amount: number): Promise<void> {
        const moved = await this.save.depositMoney(amount);
        this.notice.set(
            moved
                ? `Persian: “${amount} Poké tucked away safely, meow.”`
                : 'Persian: “You aren’t carrying that much, meow.”',
        );
        await this.refresh();
    }

    protected async withdraw(amount: number): Promise<void> {
        const moved = await this.save.withdrawMoney(amount);
        this.notice.set(
            moved
                ? `Persian: “Here's your ${amount} Poké back. Spend it wisely!”`
                : 'Persian: “Your vault doesn’t hold that much, meow.”',
        );
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.money.set(profile.money);
        this.banked.set(profile.bankMoney ?? 0);
    }
}
