/**
 * The wiki's Money & shops page (player report 2026-12-09: the wiki needs
 * "more information on basics"). Buying was spread over the items, home,
 * trading and Colosseum sections, and nothing said which seller takes which
 * money.
 *
 * Every row of the seller table names a place whose code takes or pays
 * money, and what pays: `SaveService.spendMoney` and `buyCamp` take the Poké
 * you carry, `buyHomeDeed` and `buyYardPlot` take banked Poké, the Import
 * stall and the Trade Post move the Post wallet on the server
 * (`MARKET_CONFIG`), and the three prize walls spend their own tickets
 * (`yard-tickets.ts`, `fishing-records.ts`, `dojo-tickets.ts`). `wiki-shops.content.spec.ts`
 * holds each row to that code, and every price here is read from the table
 * the game charges from.
 */
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import { BALANCE } from '../../shared/config/balance.config';
import { HOME_TIERS } from '../../shared/config/home.config';
import { PIT_NAME } from '../../shared/config/pit-config';
import { getItemDef } from '../../shared/config/item-registry';
import type { CraftIngredient } from '../../shared/config/craft-recipes.config';
import { YARD_PLOTS, yardPlotPrice } from '../../shared/config/home/yard-plots.config';
import { EVOLUTION_STALL_DUNGEONS } from '../../shared/config/shops/evolution-stall.config';
import { dailyShopStockSizes } from '../../shared/config/shops/shop.config';
import { TM_TIERS, allTms, type TmTier } from '../../shared/config/shops/tm-stall.config';
import { DOJO_PRIZES, type DojoPrize } from '../../shared/config/dojo/dojo.config';
import { furnitureConverts } from '../../shared/config/pack-assets';
import { fishingPrizesOffered } from '../../shared/config/fishing/fishing.config';
import { BAZAAR_STALLS } from '../dungeon/config/secret-bazaar.config';
import { CAFE_COSMETICS } from '../restaurant/config/restaurant-quests.config';
import { CLUB_BAR } from '../rhythm/config/rhythm.config';
import { yardPrizesOffered, type YardPrizeKind } from '../town/config/yard-prizes';
import { commas, countOf, listAnd, percent, sentenceCase, wikiSection } from './lib/wiki-words';
import { FRIEND_AREAS_SECTION_ID } from './wiki-friend-areas.content';
import { EVOLUTION_SECTION_ID } from './wiki-treasure.content';
import type { WikiLink, WikiSection, WikiTable } from './wiki.models';

export const SHOPS_SECTION_ID = 'shops';

/** The guide's tables of every control and setting, built from the bindings (`scripts/site-pages/pages/guide`). */
export const GUIDE_CONTROLS_URL = 'https://pmd-online.com/guide/#controls';
export const GUIDE_SETTINGS_URL = 'https://pmd-online.com/guide/#settings';

/**
 * What pays. Three purses of Poké, and tickets, which come in kinds that
 * are each spent where they are earned.
 */
export type Purse = 'carried' | 'bank' | 'post' | 'yard-tickets' | 'pond-tickets' | 'dojo-tickets';

export const PURSE_NAMES: Readonly<Record<Purse, string>> = {
    carried: 'Poké you carry',
    bank: 'Persian’s bank',
    post: 'The Post wallet',
    'yard-tickets': 'Play Yard tickets',
    'pond-tickets': 'Pond tickets',
    'dojo-tickets': 'Dojo tickets',
};

/** One place that sells or buys. `id` is for the spec, never shown. */
export interface ShopRow {
    id: string;
    who: string;
    where: string;
    what: string;
    pays: Purse;
}

const span = (values: readonly number[], unit: string): string => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    return low === high ? `${commas(low)} ${unit}` : `${commas(low)} to ${commas(high)} ${unit}`;
};

const homeLoans = HOME_TIERS.map(tier => tier.loanPoke).filter(price => price > 0);
const yardPrices = YARD_PLOTS.filter(plot => plot.offered).map(plot => yardPlotPrice(plot.id));
const cafeCosmeticPrices = CAFE_COSMETICS.map(cosmetic => cosmetic.price).filter(price => price > 0);
const stallDungeons = Object.keys(EVOLUTION_STALL_DUNGEONS).length;
const keeper = (key: (typeof BAZAAR_STALLS)[number]['key']): string => BAZAAR_STALLS.find(stall => stall.key === key)?.species ?? key;

/** The pond prize kinds, as the pond's own table names them. */
const POND_PRIZE_WORDS: Readonly<Record<ReturnType<typeof fishingPrizesOffered>[number]['kind'], string>> = {
    'rod-skin': 'rod skins',
    furniture: 'furniture',
    ware: 'furniture',
    emote: 'emotes',
};
const YARD_PRIZE_WORDS: Readonly<Record<YardPrizeKind, string>> = {
    furniture: furnitureConverts() ? 'furniture' : 'home tables and furniture',
    ware: 'furniture',
    phrase: 'Quick Chat phrases',
};
const DOJO_PRIZE_WORDS: Readonly<Record<DojoPrize['kind'], string>> = {
    accessory: 'Wardrobe pieces',
    furniture: 'furniture',
};
const kindsOf = <K extends string>(rows: readonly { kind: K }[], words: Readonly<Record<K, string>>): string =>
    listAnd([...new Set(rows.map(row => words[row.kind]))]);

/**
 * TMs, and where a player gets one (parent #6397, Discord: "no Rain Dance
 * TM"; every disc asked for existed, but the wiki never said where to get
 * one). A TM's tier (`TM_LIST`, `tmTier`) decides which dungeon level a TM
 * stall first stocks it at and what Electivire asks to teach its move, so
 * the words for a tier are said once, here. `wiki-shops.content.spec.ts`
 * holds each word to the discs of that tier.
 */
export const TM_TIER_WORDS: Readonly<Record<TmTier, string>> = {
    1: 'mostly status moves',
    2: 'most attacks',
    3: 'the strongest attacks',
};

/** Every disc still sold: the catalog the purple counter and the TM stalls draw from. */
export const TM_CATALOG_SIZE = allTms().length;

/** A crafted bundle in the wiki's `Name ×qty` style, names from the registry. */
export const materialBundle = (cost: readonly CraftIngredient[]): string =>
    listAnd(cost.map(input => `${getItemDef(input.itemId)?.name ?? input.itemId} ×${input.qty}`));

/** Electivire's price for each tier, shallowest first. */
export const TM_TUTOR_PRICE_WORDS = TM_TIERS
    .map(tier => `${materialBundle(BALANCE.tmSupply.tutorCost[tier])} for a tier ${tier} move (${TM_TIER_WORDS[tier]})`)
    .join('; ');

/** The TM page's sentence on the move tutor's row, or nothing while the page is off. */
const TM_TUTOR_WORDS = BALANCE.tmSupply.tutorEnabled
    ? ` His TM page teaches any TM move the Pokémon can learn, with no disc, paid in crafted materials: ${TM_TUTOR_PRICE_WORDS}.`
    : '';

const purpleShelf = dailyShopStockSizes('tms', 0);
const { minDungeonLevel, stallStockSize, stallBasePrice } = BALANCE.tmSupply;
/** The cheapest disc at the purple counter, which every stall price stays under. */
export const TM_COUNTER_LOW = Math.min(...allTms().map(item => item.buyPrice));

/** Every seller and buyer, town first, then the dungeons, the Post and the prize walls. */
export const SHOP_ROWS: readonly ShopRow[] = [
    {
        id: 'kecleon-items', who: 'Green Kecleon', where: 'Pokémon Square',
        what: 'Sells food, seeds, orbs, ordinary held items and Link Boxes, a new stock each game day. Buys back anything else of value but TMs, furniture and Mega stones.',
        pays: 'carried',
    },
    {
        id: 'kecleon-tms', who: 'Purple Kecleon', where: 'Pokémon Square',
        what: `Sells TMs, a new stock each game day: ${span(purpleShelf, `discs of the ${commas(TM_CATALOG_SIZE)} there are`)}, so any one disc is rarely there.${BALANCE.tmSupply.tutorEnabled ? ' For one particular move, Electivire on the Guild Grounds teaches it with no disc.' : ''} Buys TMs back.`,
        pays: 'carried',
    },
    {
        id: 'kecleon-megas', who: 'Kecleon’s Mega counter', where: 'Pokémon Square',
        what: 'Always sells every Mega stone. Buys Mega stones back.',
        pays: 'carried',
    },
    {
        id: 'persian', who: 'Persian', where: 'Pokémon Square',
        what: `Sells the loans that grow your house, ${span(homeLoans, 'Poké')}, and bigger yards, ${span(yardPrices, 'Poké')}.`,
        pays: 'bank',
    },
    {
        id: 'wares', who: 'Sudowoodo’s Wares', where: 'Your camp, beside the west road',
        what: 'Sells furniture, wallpaper, emotes, Wardrobe pieces, watering cans, crafting stations, tools, materials and recipe scrolls. Buys furniture back.',
        pays: 'carried',
    },
    {
        id: 'change-of-ground', who: 'Sudowoodo’s Wares: Change of Ground', where: 'Your camp, beside the west road',
        what: `Moves your base to another ground, ${commas(BALANCE.terrainRepickPrice)} Poké.`,
        pays: 'carried',
    },
    {
        id: 'friend-areas', who: 'Sudowoodo’s Wares: Friend Areas', where: 'Your camp, beside the west road',
        what: `Sells the Friend Areas your recruits live in, from ${commas(BALANCE.camps.price.meadow)} Poké each.`,
        pays: 'carried',
    },
    {
        id: 'move-tutor', who: 'Electivire, the move tutor', where: 'Guild Grounds',
        what: `Teaches a forgotten move back, ${commas(BALANCE.relearnCost)} Poké, or an egg move, ${commas(BALANCE.eggMoveCost)} Poké (${commas(BALANCE.eggMoveHatchedCost)} for a Pokémon you hatched from an Egg).${TM_TUTOR_WORDS}`,
        pays: 'carried',
    },
    {
        id: 'cafe-board', who: 'Spinda’s board', where: 'Spinda’s Café, Guild Grounds',
        what: `Sells café awnings, tablecloths and signs, ${span(cafeCosmeticPrices, 'Poké')}.`,
        pays: 'carried',
    },
    ...(BALANCE.worldCafe
        ? [{
            id: 'zosma-cafe', who: 'Zosma’s café', where: 'Zosma',
            what: `Serves a dish for ${commas(BALANCE.cafeMeal.price)} Poké.`,
            pays: 'carried' as const,
        }]
        : []),
    {
        id: 'dream-bar', who: 'Shuckle at the Dream Bar', where: 'The Stadium, Guild Grounds',
        what: `Sells Dream Juice, ${commas(CLUB_BAR.price)} Poké a bottle.`,
        pays: 'carried',
    },
    {
        id: 'colosseum', who: 'Marowak’s Colosseum', where: 'Guild Grounds',
        what: `Entry to a run is ${commas(BALANCE.colosseum.entryFee)} Poké. Inside a run, Kecleon’s stall sells kit pieces from the run’s own purse.`,
        pays: 'carried',
    },
    {
        id: 'floor-shop', who: 'Kecleon’s shop on a floor', where: 'Some dungeon floors',
        what: `Sells food, seeds, orbs and held items, dearer the deeper you go. Buys items at about ${percent(BALANCE.dungeonShopSellShare)} of a price.`,
        pays: 'carried',
    },
    {
        id: 'evolution-stall', who: 'Kecleon’s evolution stall', where: `Some floors of ${stallDungeons} dungeons`,
        what: 'Sells evolution items, dearer the deeper you go.',
        pays: 'carried',
    },
    {
        id: 'tm-stall', who: 'Kecleon’s TM stall', where: `Some dungeon floors, from dungeon level ${minDungeonLevel[1]}`,
        what: `On an expedition from dungeon level ${minDungeonLevel[1]}, some of Kecleon’s stalls sell TMs instead: ${span([stallStockSize.min, stallStockSize.max], 'discs')}, one of each. ${sentenceCase(TM_TIERS.map(tier => `tier ${tier} discs (${TM_TIER_WORDS[tier]}) from dungeon level ${minDungeonLevel[tier]}`).join(', '))}. Far cheaper than in town: ${span(TM_TIERS.map(tier => stallBasePrice[tier]), 'Poké')} a disc, dearer the deeper you go, where the town counter asks ${commas(TM_COUNTER_LOW)} Poké or more.`,
        pays: 'carried',
    },
    {
        id: 'secret-bazaar', who: 'The Secret Bazaar', where: 'Behind some hidden stairs',
        what: `${keeper('wares')} sells a few wares, each only once, and ${keeper('trade')} buys or swaps items. ${keeper('heal')} restores the team's HP and PP, ${keeper('belly')} fills your Belly and ${keeper('escape')} takes you out, each for a fee.`,
        pays: 'carried',
    },
    ...(BALANCE.pitRest.enabled
        ? [{
            id: 'pit-tutor', who: 'Electivire, on a rest floor',
            where: `The ${PIT_NAME}, every ${BALANCE.pitRest.minGapFloors} to ${BALANCE.pitRest.maxGapFloors} floors`,
            what: `Teaches a level-up move back for that run only, ${commas(BALANCE.pitRest.relearnCost)} Poké: a status move, or an attack of power ${BALANCE.pitRest.maxMovePower} or less with all its hits added up. Each player can buy ${countOf(BALANCE.pitRest.movesPerRun, 'move')} a run.`,
            pays: 'carried' as const,
        }]
        : []),
    {
        id: 'import-stall', who: 'Pelipper’s Import stall', where: 'The Pelipper Post Office, Guild Grounds',
        what: 'Sells Post goods into your Vault, a new stock each day. Buys Post goods back from your Vault. Signed in only.',
        pays: 'post',
    },
    {
        id: 'trade-post', who: 'Pelipper’s Trade Post', where: 'The Pelipper Post Office, Guild Grounds',
        what: `Buys and sells between players: other players’ listings, and the goods in your Vault you list, for a fee of ${percent(MARKET_CONFIG.listingFeeRate)} of the price. Signed in only.`,
        pays: 'post',
    },
    {
        id: 'yard-prizes', who: 'Munchlax’s prize wall', where: 'The Play Yard, Guild Grounds',
        what: `Trades tickets for ${kindsOf(yardPrizesOffered(), YARD_PRIZE_WORDS)}.`,
        pays: 'yard-tickets',
    },
    {
        id: 'pond-prizes', who: 'Rods & Prizes', where: 'Whiscash Pond, at the Landing',
        what: `Trades tickets for ${kindsOf(fishingPrizesOffered(), POND_PRIZE_WORDS)}.`,
        pays: 'pond-tickets',
    },
    {
        id: 'dojo-prizes', who: 'Marowak’s prize wall', where: 'The Marowak Dojo, Guild Grounds',
        what: `Trades tickets for ${kindsOf(DOJO_PRIZES, DOJO_PRIZE_WORDS)}.`,
        pays: 'dojo-tickets',
    },
];

export const SHOP_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Every place that sells or buys, and what pays',
    headings: ['Who', 'Where', 'What they sell or buy', 'What pays'],
    rows: SHOP_ROWS.map(row => [row.who, row.where, row.what, PURSE_NAMES[row.pays]]),
};

const FRIEND_AREAS_LINK: WikiLink = wikiSection(FRIEND_AREAS_SECTION_ID, 'Friend Areas: every area and what it costs');

export const SHOPS_SECTION: WikiSection = {
    id: SHOPS_SECTION_ID, title: 'Money & shops',
    summary: 'Every place that sells or buys, what each one takes, and which purse pays: the Poké you carry, the bank, the Post wallet or tickets.',
    inShort: [
        'Almost every shop takes the Poké you carry. Persian takes banked Poké, and the Post takes its own wallet.',
        'Carried Poké is lost if your team collapses on a solo run. Banked Poké is safe.',
    ],
    sources: [
        'src/app/core/services/save/save.service.ts',
        'src/app/shared/config/shops/shop.config.ts',
        'src/app/shared/config/shops/kecleon-shop.config.ts',
        'src/app/shared/config/shops/evolution-stall.config.ts',
        'src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts',
        'src/app/features/dungeon/lib/carried-money.ts',
        'src/app/features/dungeon/lib/progression/pit-tutor.ts',
        'src/app/features/home/services/home-deeds.service.ts',
        'src/app/features/town/services/market.service.ts',
    ],
    topics: [
        { title: 'Your money', paragraphs: [
            'Poké comes in three purses. The Poké you carry is what you hold: it shows in your menus, and almost every shop takes it. Banked Poké sits with Persian in Pokémon Square. The Post wallet is your Poké at Pelipper’s Post, and only the Post spends it.',
            'If your leader faints on a solo run, the team collapses and you lose all the Poké you carried. Banked Poké, and the Post wallet, are safe.',
        ], links: [wikiSection('exploring', 'Dungeons & town: what a collapse costs')] },
        { title: 'Where each purse fills', bullets: [
            'The Poké you carry fills from the Poké you find on floors, from jobs on the bulletin board, from selling to a shop, from café shifts, the Stadium and the Colosseum, and from what you take out of the bank.',
            'The bank fills only from what you deposit there, and from Poké you withdraw from the Post wallet, which can never go back.',
            'The Post wallet fills from what you sell at the Post and what the server pays you there. None of your own Poké can go into it.',
            'Tickets are earned and spent in one place each: Play Yard tickets at the Play Yard (and from your garden’s first blooms), pond tickets at Whiscash Pond. Dojo tickets come from the dojo’s bouts and pay for spars and prizes.',
        ], links: [
            wikiSection('trading-rescues', 'Trading & the Trade Post: the Post wallet and Persian’s bank'),
            wikiSection('items', 'Items & effects: storage limits'),
        ] },
        { title: 'Who sells what', paragraphs: [
            'Each place that sells or buys, and the purse it takes. A shop in a dungeon takes the Poké you found on that run first, then the Poké you brought.',
            'Each counter in the square keeps the last things you sold it that day on its Buy back tab, at twice what it paid. The green and purple counters can also roll a new stock for a fee.',
            'The casino’s tables, and a bet on a spar, stake the Poké you carry.',
        ], table: SHOP_TABLE, links: [
            FRIEND_AREAS_LINK,
            wikiSection(EVOLUTION_SECTION_ID, 'Evolution items: the dungeons with an evolution stall'),
            wikiSection('floors', 'Inside a floor: Kecleon shops and the Secret Bazaar'),
        ] },
        { title: 'Controls and settings', paragraphs: [
            'This wiki does not list controls: the game shows its own prompts for the keyboard, a controller and touch.',
            'The guide lists every control, made from the game’s own bindings, and the settings worth knowing.',
        ], links: [
            { label: 'How to play: Controls', href: GUIDE_CONTROLS_URL },
            { label: 'How to play: Settings worth knowing', href: GUIDE_SETTINGS_URL },
        ] },
    ],
};
