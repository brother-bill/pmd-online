/**
 * The wiki's Friend Areas page (player report 2026-12-08: "some things are
 * vague, e.g. how to buy friend areas").
 *
 * Every number and every list here is read from the code the game runs:
 * what each area costs (`friendAreaPrice` over `FRIEND_AREA_PRICE_TIER`,
 * `shared/lib/camp-housing/camps.config.ts`), its name and group (the zone
 * registry), who lives there (`RT_FRIEND_AREA_BY_SPECIES` and
 * `TYPE_FALLBACK_ZONE`, through `friendAreaFor`), the joining gate
 * (`shared/lib/camp-housing/camp-housing.ts`), the number of base camps
 * (`CAMPS`) and how many residents a visit draws (`BALANCE.camps`).
 * `wiki-friend-areas.content.spec.ts` holds the claims a table cannot carry
 * to their sources: the joining gate, the free starter areas, the Wares row.
 */
import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../shared/config/balance.config';
import { CAMPS } from '../../shared/config/terrain-registry';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../../shared/config/zones/friend-areas.config';
import { ZONE_REGISTRY } from '../../shared/config/zones/zone-registry';
import {
    FRIEND_AREA_PRICE_TIER, FRIEND_AREA_SLUGS, friendAreaPrice, type FriendAreaPriceTier, type FriendAreaSlug,
} from '../../shared/lib/camp-housing/camps.config';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { commas, sentenceCase, wikiSection } from './lib/wiki-words';
import type { WikiSection, WikiTable } from './wiki.models';

export const FRIEND_AREAS_SECTION_ID = 'friend-areas';

/** The original Pokémon the Rescue Team table places by hand. */
export const ORIGINAL_SPECIES = 386;

const dex = () => pmdGenerations.get(9).species;

/** The area's name as the zone registry has it: `Mt. Deepgreen`. */
export function friendAreaName(slug: FriendAreaSlug): string {
    return ZONE_REGISTRY.find(zone => zone.slug === slug)?.name ?? slug;
}

/** The registry's group for the area: `Mountain Range`. */
export function friendAreaGroup(slug: FriendAreaSlug): string {
    return ZONE_REGISTRY.find(zone => zone.slug === slug)?.group ?? '';
}

/**
 * How many of the original 386 live in each area: one per Pokémon (by dex
 * number) with a Rescue Team row there. Unown's letters are split between
 * the two Aged Chambers, so Unown counts once in each.
 */
export const ORIGINAL_RESIDENTS: ReadonlyMap<FriendAreaSlug, number> = (() => {
    const byArea = new Map<string, Set<number>>();
    for (const [species, area] of Object.entries(RT_FRIEND_AREA_BY_SPECIES)) {
        const num = dex().get(species)?.num ?? 0;
        if (!area || num < 1 || num > ORIGINAL_SPECIES) continue;
        byArea.set(area, (byArea.get(area) ?? new Set()).add(num));
    }
    return new Map(FRIEND_AREA_SLUGS.map(slug => [slug, byArea.get(slug)?.size ?? 0]));
})();

/** The price tiers, cheapest first, as `BALANCE.camps.price` sets them. */
export const PRICE_TIERS: readonly FriendAreaPriceTier[] = (Object.keys(BALANCE.camps.price) as FriendAreaPriceTier[])
    .sort((a, b) => BALANCE.camps.price[a] - BALANCE.camps.price[b]);

const tierName = (tier: FriendAreaPriceTier): string => sentenceCase(tier);

/** What each tier holds, in the words of `camps.config.ts`'s header. */
const TIER_WORDS: Readonly<Record<FriendAreaPriceTier, string>> = {
    meadow: 'Plains, ponds and woods, where most early recruits come from',
    wild: 'Mountains, caves, beaches, the volcanoes and the open sea',
    remote: 'The few areas whose Pokémon are rare',
    legendary: 'Homes for one to three legendary Pokémon',
};

const areasInTier = (tier: FriendAreaPriceTier): FriendAreaSlug[] =>
    FRIEND_AREA_SLUGS.filter(slug => FRIEND_AREA_PRICE_TIER[slug] === tier);

/** Each price tier: its price, how many areas are in it, and what lives there. */
export const FRIEND_AREA_TIER_TABLE: WikiTable = {
    caption: 'Friend Area prices by tier',
    headings: ['Price tier', 'Price', 'Areas', 'What lives there'],
    rows: PRICE_TIERS.map(tier => [
        tierName(tier),
        `${commas(BALANCE.camps.price[tier])} Poké`,
        String(areasInTier(tier).length),
        TIER_WORDS[tier],
    ]),
};

/** Every Friend Area, in the zone registry's (Rescue Team's) order. */
export const FRIEND_AREA_TABLE: WikiTable = {
    caption: `Every Friend Area, with how many of the original ${ORIGINAL_SPECIES} Pokémon live there`,
    headings: ['Friend Area', 'Group', 'Price tier', 'Price', `Of the first ${ORIGINAL_SPECIES}`],
    rows: FRIEND_AREA_SLUGS.map(slug => [
        friendAreaName(slug),
        friendAreaGroup(slug),
        tierName(FRIEND_AREA_PRICE_TIER[slug]),
        `${commas(friendAreaPrice(slug))} Poké`,
        String(ORIGINAL_RESIDENTS.get(slug) ?? 0),
    ]),
};

/**
 * The primary types some Pokémon in the dex really has, in the type
 * table's order (the dex's `???` and `Stellar` placeholders drop out).
 */
const PRIMARY_TYPES: readonly TypeName[] = (() => {
    const seen = new Set<string>();
    for (const species of dex()) if (species.num > 0) seen.add(species.types[0]);
    return (Object.keys(TYPE_FALLBACK_ZONE) as TypeName[]).filter(type => seen.has(type));
})();

/** Where a later family with no Rescue Team member lives, by its first stage's primary type. */
export const TYPE_HOME_TABLE: WikiTable = {
    caption: 'Where a later Pokémon lives when its family has no Rescue Team member',
    headings: ['Primary type', 'Friend Area'],
    rows: PRIMARY_TYPES.map(type => [type, friendAreaName(TYPE_FALLBACK_ZONE[type] as FriendAreaSlug)]),
};

/**
 * The examples in "Which area a Pokémon needs", named here because a table
 * cannot pick a good one. `wiki-friend-areas.content.spec.ts` holds each to
 * `friendAreaFor`.
 */
export const HOME_EXAMPLES = {
    /** A Mega lives with its base form: the dex's name, the name a player says, the base form. */
    form: ['Venusaur-Mega', 'Mega Venusaur', 'Venusaur'],
    /** A later evolution of an original lives with its family. */
    family: ['Magmortar', 'Magmar'],
    /** A later family with no original member: its first stage's type. */
    type: 'Turtwig',
    /** A later baby: by its own type, not its evolution's area. */
    baby: ['Bonsly', 'Sudowoodo'],
} as const;

const homeOf = (species: string): string => {
    const area = RT_FRIEND_AREA_BY_SPECIES[species];
    return area ? friendAreaName(area as FriendAreaSlug) : '';
};
const typeHomeOf = (species: string): string => {
    const type = dex().get(species)?.types[0];
    return type ? friendAreaName(TYPE_FALLBACK_ZONE[type] as FriendAreaSlug) : '';
};

const cheapest = BALANCE.camps.price[PRICE_TIERS[0]];
const dearest = BALANCE.camps.price[PRICE_TIERS[PRICE_TIERS.length - 1]];

export const FRIEND_AREAS_SECTION: WikiSection = {
    id: FRIEND_AREAS_SECTION_ID, title: 'Friend Areas',
    summary: 'Friend Areas are homes for your recruits: why a Pokémon needs one to join the party, where to buy each one and what it costs.',
    inShort: [
        'A recruit can join your party only once you own its Friend Area. Your hero and your Partner always have a home.',
        `Sudowoodo’s Wares sells every Friend Area, from ${commas(cheapest)} to ${commas(dearest)} Poké. A Friend Area is not your base camp.`,
    ],
    sources: [
        'src/app/shared/lib/camp-housing/camps.config.ts',
        'src/app/shared/lib/camp-housing/camp-housing.ts',
        'src/app/shared/config/zones/friend-area.ts',
        'src/app/shared/config/zones/friend-areas.config.ts',
        'src/app/features/home/services/camps.service.ts',
        'src/app/features/town/ui/dialog/friend-areas-dialog/friend-areas-dialog.component.ts',
        'src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts',
    ],
    topics: [
        { title: 'What a Friend Area is', paragraphs: [
            `A Friend Area is a home for the Pokémon you recruit. There are ${FRIEND_AREA_SLUGS.length} of them, the habitats of Pokémon Mystery Dungeon: Red and Blue Rescue Team. Every Pokémon belongs to one.`,
            `A Friend Area is not your base camp. Your base camp is the ground your own base stands on, one of ${CAMPS.length}, on your plot beside the west road. Friend Areas are separate places, and you buy them for your recruits.`,
        ], links: [wikiSection('home', 'Home & decorating: your base and the ground it stands on')] },
        { title: 'Why a recruit needs one', paragraphs: [
            'You can recruit a Pokémon whose Friend Area you do not own. It goes to storage, and it cannot join your party until you buy its area.',
            'Only joining needs a home. A Pokémon already in your party stays there, so an evolution that moves it to another area never benches it.',
            'Your hero and your Partner always have a home, and their own Friend Areas are yours for free.',
        ] },
        { title: 'How you find out', paragraphs: [
            'A recruit with no home asks you for one, once. It speaks up when you walk into Pokémon Square with nothing else going on, at most once a play session, and the newest recruit asks first. One plea speaks for every recruit waiting for the same area.',
            'At Chansey’s desk, the Team & Guild Register marks each Pokémon in storage that has no home. Its details say Needs a home, with its Friend Area and the price.',
        ] },
        { title: 'Where to buy one', paragraphs: [
            'Sudowoodo’s Wares, his stall on your base camp beside the west road, sells Friend Areas. The Friend Areas row opens a list of every area with its price, the ones somebody is waiting for first.',
            'You pay from the Poké you carry, not from the bank.',
            `Prices come in ${PRICE_TIERS.length} tiers, from ${commas(cheapest)} to ${commas(dearest)} Poké. Owning more never makes the next one cheaper: each area has one price.`,
        ], table: FRIEND_AREA_TIER_TABLE, extraTable: FRIEND_AREA_TABLE },
        { title: 'Which area a Pokémon needs', paragraphs: [
            `The first ${ORIGINAL_SPECIES} Pokémon live where they lived in Rescue Team. A form, such as a Mega or a regional form, lives with its base form: ${HOME_EXAMPLES.form[1]} lives in ${homeOf(HOME_EXAMPLES.form[2])}, with ${HOME_EXAMPLES.form[2]}.`,
            `A later Pokémon lives with its evolution family: ${HOME_EXAMPLES.family[0]} lives in ${homeOf(HOME_EXAMPLES.family[1])}, with ${HOME_EXAMPLES.family[1]}.`,
            `A family with no Rescue Team member lives by its first stage’s primary type: ${HOME_EXAMPLES.type} lives in ${typeHomeOf(HOME_EXAMPLES.type)}. A later baby goes by its own type too: ${HOME_EXAMPLES.baby[0]} lives in ${typeHomeOf(HOME_EXAMPLES.baby[0])}, though ${HOME_EXAMPLES.baby[1]} lives in ${homeOf(HOME_EXAMPLES.baby[1])}.`,
            `Unown is counted in both Aged Chambers: its letters A to N live in ${friendAreaName('aged-chamber-an')}, and O to Z, ! and ? in ${friendAreaName('aged-chamber-o')}.`,
        ], table: TYPE_HOME_TABLE },
        { title: 'Visiting', paragraphs: [
            'The signpost on your plot opens a list of the Friend Areas you own. Pick one to walk there. The list says how many Pokémon live in each, and who is still waiting for a home.',
            `The Pokémon that live in an area are the ones resting in storage, not in your party or your house. The ${BALANCE.camps.residentsShown} newest are drawn on its map. Talk to one and it can join your team.`,
        ] },
    ],
};

