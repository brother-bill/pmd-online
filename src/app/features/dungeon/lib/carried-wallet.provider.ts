import { inject, type Provider } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DungeonRunService } from '../services/dungeon-run.service';
import { CARRIED_WALLET, type CarriedWallet } from './carried-wallet';

type WalletSave = Pick<SaveService, 'findProfile' | 'spendMoney'>;
type WalletReports = Pick<CrashReportService, 'reportRejection' | 'captureDegradation'>;

/**
 * The save's wallet (`profile.money`). Reads and debits share one queue, so
 * a read never lands between a debit and its write; a read that starts
 * while a debit is still queued behind it subtracts that debit, so the
 * store never sees money it has already spent.
 */
export class SaveCarriedWallet implements CarriedWallet {
    private pending = 0;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly save: WalletSave,
        private readonly reports: WalletReports,
        /**
         * A run that keeps nothing (`DungeonRunService.keepsNothing`: a dojo
         * bout, a seeded run) carries no wallet: Kecleon sells against the
         * run's own Poké alone, so the save's money never reaches a run that
         * sends nothing home (doc 87 §4.1).
         */
        private readonly noWallet: () => boolean = () => false,
    ) {}

    read(): Promise<number> {
        if (this.noWallet()) return Promise.resolve(0);
        const money = this.queue
            .then(() => this.save.findProfile())
            .then(profile => Math.max(0, (profile?.money ?? 0) - this.pending));
        this.queue = money.catch(() => undefined);
        return money;
    }

    debit(amount: number): void {
        if (!(amount > 0)) return;
        this.pending += amount;
        this.queue = this.queue
            .then(() => this.save.spendMoney(amount))
            .then(spent => {
                // The wallet moved under the run (another tab, say) and could
                // not cover what a shop had already taken.
                if (!spent) {
                    this.reports.captureDegradation(
                        'dungeon/wallet-debit-short',
                        'A dungeon purchase could not be taken from the wallet',
                        { amount: String(amount) },
                    );
                }
            })
            .catch(this.reports.reportRejection('dungeon/wallet-debit'))
            .finally(() => {
                this.pending -= amount;
            });
    }
}

/** The real wallet, over the save. Called in `app.config.ts`. */
export function provideCarriedWallet(): Provider {
    return {
        provide: CARRIED_WALLET,
        useFactory: () => {
            const runs = inject(DungeonRunService);
            return new SaveCarriedWallet(inject(SaveService), inject(CrashReportService), () => runs.keepsNothing());
        },
    };
}
