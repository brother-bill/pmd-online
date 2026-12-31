import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { documentLocale } from '../../../shared/lib/util/intl-locale';

/** What one press is about to do to several things, every copy counted in `count`. */
export type ManyThings =
    /** `price`: Poké for all of it. `item`: its name, where all of it is copies of one thing. */
    | { readonly way: 'sell' | 'buy'; readonly count: number; readonly price: number; readonly item?: string }
    /** Copies of one item given to a Pokémon, which eats them. */
    | { readonly way: 'give'; readonly count: number; readonly item: string; readonly name: string }
    /** `used`: the materials it takes, every copy counted. */
    | { readonly way: 'craft'; readonly count: number; readonly item: string; readonly used: number }
    /** `count` items handed over for one. */
    | { readonly way: 'swap'; readonly count: number; readonly item: string };

const TITLES: Readonly<Record<ManyThings['way'], string>> = {
    sell: 'story.market.action.sell',
    buy: 'story.market.action.buy',
    give: 'story.many.give_title',
    craft: 'story.crafting.craft',
    swap: 'story.swapshop.swap',
};

function bodyKey(asked: ManyThings): string {
    switch (asked.way) {
        case 'sell':
            return asked.item === undefined ? 'story.many.sell' : 'story.many.sell_item';
        case 'buy':
            return asked.item === undefined ? 'story.many.buy' : 'story.many.buy_item';
        case 'give':
            return 'story.many.give';
        case 'craft':
            return 'story.many.craft';
        case 'swap':
            return 'story.many.swap';
    }
}

/**
 * The question before one press sells, pays for or uses up several things
 * (owner 2026-12-31), for `DialogService.confirm()`: what will happen, with
 * how many and for how much, and No in focus. One thing for one press never
 * asks, nor does anything that can be undone: `docs/audit/bulk-actions.md`
 * has every such action and why it asks or does not.
 */
export function manyQuestion(t: (key: string, params?: Record<string, string | number>) => string, asked: ManyThings): ConfirmData {
    const { way, ...said } = asked;
    const params = Object.fromEntries(
        Object.entries(said).map(([name, value]) => [name, typeof value === 'number' ? value.toLocaleString(documentLocale()) : value]),
    );
    return {
        title: t(TITLES[way]),
        body: t(bodyKey(asked), params),
        confirmLabel: t(TITLES[way]),
        cancelLabel: t('story.market.action.dismiss'),
        defaultTo: 'cancel',
    };
}
