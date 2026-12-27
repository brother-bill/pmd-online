import { BehaviorSubject } from 'rxjs';

/** The slice of `SaveService` the packs' home and shop use, over a home and a purse of its own. */
export function homeSave(start: { readonly money?: number; readonly placed?: readonly Record<string, unknown>[] } = {}) {
    const state = { money: start.money ?? 0, placed: [...(start.placed ?? [])] };
    const profile = new BehaviorSubject({ money: state.money });
    const pay = (amount: number): void => {
        state.money += amount;
        profile.next({ money: state.money });
    };
    return {
        state,
        profileChanges: () => profile.asObservable(),
        getTownLook: async () => ({ leader: null, look: null as { species: string } | null }),
        getHome: async () => ({ placed: state.placed }),
        changeHomeIfOwned: async (change: (home: { placed: Record<string, unknown>[] }) => { placed: Record<string, unknown>[] }) => {
            state.placed = structuredClone(change({ placed: state.placed }).placed);
            return { placed: state.placed };
        },
        buyHomeWares: async (price: number, take: (home: { placed: Record<string, unknown>[] }, mark: string) => { placed: Record<string, unknown>[] } | null) => {
            const patch = take({ placed: state.placed }, 'mark-1');
            if (!patch) return 'refused';
            if (state.money < price) return 'short';
            state.placed = structuredClone(patch.placed);
            pay(-price);
            return 'bought';
        },
        spendMoney: async (amount: number) => {
            if (state.money < amount) return false;
            pay(-amount);
            return true;
        },
        earnMoney: async (amount: number) => pay(amount),
    };
}
