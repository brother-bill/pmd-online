/** Who goes down the Pit in its sims, and with what. */
import { PARTNER_CANDIDATES } from '../../app/features/story/config/partner-registry';
import { QUIZ_CONFIG } from '../../app/features/story/scenes/personality-quiz/game-config';

export type Bag = Readonly<Record<string, number>>;
export type Team = readonly [leader: string, partner: string];

const STARTERS = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat())].sort();
/** A new save's team: each quiz starter with a partner. */
export const STARTER_TEAMS: readonly Team[] = STARTERS.map((starter, i) => {
    const partners = PARTNER_CANDIDATES.filter(p => p !== starter);
    return [starter, partners[(i * 7) % partners.length]!] as const;
});
/**
 * A new save's team seldom sees floor 20, so the teams that say something about
 * a deeper floor are the strong ones, at a packed bag and at a hoarder's.
 */
export const STRONG: readonly Team[] = [
    ['Groudon', 'Metagross'], ['Garchomp', 'Tyranitar'], ['Mewtwo', 'Rayquaza'], ['Salamence', 'Gyarados'],
    ['Dragonite', 'Snorlax'], ['Lucario', 'Togekiss'], ['Kyogre', 'Swampert'], ['Charizard', 'Blastoise'],
    ['Lugia', 'Blaziken'], ['Aggron', 'Gardevoir'], ['Arceus', 'Slaking'], ['Excadrill', 'Volcarona'],
];
export const PACKED: Bag = { oran_berry: 10, sitrus_berry: 5, reviver_seed: 5, max_elixir: 4 };
export const HOARD: Bag = { oran_berry: 10, sitrus_berry: 20, reviver_seed: 15, max_elixir: 12 };
