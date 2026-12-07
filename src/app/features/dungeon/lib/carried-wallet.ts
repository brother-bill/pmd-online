import { InjectionToken } from '@angular/core';

/**
 * The home wallet as the dungeon sees it (owner 2026-12-06, split from
 * #5850): Poké carried into a dungeon pays at a Kecleon shop or a bazaar
 * keeper, run money first (`carried-money.ts`). `DungeonTurnStore` reads it
 * when a run starts and hands every debit from it back here.
 *
 * A seam rather than `SaveService` in the store, so a spec that injects the
 * store builds no save: the default carries nothing and spends nothing, and
 * `provideCarriedWallet()` (`carried-wallet.provider.ts`, called in
 * `app.config.ts`) is the real one. This file imports no service, so the
 * store that reads the token adds no edge to the save's import graph.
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
