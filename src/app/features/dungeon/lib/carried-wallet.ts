import { InjectionToken, inject, type Provider } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DungeonRunService } from '../services/dungeon-run.service';

/**
 * The home wallet as the dungeon sees it (owner 2026-12-06, split from
 * #5850): Poké carried into a dungeon pays at a Kecleon shop or a bazaar
 * keeper, run money first (`carried-money.ts`). `DungeonTurnStore` reads it
 * when a run starts and hands every debit from it back here.
 *
 * A seam rather than `SaveService` in the store, so a spec that injects the
 * store builds no save: the default carries nothing and spends nothing, and
 * `provideCarriedWallet()` (called in `app.config.ts`) is the real one.
 */
export interface CarriedWallet {
    /**
     * The wallet as the save holds it, less any debit still on its way
     * there. 0 for a dojo bout, which is not an expedition: its wallet is
     * never offered.
     */
    read(): Promise<number>;
    /**
     * Take `amount` out of the saved wallet. The store has already spent it,
     * so this is fire-and-forget: writes go one after another, and a failure
     * is reported rather than thrown at a shop that has already handed over
     * the goods.
     */
    debit(amount: number): void;
}

/** No wallet: a spec, or anything that never provided the real one. */
export const NO_CARRIED_WALLET: CarriedWallet = {
    read: async () => 0,
    debit: () => undefined,
};

export const CARRIED_WALLET = new InjectionToken<CarriedWallet>('CARRIED_WALLET', {
    providedIn: 'root',
    factory: () => NO_CARRIED_WALLET,
});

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
        private readonly isDojo: () => boolean = () => false,
    ) {}

    read(): Promise<number> {
        if (this.isDojo()) return Promise.resolve(0);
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
            return new SaveCarriedWallet(inject(SaveService), inject(CrashReportService), () => runs.isDojo());
        },
    };
}
