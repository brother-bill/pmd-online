/**
 * The personality quiz's data: the 64-question pool's points (Explorers of
 * Time/Darkness's pool and its 4/2 awards), and nature to starter: the two
 * Pokémon each nature suits, of which the player chooses one (`quiz-sitting.ts`).
 *
 * `modes` is the two lengths the player picks between before the first
 * question (owner 2026-12-02): `standard` asks the original ten, and `long`
 * draws more of the same pool. There is no points threshold or early finish
 * to scale with it: a sitting always asks its full count, and the highest
 * total wins. Which questions a sitting asks is a balanced draw, and a tie
 * goes to a leader at random (`quiz-sitting.ts`); `scoring` itself is never
 * edited for fairness.
 *
 * `nature_to_pokemon` is Explorers of Sky's table, male column first, row for
 * row (`quiz-sitting.spec.ts` pins it). Four rows differ from Time/Darkness's,
 * each where Sky brought in a new hero: Jolly, Hasty, Sassy and Relaxed.
 *
 * `nature_to_newcomer` is this game's own (owner 2026-12-22): one first
 * partner of generations 5 to 9 per nature, with its gender. It stays out of
 * the pairs so they remain Sky's.
 */
export const QUIZ_CONFIG = {
    modes: {
        standard: {
            questionCount: 10,
        },
        long: {
            questionCount: 25,
        },
    },
    scoring: {
        '0': {
            '0': { Hardy: 4, Brave: 2 },
            '1': { Quirky: 4 },
            '2': { Rash: 2, Bold: 4 },
        },
        '1': {
            '0': { Impish: 4, Sassy: 2 },
            '1': { Hardy: 4 },
            '2': { Quirky: 4 },
        },
        '2': {
            '0': { Hardy: 4 },
            '1': { Hasty: 2, Quirky: 4 },
            '2': { Quiet: 2 },
            '3': { Lonely: 4 },
        },
        '3': {
            '0': { Hardy: 4, Brave: 2 },
            '1': { Docile: 2 },
            '2': { Sassy: 2, Bold: 4 },
        },
        '4': {
            '0': { Docile: 4, Bold: 2 },
            '1': { Timid: 4, Lonely: 2 },
        },
        '5': {
            '0': { Docile: 4 },
            '1': { Naive: 4, Rash: 2 },
            '2': { Impish: 4 },
        },
        '6': {
            '0': { Docile: 4, Timid: 2 },
            '1': { Jolly: 4, Relaxed: 2, Bold: 2 },
        },
        '7': {
            '0': { Timid: 2, Bold: 4 },
            '1': { Docile: 4, Rash: 4 },
            '2': { Impish: 4 },
        },
        '8': {
            '0': { Brave: 4, Impish: 4 },
            '1': { Quiet: 2 },
            '2': { Docile: 2, Timid: 4 },
        },
        '9': {
            '0': { Brave: 4, Bold: 2 },
            '1': { Timid: 2, Lonely: 4 },
            '2': { Quirky: 2, Quiet: 2 },
        },
        '10': {
            '0': { Jolly: 4, Quiet: 2 },
            '1': { Naive: 2, Lonely: 4 },
            '2': { Brave: 4, Impish: 4, Bold: 2 },
            '3': { Timid: 2 },
        },
        '11': {
            '0': { Timid: 4 },
            '1': { Brave: 4, Sassy: 4 },
            '2': { Naive: 4, Bold: 2 },
        },
        '12': {
            '0': { Jolly: 4, Lonely: 2 },
            '1': { Quiet: 2 },
        },
        '13': {
            '0': { Calm: 2 },
            '1': { Jolly: 4, Naive: 4 },
            '2': { Sassy: 4, Lonely: 2 },
        },
        '14': {
            '0': { Jolly: 4, Naive: 4 },
            '1': { Docile: 2, Impish: 2 },
            '2': { Brave: 4 },
        },
        '15': {
            '0': { Jolly: 4, Bold: 4 },
            '1': { Docile: 2, Timid: 2 },
        },
        '16': {
            '0': { Impish: 4, Rash: 4 },
            '1': { Calm: 2 },
        },
        '17': {
            '0': { Hasty: 2, Sassy: 2 },
            '1': { Impish: 4 },
            '2': { Lonely: 4 },
        },
        '18': {
            '0': { Impish: 4, Naive: 2 },
            '1': { Timid: 2, Quirky: 4 },
        },
        '19': {
            '0': { Brave: 4, Impish: 4, Hasty: 4, Rash: 2 },
            '1': { Timid: 2 },
        },
        '20': {
            '0': { Brave: 4, Lonely: 2 },
            '1': { Impish: 4, Naive: 4, Rash: 2 },
        },
        '21': {
            '0': { Hasty: 4 },
            '1': { Lonely: 4 },
            '2': { Jolly: 4, Impish: 4, Naive: 4 },
        },
        '22': {
            '0': { Naive: 4 },
            '1': { Quiet: 2 },
        },
        '23': {
            '0': { Impish: 2, Naive: 4 },
            '1': { Calm: 4 },
        },
        '24': {
            '0': { Timid: 4 },
            '1': { Docile: 4 },
            '2': { Sassy: 4, Lonely: 4 },
            '3': { Relaxed: 4 },
        },
        '25': {
            '0': { Brave: 2, Quiet: 2 },
            '1': { Calm: 4, Lonely: 2 },
            '2': { Timid: 2, Rash: 2 },
        },
        '26': {
            '0': { Calm: 2 },
            '1': { Quirky: 2 },
            '2': { Timid: 4 },
        },
        '27': {
            '0': { Relaxed: 4 },
            '1': { Naive: 4, Bold: 2 },
            '2': { Timid: 4 },
        },
        '28': {
            '0': { Hasty: 4, Rash: 4 },
            '1': { Docile: 2, Quiet: 2 },
        },
        '29': {
            '0': { Hasty: 4 },
            '1': { Calm: 2 },
        },
        '30': {
            '0': { Hasty: 4 },
            '1': { Quiet: 2 },
            '2': { Bold: 4 },
        },
        '31': {
            '0': { Hasty: 4 },
            '1': { Hardy: 4 },
            '2': { Rash: 4 },
        },
        '32': {
            '0': { Sassy: 4 },
            '1': { Calm: 2 },
        },
        '33': {
            '0': { Sassy: 4, Lonely: 2 },
            '1': { Calm: 4, Quirky: 2 },
        },
        '34': {
            '0': { Jolly: 2, Naive: 2, Sassy: 4 },
            '1': { Hardy: 2 },
        },
        '35': {
            '0': { Brave: 4, Sassy: 4, Bold: 2 },
            '1': { Timid: 2 },
        },
        '36': {
            '0': { Sassy: 2, Lonely: 4 },
            '1': { Calm: 4 },
            '2': { Quirky: 4 },
        },
        '37': {
            '0': { Calm: 4 },
            '1': { Jolly: 4, Relaxed: 4 },
            '2': { Lonely: 4 },
        },
        '38': {
            '0': { Hardy: 4 },
            '1': { Docile: 4 },
            '2': { Calm: 4, Bold: 4 },
        },
        '39': {
            '0': { Relaxed: 2, Bold: 4 },
            '1': { Hasty: 2, Lonely: 4 },
        },
        '40': {
            '0': { Hasty: 4, Rash: 2 },
            '1': { Hardy: 2 },
            '2': { Jolly: 4, Relaxed: 2, Bold: 4 },
        },
        '41': {
            '0': { Hardy: 4 },
            '1': { Relaxed: 4 },
            '2': { Naive: 4 },
        },
        '42': {
            '0': { Docile: 4, Lonely: 4 },
            '1': { Jolly: 4, Relaxed: 4 },
            '2': { Bold: 4 },
        },
        '43': {
            '0': { Jolly: 2, Relaxed: 4 },
            '1': { Quiet: 2 },
        },
        '44': {
            '0': { Hasty: 4, Lonely: 4 },
            '1': { Quiet: 2 },
            '2': { Timid: 2 },
        },
        '45': {
            '0': { Naive: 4 },
            '1': { Lonely: 4 },
            '2': { Timid: 2 },
        },
        '46': {
            '0': { Sassy: 4, Lonely: 4 },
            '1': { Relaxed: 2 },
        },
        '47': {
            '0': { Docile: 4 },
            '1': { Naive: 4 },
            '2': { Rash: 4 },
            '3': { Lonely: 4 },
        },
        '48': {
            '0': { Hasty: 2, Quirky: 4, Rash: 2 },
            '1': { Quiet: 2 },
        },
        '49': {
            '0': { Hardy: 4 },
            '1': { Hasty: 2, Quirky: 4 },
        },
        '50': {
            '0': { Quirky: 4, Rash: 4 },
            '1': { Calm: 2 },
        },
        '51': {
            '0': { Hardy: 4 },
            '1': { Quirky: 4, Rash: 2 },
            '2': { Relaxed: 4 },
        },
        '52': {
            '0': { Quiet: 4, Bold: 4 },
            '1': { Brave: 4 },
            '2': { Docile: 4 },
        },
        '53': {
            '0': { Jolly: 2, Naive: 4 },
            '1': { Timid: 2 },
            '2': { Quiet: 4 },
        },
        '54': {
            '0': { Sassy: 4, Quiet: 4 },
            '1': { Brave: 4 },
        },
        '55': {
            '0': { Hasty: 4 },
            '1': { Quiet: 4 },
            '2': { Timid: 2 },
        },
        '56': {
            '0': { Docile: 4 },
            '1': { Rash: 4 },
            '2': { Jolly: 4 },
        },
        '57': {
            '0': { Timid: 2 },
            '1': { Naive: 4, Sassy: 2 },
            '2': { Rash: 4 },
        },
        '58': {
            '0': { Rash: 4, Bold: 2 },
            '1': { Quiet: 2 },
        },
        '59': {
            '0': { Lonely: 4, Rash: 4 },
            '1': { Hardy: 2 },
        },
        '60': {
            '0': { Brave: 4, Bold: 4 },
            '1': { Hasty: 2 },
            '2': { Timid: 2 },
        },
        '61': {
            '0': { Bold: 4 },
            '1': { Jolly: 4 },
            '2': { Quirky: 4 },
        },
        '62': {
            '0': { Brave: 4, Relaxed: 2 },
            '1': { Timid: 2 },
            '2': { Bold: 4 },
        },
        '63': {
            '0': { Impish: 4, Naive: 4 },
            '1': { Hardy: 2 },
            '2': { Bold: 4 },
        },
    },

    nature_to_pokemon: {
        // Two per nature, both offered: the player picks which one they are.
        Hardy: ['Torchic', 'Treecko'],
        Docile: ['Charmander', 'Bulbasaur'],
        Brave: ['Pikachu', 'Charmander'],
        Jolly: ['Totodile', 'Eevee'],
        Impish: ['Piplup', 'Chimchar'],
        Naive: ['Chimchar', 'Skitty'],
        Timid: ['Cyndaquil', 'Turtwig'],
        Hasty: ['Shinx', 'Pikachu'],
        Sassy: ['Riolu', 'Totodile'],
        Calm: ['Chikorita', 'Cyndaquil'],
        Relaxed: ['Phanpy', 'Vulpix'],
        Lonely: ['Bulbasaur', 'Mudkip'],
        Quirky: ['Squirtle', 'Piplup'],
        Quiet: ['Treecko', 'Chikorita'],
        Rash: ['Mudkip', 'Torchic'],
        Bold: ['Turtwig', 'Squirtle'],
    } satisfies Record<string, readonly [string, string]>,

    nature_to_newcomer: {
        // Fifteen species over sixteen natures: Grookey has two rows, one of each gender.
        Hardy: { species: 'Popplio', gender: 'M' },
        Docile: { species: 'Quaxly', gender: 'F' },
        Brave: { species: 'Oshawott', gender: 'M' },
        Jolly: { species: 'Grookey', gender: 'M' },
        Impish: { species: 'Tepig', gender: 'M' },
        Naive: { species: 'Grookey', gender: 'F' },
        Timid: { species: 'Sobble', gender: 'M' },
        Hasty: { species: 'Scorbunny', gender: 'F' },
        Sassy: { species: 'Snivy', gender: 'F' },
        Calm: { species: 'Rowlet', gender: 'M' },
        Relaxed: { species: 'Fuecoco', gender: 'F' },
        Lonely: { species: 'Litten', gender: 'F' },
        Quirky: { species: 'Sprigatito', gender: 'M' },
        Quiet: { species: 'Froakie', gender: 'F' },
        Rash: { species: 'Fennekin', gender: 'F' },
        Bold: { species: 'Chespin', gender: 'M' },
    } satisfies Record<string, { readonly species: string; readonly gender: 'M' | 'F' }>,
};
