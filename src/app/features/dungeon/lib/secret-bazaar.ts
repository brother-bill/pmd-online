/**
 * Secret Bazaar runtime (doc 30 §1.3.2) — the rules that sit between the
 * ledger in `DungeonTurnStore` and the five keepers in the hall. Pure logic,
 * no Phaser and no Angular: the scene, the dialog and the specs all reach the
 * bazaar through here, exactly as they reach Kecleon's stall through
 * `kecleon-shop.ts`.
 *
 * The shape of the feature, in one place:
 *
 *  - every keeper, their prices and Ursaring's shelf derive from the floor
 *    seed (`secret-bazaar.config.ts`), so each peer reads one bazaar without
 *    a single message being sent — bucket 1 of doc 10 §2.1, the same
 *    authority model as the in-dungeon shop;
 *  - each shelf row is one stack, sold once a floor
 *    (`DungeonTurnStore.bazaarWaresSold`), as a Kecleon ware is picked up
 *    once. The ledger is the buyer's own, like the rest of a purchase, so in
 *    a party each player has their own shelf;
 *  - a purchase is resolved on the BUYER's own client and nowhere else,
 *    because everything a keeper sells acts on the buyer's own party, bag
 *    and carried Poké (run money, then the wallet brought in). That is not
 *    a weaker guarantee than the shop's: the shop's host authority exists
 *    for the theft WAVE (entities), and nothing in the bazaar spawns
 *    anything;
 *  - paying is the only side effect that cannot be undone, so it happens
 *    last and never before the service is known to have applied.
 *
 * What is deliberately NOT here: Shedinja's escape does not end the run
 * itself, it only reports that it was bought. Ending a run is the store's
 * `setEndReason`, the scene owns the teardown, and a pure module reaching
 * into that would put two owners on the one irreversible step of a run.
 */
import {
    bazaarSellPrice,
    bazaarServicePrice,
    bazaarTradeReturn,
    bazaarWares,
} from '../config/secret-bazaar.config';
import type { BazaarServiceKind } from '../config/secret-bazaar.config';
import { getItemDef, isExclusiveItem } from '../../../shared/config/item-registry';
import type { DungeonTurnStore } from './turn-system/dungeon-turn.store';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { indefiniteItem } from '../../../shared/lib/items/indefinite-item';
import { bagLimitRoom } from '../../../shared/lib/items/item-stacking';
import { staysInBag } from '../../../shared/lib/items/stays-in-bag';

/**
 * One thing a keeper is offering: a row the counter sheet draws as a button.
 *
 * The label is a KEY, not a sentence. Everything in a dialog is i18n-keyed
 * (CLAUDE.md), and this module is where a sheet is decided — so it names the
 * key and supplies the parameters, and the dialog resolves both. The dungeon
 * MESSAGE LOG is the other half of this module's output and stays inline
 * English like the rest of the log.
 */
export interface BazaarOffer {
    /** Stable per sheet — what the dialog closes with. */
    id: string;
    /** `story.bazaar.offer.*`. */
    labelKey: string;
    labelParams?: Record<string, string | number>;
    /** Poké it costs (a purchase) or pays (Swalot buying); 0 = neither. */
    price: number;
    /** Greyed out, with `whyKey` saying so. */
    disabled?: boolean;
    /** `story.bazaar.why.*`. */
    whyKey?: string;
}

/** The counter sheet: who, what they say, and what they are offering. */
export interface BazaarSheet {
    kind: BazaarServiceKind;
    species: string;
    money: number;
    offers: BazaarOffer[];
}

/** One party member as a keeper sees it. */
export interface BazaarMember {
    /** The entity id the move PP is tracked under. */
    id: string;
    speciesName: string;
    stats: { hp: number; maxHp: number };
}

/**
 * The party's move PP, which lives in the turn engine's PP tracker rather
 * than on the member, so a keeper reads and refills it through here.
 */
export interface BazaarPartyPp {
    /** Is any of this member's moves below its max PP? */
    missing(id: string): boolean;
    /** Every one of this member's moves back to its max PP. */
    refill(id: string): void;
}

/** Everything a purchase needs to know about the party it acts on. */
export interface BazaarParty {
    /** Leader first, then allies — a heal fills all of them. */
    members: BazaarMember[];
    /** Their move PP: Kirlia's heal refills it along with HP. */
    pp: BazaarPartyPp;
    /** Current belly and its ceiling, for Mime Jr.'s sheet. */
    belly: number;
    maxBelly: number;
}

/** What `applyBazaarOffer` did, for the log and for the scene. */
export interface BazaarPurchase {
    ok: boolean;
    /** Keyed lines for the dungeon message log (`dungeon.log.bazaar.*`). */
    messages: LogLine[];
    /** Set when Shedinja was paid: the scene ends the run as an escape. */
    escaped?: boolean;
}

/** `story.bazaar.why.broke`, and the log line for the same refusal. */
const BROKE_KEY = 'story.bazaar.why.broke';
const BROKE = logLine('dungeon.log.bazaar.broke');
/** `story.bazaar.why.soldOut`: Ursaring already sold this shelf row. */
const SOLD_OUT_KEY = 'story.bazaar.why.soldOut';
/** The ware left the bag between the menu opening and the answer. */
const GONE = logLine('dungeon.log.bazaar.gone');

/** Kirlia has something to restore for this member: HP, or any move's PP. */
function needsKirlia(member: BazaarMember, pp: BazaarPartyPp): boolean {
    return member.stats.hp < member.stats.maxHp || pp.missing(member.id);
}

/** Swalot never gets it: the Egg, a client's box (`staysInBag`) or an exclusive item (doc 88 §3). */
function keptFromTrade(store: DungeonTurnStore, itemKey: string): boolean {
    return staysInBag(itemKey, store.inventory(), store.clientBoxes?.()) || isExclusiveItem(itemKey);
}

/**
 * What this keeper is offering right now.
 *
 * Every sheet is built from live state rather than cached: a player who
 * heals, walks away and comes back must see the heal greyed out, and the
 * only way that is true is if the sheet is a function of the party.
 */
export function bazaarSheet(
    kind: BazaarServiceKind,
    species: string,
    store: DungeonTurnStore,
    party: BazaarParty,
    floorSeed: number,
    dungeonLevel: number,
): BazaarSheet {
    // What the party carries: run money and the wallet brought in.
    const money = store.carriedMoney();
    const price = bazaarServicePrice(kind, dungeonLevel);
    const sheet: BazaarSheet = { kind, species, money, offers: [] };

    switch (kind) {
        case 'heal': {
            // Missing HP or missing PP: Kirlia restores both, so either one
            // is something to sell (a Discord request, 2026-12-10).
            const hurt = party.members.some(m => needsKirlia(m, party.pp));
            sheet.offers = [
                {
                    id: 'heal',
                    labelKey: 'story.bazaar.offer.heal',
                    price,
                    disabled: !hurt || money < price,
                    whyKey: !hurt
                        ? 'story.bazaar.why.unhurt'
                        : money < price
                          ? BROKE_KEY
                          : undefined,
                },
            ];
            return sheet;
        }
        case 'belly': {
            const hungry = party.belly < party.maxBelly;
            sheet.offers = [
                {
                    id: 'belly',
                    labelKey: 'story.bazaar.offer.belly',
                    price,
                    disabled: !hungry || money < price,
                    whyKey: !hungry
                        ? 'story.bazaar.why.full'
                        : money < price
                          ? BROKE_KEY
                          : undefined,
                },
            ];
            return sheet;
        }
        case 'escape': {
            sheet.offers = [
                {
                    id: 'escape',
                    labelKey: 'story.bazaar.offer.escape',
                    price,
                    disabled: money < price,
                    whyKey: money < price ? BROKE_KEY : undefined,
                },
            ];
            return sheet;
        }
        case 'wares': {
            // Each row is one stack, sold once, like a Kecleon ware on its
            // tile: a sold row stays on the sheet, greyed and saying so,
            // rather than vanishing from under the cursor.
            const sold = store.bazaarWaresSold();
            sheet.offers = bazaarWares(floorSeed, dungeonLevel).map(ware => {
                const gone = sold.includes(ware.itemKey);
                const broke = money < ware.buyPrice;
                return {
                    id: `buy:${ware.itemKey}`,
                    labelKey: ware.count > 1 ? 'story.bazaar.offer.buyMany' : 'story.bazaar.offer.buy',
                    labelParams: { item: ware.name, count: ware.count },
                    price: ware.buyPrice,
                    disabled: gone || broke,
                    whyKey: gone ? SOLD_OUT_KEY : broke ? BROKE_KEY : undefined,
                };
            });
            return sheet;
        }
        case 'trade': {
            // A stuck pile cannot be handed over any more than it can be
            // dropped (doc 30 §1.4) — offering it would be a button that
            // does nothing. Every other stack gets two rows: swallow it, or
            // sell it, because the bazaar charges Poké and a party that
            // arrives broke needs one way to raise some.
            sheet.offers = store
                .inventory()
                .map((slot, index) => ({ slot, index }))
                // An Egg is never sold or swapped (doc 91 §8), nor a client's
                // box, so neither gets a row.
                // Nor an exclusive item (doc 88 §3): it works from the bag.
                .filter(({ slot }) => !slot.sticky && slot.count > 0 && !keptFromTrade(store, slot.itemKey))
                .flatMap(({ slot, index }) => {
                    const name = getItemDef(slot.itemKey)?.name ?? slot.itemKey;
                    const paid = bazaarSellPrice(slot.itemKey, 1, dungeonLevel);
                    return [
                        {
                            id: `swap:${index}`,
                            labelKey: 'story.bazaar.offer.swap',
                            labelParams: { item: name },
                            price: 0,
                        },
                        {
                            id: `sell:${index}`,
                            labelKey: 'story.bazaar.offer.sell',
                            labelParams: { item: name },
                            price: -paid,
                        },
                    ];
                });
            return sheet;
        }
    }
}

/**
 * Buy it. Returns what happened, having already moved money, bag and party.
 *
 * `offerId` is one of the ids `bazaarSheet` minted, and an id this function
 * does not recognise is refused rather than guessed at — the sheet and this
 * are the two halves of one contract, and a silent fall-through would be a
 * free service.
 */
export function applyBazaarOffer(
    kind: BazaarServiceKind,
    offerId: string,
    store: DungeonTurnStore,
    party: BazaarParty,
    floorSeed: number,
    dungeonLevel: number,
): BazaarPurchase {
    const price = bazaarServicePrice(kind, dungeonLevel);
    const afford = (cost: number) => store.carriedMoney() >= cost;

    switch (offerId) {
        case 'heal': {
            if (!afford(price)) return { ok: false, messages: [BROKE] };
            const healed = party.members.filter(m => needsKirlia(m, party.pp));
            if (healed.length === 0) {
                return { ok: false, messages: [logLine('dungeon.log.bazaar.nobody-hurt')] };
            }
            for (const member of healed) {
                member.stats.hp = member.stats.maxHp;
                party.pp.refill(member.id);
            }
            store.spendCarriedMoney(price);
            return {
                ok: true,
                messages: [
                    logLine('dungeon.log.bazaar.heal-lede'),
                    logLine('dungeon.log.bazaar.healed', { amount: price }),
                ],
            };
        }
        case 'belly': {
            if (!afford(price)) return { ok: false, messages: [BROKE] };
            if (party.belly >= party.maxBelly) {
                return { ok: false, messages: [logLine('dungeon.log.bazaar.belly-full')] };
            }
            store.restoreBelly(party.maxBelly);
            store.spendCarriedMoney(price);
            return {
                ok: true,
                messages: [
                    logLine('dungeon.log.bazaar.belly-lede'),
                    logLine('dungeon.log.bazaar.belly-filled', { amount: price }),
                ],
            };
        }
        case 'escape': {
            if (!afford(price)) return { ok: false, messages: [BROKE] };
            store.spendCarriedMoney(price);
            return {
                ok: true,
                escaped: true,
                messages: [
                    logLine('dungeon.log.bazaar.escape-lede'),
                    logLine('dungeon.log.bazaar.escaped', { amount: price }),
                ],
            };
        }
    }

    if (offerId.startsWith('buy:')) {
        const itemKey = offerId.slice('buy:'.length);
        const ware = bazaarWares(floorSeed, dungeonLevel).find(w => w.itemKey === itemKey);
        if (!ware) return { ok: false, messages: [logLine('dungeon.log.bazaar.no-such-ware')] };
        if (store.bazaarWaresSold().includes(ware.itemKey)) {
            return { ok: false, messages: [logLine('dungeon.log.bazaar.sold-out', { item: ware.name })] };
        }
        if (!afford(ware.buyPrice)) return { ok: false, messages: [BROKE] };
        // Bag first: an item that will not fit must not cost money, and
        // `addToInventory` is the one thing here that can refuse.
        if (!store.addToInventory(ware.itemKey, ware.count)) {
            return { ok: false, messages: [logLine('dungeon.log.bazaar.bag-full')] };
        }
        store.spendCarriedMoney(ware.buyPrice);
        store.markBazaarWareSold(ware.itemKey);
        return {
            ok: true,
            messages: [
                logLine('dungeon.log.bazaar.bought', {
                    item: ware.name,
                    amount: ware.buyPrice,
                }),
            ],
        };
    }

    if (offerId.startsWith('swap:') || offerId.startsWith('sell:')) {
        const index = Number(offerId.slice(5));
        const slot = store.inventory()[index];
        if (!slot || slot.count <= 0) return { ok: false, messages: [GONE] };
        if (slot.sticky) return { ok: false, messages: [logLine('dungeon.log.bazaar.stuck')] };
        // No row offers a kept item (`keptFromTrade`); an offer id that names
        // one anyway is refused.
        if (keptFromTrade(store, slot.itemKey)) return { ok: false, messages: [logLine('dungeon.log.bazaar.no-swap')] };
        const name = getItemDef(slot.itemKey)?.name ?? slot.itemKey;

        if (offerId.startsWith('sell:')) {
            const paid = bazaarSellPrice(slot.itemKey, 1, dungeonLevel);
            if (store.removeInventorySlot(index, 1) === null) {
                return { ok: false, messages: [GONE] };
            }
            store.earnRunMoney(paid);
            return {
                ok: true,
                messages: [logLine('dungeon.log.bazaar.sold', { item: name, amount: paid })],
            };
        }

        // The swap. The return is decided BEFORE the item leaves, so a trade
        // that has nothing to give back is refused with the bag untouched.
        const back = bazaarTradeReturn(floorSeed, slot.itemKey, 1);
        // At its bag limit (doc 103) it could not be taken back either.
        if (!back || bagLimitRoom(store.inventory(), back) < 1) {
            return { ok: false, messages: [logLine('dungeon.log.bazaar.no-swap')] };
        }
        if (store.removeInventorySlot(index, 1) === null) {
            return { ok: false, messages: [GONE] };
        }
        if (!store.addToInventory(back, 1)) {
            // The slot we just freed was the only one, so this cannot
            // normally fail — but if it does, the item is on the floor of
            // Swalot's stomach and saying so is better than losing it
            // silently.
            return {
                ok: false,
                messages: [logLine('dungeon.log.bazaar.swap-no-room', { item: name })],
            };
        }
        return {
            ok: true,
            messages: [
                logLine('dungeon.log.bazaar.swap-in', { item: name }),
                logLine('dungeon.log.bazaar.swap-out', { item: indefiniteItem(back) }),
            ],
        };
    }

    return { ok: false, messages: [logLine('story.dungeon.item.no-effect')] };
}
