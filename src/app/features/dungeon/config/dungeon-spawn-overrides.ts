/**
 * The hand edits to the dungeon spawn tables (doc 02 §5.1), one row per change.
 *
 * `scripts/generate-spawn-tables.ts` writes `dungeon-spawn-tables.base.generated.ts`,
 * and `pnpm run apply:spawn-overrides` lays these rows on it, in order, and
 * writes `dungeon-spawn-tables.generated.ts`, the file the game reads. So an
 * edit here is kept when the generator runs again. The `--check` in
 * `validate:content` fails when the written file is out of date, or when a row
 * names a species its dungeon no longer has: fix or delete that row.
 *
 * Nothing in the app imports this file.
 */

interface SpawnOverrideBase {
    /** `DungeonDef.id`. */
    readonly dungeon: string;
    readonly reason: string;
}

export type SpawnOverride = SpawnOverrideBase & (
    /** `in` takes over `out`'s rows: same weights, floors and levels. */
    | { readonly kind: 'swap'; readonly out: string; readonly in: string }
    /** A species with one row here changes weight. `from` is the generator's, so a changed table is noticed. */
    | { readonly kind: 'weight'; readonly species: string; readonly from: number; readonly to: number }
    /** A new species. No `floors` means every floor. */
    | { readonly kind: 'add'; readonly species: string; readonly weight: number; readonly floors?: readonly [number, number] }
    /** Every row of the species goes. */
    | { readonly kind: 'remove'; readonly species: string }
);

const ALOLAN = 'Wave 1 of the regional forms in the wild (#6340, owner 2026-12-10)';
const WAVE_2 = 'Wave 2 of the regional forms in the wild: Galar, Hisui, Paldea (doc 109 §2, owner 2026-12-29)';
const PARADOX = 'The Paradox Pokémon in the wild, one in each late dungeon (doc 115 §3, owner 2027-01-01)';
const REPEATS_MID = 'Repeats in the mid-game dungeons (docs/audit/spawn-variety.md §2.1, #7679)';
const REPEATS_LATE = 'Repeats in the late dungeons (docs/audit/spawn-variety.md §2.2, #7679)';
const THIN = 'Thin Explorers of Sky table: raise our own species (docs/audit/spawn-variety.md §2.4, #7679)';
const HOMELESS = 'Has art but no dungeon (docs/audit/spawn-variety.md §2.5, #7679)';
const LEGENDARY = 'Our own row for a legendary Pokémon, which no wild table should hold (owner 2026-12-23, #7679)';

export const SPAWN_OVERRIDES: readonly SpawnOverride[] = [
    // The 18 Alolan forms.
    { kind: 'add', dungeon: 'mt-faraway', species: 'Vulpix-Alola', weight: 6, floors: [6, 11], reason: ALOLAN },
    { kind: 'add', dungeon: 'aegis-cave-ice', species: 'Sandshrew-Alola', weight: 3, reason: ALOLAN },
    { kind: 'add', dungeon: 'aegis-cave-steel', species: 'Diglett-Alola', weight: 3, reason: ALOLAN },
    { kind: 'add', dungeon: 'foggy-forest', species: 'Rattata-Alola', weight: 7, reason: ALOLAN },
    { kind: 'add', dungeon: 'foggy-forest', species: 'Raticate-Alola', weight: 5, floors: [7, 13], reason: ALOLAN },
    { kind: 'add', dungeon: 'the-nightmare', species: 'Meowth-Alola', weight: 3, reason: ALOLAN },
    { kind: 'add', dungeon: 'the-nightmare', species: 'Persian-Alola', weight: 2, floors: [9, 17], reason: ALOLAN },
    { kind: 'add', dungeon: 'dark-crater', species: 'Marowak-Alola', weight: 7, floors: [14, 26], reason: ALOLAN },
    { kind: 'add', dungeon: 'mt-steel-depths', species: 'Dugtrio-Alola', weight: 3, floors: [10, 18], reason: ALOLAN },
    { kind: 'add', dungeon: 'amp-plains', species: 'Geodude-Alola', weight: 7, reason: ALOLAN },
    { kind: 'add', dungeon: 'amp-plains', species: 'Graveler-Alola', weight: 7, floors: [12, 22], reason: ALOLAN },
    { kind: 'add', dungeon: 'far-amp-plains', species: 'Golem-Alola', weight: 3, floors: [13, 24], reason: ALOLAN },
    { kind: 'add', dungeon: 'vast-ice-mountain', species: 'Sandslash-Alola', weight: 4, reason: ALOLAN },
    { kind: 'add', dungeon: 'vast-ice-mountain', species: 'Ninetales-Alola', weight: 5, floors: [18, 26], reason: ALOLAN },
    { kind: 'add', dungeon: 'electric-maze', species: 'Raichu-Alola', weight: 3, floors: [16, 30], reason: ALOLAN },
    { kind: 'add', dungeon: 'joyous-tower', species: 'Exeggutor-Alola', weight: 3, floors: [18, 34], reason: ALOLAN },
    { kind: 'add', dungeon: 'poison-maze', species: 'Grimer-Alola', weight: 3, reason: ALOLAN },
    { kind: 'add', dungeon: 'murky-cave', species: 'Muk-Alola', weight: 3, floors: [21, 40], reason: ALOLAN },

    // The 26 Galarian, Hisuian and Paldean forms, in dungeon order. First
    // stages are on every floor; evolved forms, the three Tauros and Galarian
    // Stunfisk are on the back half.
    { kind: 'add', dungeon: 'mt-faraway', species: 'Darumaka-Galar', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'purity-forest', species: 'Zigzagoon-Galar', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'aegis-cave-rock', species: 'Wooper-Paldea', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'aegis-cave-steel', species: 'Meowth-Galar', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'northern-range', species: 'Farfetch’d-Galar', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'stormy-sea', species: 'Slowpoke-Galar', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'magma-cavern', species: 'Growlithe-Hisui', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'quicksand-cave', species: 'Yamask-Galar', weight: 9, reason: WAVE_2 },
    { kind: 'add', dungeon: 'crystal-crossing', species: 'Ponyta-Galar', weight: 5, reason: WAVE_2 },
    { kind: 'add', dungeon: 'concealed-ruins', species: 'Zorua-Hisui', weight: 5, reason: WAVE_2 },
    { kind: 'add', dungeon: 'sky-peak-summit', species: 'Sneasel-Hisui', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'final-maze', species: 'Linoone-Galar', weight: 4, floors: [13, 24], reason: WAVE_2 },
    { kind: 'add', dungeon: 'lush-prairie', species: 'Voltorb-Hisui', weight: 4, reason: WAVE_2 },
    { kind: 'add', dungeon: 'craggy-coast', species: 'Qwilfish-Hisui', weight: 6, reason: WAVE_2 },
    { kind: 'add', dungeon: 'dark-wasteland', species: 'Corsola-Galar', weight: 5, reason: WAVE_2 },
    { kind: 'add', dungeon: 'deep-sealed-ruin', species: 'Zoroark-Hisui', weight: 3, floors: [14, 27], reason: WAVE_2 },
    { kind: 'add', dungeon: 'steam-cave', species: 'Tauros-Paldea-Blaze', weight: 12, floors: [15, 28], reason: WAVE_2 },
    { kind: 'add', dungeon: 'grass-maze', species: 'Electrode-Hisui', weight: 4, floors: [16, 30], reason: WAVE_2 },
    { kind: 'add', dungeon: 'water-maze', species: 'Tauros-Paldea-Aqua', weight: 4, floors: [16, 30], reason: WAVE_2 },
    { kind: 'add', dungeon: 'sky-peak-7th-pass', species: 'Tauros-Paldea-Combat', weight: 4, floors: [18, 34], reason: WAVE_2 },
    { kind: 'add', dungeon: 'moonlit-courtyard', species: 'Slowking-Galar', weight: 3, floors: [18, 35], reason: WAVE_2 },
    { kind: 'add', dungeon: 'hidden-highland', species: 'Rapidash-Galar', weight: 4, floors: [20, 38], reason: WAVE_2 },
    { kind: 'add', dungeon: 'chasm-cave', species: 'Slowbro-Galar', weight: 5, floors: [22, 43], reason: WAVE_2 },
    { kind: 'add', dungeon: 'deep-boulder-quarry', species: 'Stunfisk-Galar', weight: 4, floors: [25, 48], reason: WAVE_2 },
    { kind: 'add', dungeon: 'snow-path', species: 'Darmanitan-Galar', weight: 4, floors: [28, 54], reason: WAVE_2 },
    { kind: 'add', dungeon: 'golden-chamber', species: 'Arcanine-Hisui', weight: 4, floors: [33, 64], reason: WAVE_2 },

    // Mid-game, #15 to #44: 36 swaps.
    { kind: 'swap', dungeon: 'aegis-cave-steel', out: 'Vibrava', in: 'Tinkatuff', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'pitfall-valley', out: 'Vibrava', in: 'Corvisquire', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern', out: 'Qwilfish', in: 'Quilava', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern', out: 'Rhydon', in: 'Magmar', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern', out: 'Vibrava', in: 'Krokorok', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-tower', out: 'Vibrava', in: 'Togetic', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-tower', out: 'Zweilous', in: 'Drakloak', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'wish-cave', out: 'Haunter', in: 'Whirlipede', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'wish-cave', out: 'Zweilous', in: 'Morgrem', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'wish-cave', out: 'Roselia', in: 'Nidorino', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'wish-cave', out: 'Vibrava', in: 'Nidorina', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'meteor-cave', out: 'Rhydon', in: 'Arctibax', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'meteor-cave', out: 'Sableye', in: 'Tinkatuff', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'meteor-cave', out: 'Pupitar', in: 'Gothorita', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'meteor-cave', out: 'Naclstack', in: 'Dottler', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern-pit', out: 'Zweilous', in: 'Raboot', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern-pit', out: 'Roselia', in: 'Pignite', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'magma-cavern-pit', out: 'Qwilfish', in: 'Morpeko', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'waterfall-pond', out: 'Qwilfish', in: 'Brionne', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-peak-summit', out: 'Fletchinder', in: 'Drakloak', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-peak-summit', out: 'Golbat', in: 'Arctibax', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-peak-summit', out: 'Gurdurr', in: 'Pawmo', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-peak-summit', out: 'Vibrava', in: 'Krokorok', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'final-maze', out: 'Rhydon', in: 'Doublade', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'final-maze', out: 'Zweilous', in: 'Gothorita', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'final-maze', out: 'Roselia', in: 'Duosion', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'final-maze', out: 'Haunter', in: 'Hattrem', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'final-maze', out: 'Marshtomp', in: 'Lampent', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'mt-steel-depths', out: 'Lairon', in: 'Tinkatuff', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'mt-steel-depths', out: 'Magneton', in: 'Togedemaru', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'great-canyon', out: 'Combusken', in: 'Krokorok', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'great-canyon', out: 'Skiploom', in: 'Morgrem', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'sky-peak-pass', out: 'Gabite', in: 'Arctibax', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'wyvern-hill', out: 'Pidgeotto', in: 'Corvisquire', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'far-amp-plains', out: 'Fletchinder', in: 'Luxio', reason: REPEATS_MID },
    { kind: 'swap', dungeon: 'far-amp-plains', out: 'Magneton', in: 'Electabuzz', reason: REPEATS_MID },

    // Late game, #54 to #104: 40 swaps.
    { kind: 'swap', dungeon: 'deep-sealed-ruin', out: 'Honchkrow', in: 'Chandelure', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'solar-cave', out: 'Honchkrow', in: 'Lucario', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'moonlit-courtyard', out: 'Aerodactyl', in: 'Hatterene', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'poison-maze', out: 'Shuckle', in: 'Accelgor', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'poison-maze', out: 'Drapion', in: 'Grafaiai', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'thunderwave-cave', out: 'Drapion', in: 'Raichu', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'thunderwave-cave', out: 'Absol', in: 'Bellibolt', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'thunderwave-cave', out: 'Gliscor', in: 'Incineroar', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'treeshroud-thicket', out: 'Aerodactyl', in: 'Snorlax', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'treeshroud-thicket', out: 'Scolipede', in: 'Leavanny', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'buried-relic-vault', out: 'Aggron', in: 'Aegislash', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'chasm-cave-depths', out: 'Shuckle', in: 'Golisopod', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'chasm-cave-depths', out: 'Scolipede', in: 'Garbodor', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'rock-maze', out: 'Aerodactyl', in: 'Carbink', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'rock-maze', out: 'Solrock', in: 'Whiscash', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'dark-hill-summit', out: 'Absol', in: 'Mimikyu', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'northern-range-peak', out: 'Honchkrow', in: 'Braviary', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-boulder-quarry', out: 'Solrock', in: 'Klefki', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-boulder-quarry', out: 'Aurorus', in: 'Lucario', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-boulder-quarry', out: 'Flygon', in: 'Mudsdale', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'howling-forest', out: 'Exeggutor', in: 'Serperior', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'howling-forest', out: 'Forretress', in: 'Lilligant', reason: REPEATS_LATE },
    // Crawdaunt was here at weight 1; it takes Corsola's row instead.
    { kind: 'remove', dungeon: 'southern-cavern-pit', species: 'Crawdaunt', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'southern-cavern-pit', out: 'Corsola', in: 'Crawdaunt', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'ice-maze', out: 'Mamoswine', in: 'Walrein', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'ice-maze', out: 'Abomasnow', in: 'Dewgong', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'ice-maze', out: 'Vanilluxe', in: 'Cryogonal', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'desert-region', out: 'Drapion', in: 'Mudsdale', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'desert-region', out: 'Shuckle', in: 'Scrafty', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'golden-chamber', out: 'Aerodactyl', in: 'Typhlosion', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'golden-chamber', out: 'Aggron', in: 'Armarouge', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'golden-chamber', out: 'Gallade', in: 'Skeledirge', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-limestone-cavern', out: 'Solrock', in: 'Musharna', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-limestone-cavern', out: 'Aurorus', in: 'Florges', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'deep-limestone-cavern', out: 'Exeggutor', in: 'Hatterene', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'future-temporal-tower', out: 'Aerodactyl', in: 'Haxorus', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'future-temporal-tower', out: 'Corsola', in: 'Beheeyem', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'future-temporal-tower', out: 'Gallade', in: 'Gholdengo', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'crystal-cave-depths', out: 'Cacturne', in: 'Alcremie', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'silent-chasm', out: 'Drapion', in: 'Aegislash', reason: REPEATS_LATE },
    { kind: 'swap', dungeon: 'silent-chasm', out: 'Shuckle', in: 'Dusknoir', reason: REPEATS_LATE },

    // Five thin dungeons. Every Explorers of Sky row stays as it is.
    { kind: 'weight', dungeon: 'craggy-coast', species: 'Feraligatr', from: 1, to: 10, reason: THIN },
    { kind: 'weight', dungeon: 'craggy-coast', species: 'Milotic', from: 1, to: 10, reason: THIN },
    { kind: 'weight', dungeon: 'craggy-coast', species: 'Basculin', from: 1, to: 10, reason: THIN },
    { kind: 'weight', dungeon: 'craggy-coast', species: 'Clawitzer', from: 1, to: 10, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Serperior', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Ambipom', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Pelipper', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Dachsbun', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Mimikyu', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'tiny-meadow', species: 'Florges', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'deep-dusk-forest', species: 'Toucannon', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'deep-dusk-forest', species: 'Mantine', from: 1, to: 12, reason: THIN },
    { kind: 'weight', dungeon: 'deep-dusk-forest', species: 'Beedrill', from: 1, to: 12, reason: THIN },
    { kind: 'add', dungeon: 'deep-dusk-forest', species: 'Dusknoir', weight: 12, reason: THIN },
    { kind: 'add', dungeon: 'deep-dusk-forest', species: 'Noivern', weight: 12, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Lycanroc', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Swampert', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Volcarona', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Vikavolt', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Garbodor', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'rock-path', species: 'Accelgor', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Togekiss', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Sylveon', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Primarina', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Tauros', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Swanna', from: 1, to: 15, reason: THIN },
    { kind: 'weight', dungeon: 'side-path', species: 'Kecleon', from: 1, to: 15, reason: THIN },

    // Pokémon with no dungeon. Yungoos (Tiny Woods), Rolycoly (Mt. Blaze) and
    // Bramblin (Frosty Forest) wait until their evolutions have art.
    { kind: 'add', dungeon: 'aegis-cave-steel', species: 'Cufant', weight: 1, reason: HOMELESS },
    { kind: 'add', dungeon: 'water-maze', species: 'Barraskewda', weight: 1, reason: HOMELESS },
    { kind: 'add', dungeon: 'chasm-cave', species: 'Bombirdier', weight: 1, reason: HOMELESS },

    // The Paradox Pokémon. The generator leaves them all out (`isNeverWild`),
    // so each place is a row here. Gouging Fire, Raging Bolt, Iron Boulder and
    // Iron Crown have none (the owner's call, doc 115 §8).
    { kind: 'add', dungeon: 'howling-forest-depths', species: 'Brute Bonnet', weight: 4, floors: [26, 50], reason: PARADOX },
    { kind: 'add', dungeon: 'barren-valley', species: 'Sandy Shocks', weight: 13, floors: [27, 52], reason: PARADOX },
    { kind: 'add', dungeon: 'mt-travail', species: 'Great Tusk', weight: 4, floors: [21, 40], reason: PARADOX },
    { kind: 'add', dungeon: 'mystery-jungle-depths', species: 'Slither Wing', weight: 4, floors: [27, 52], reason: PARADOX },
    { kind: 'add', dungeon: 'sealed-ruin', species: 'Iron Hands', weight: 9, floors: [28, 54], reason: PARADOX },
    { kind: 'add', dungeon: 'southern-cavern-pit', species: 'Roaring Moon', weight: 4, floors: [29, 56], reason: PARADOX },
    { kind: 'add', dungeon: 'dusk-forest', species: 'Iron Jugulis', weight: 8, floors: [29, 56], reason: PARADOX },
    { kind: 'add', dungeon: 'tiny-meadow', species: 'Scream Tail', weight: 7, floors: [28, 55], reason: PARADOX },
    { kind: 'add', dungeon: 'deep-dusk-forest', species: 'Flutter Mane', weight: 7, floors: [31, 60], reason: PARADOX },
    { kind: 'add', dungeon: 'ice-maze', species: 'Iron Bundle', weight: 4, floors: [31, 60], reason: PARADOX },
    { kind: 'add', dungeon: 'desert-region', species: 'Iron Treads', weight: 4, floors: [32, 62], reason: PARADOX },
    { kind: 'add', dungeon: 'golden-chamber', species: 'Iron Moth', weight: 4, floors: [33, 64], reason: PARADOX },
    { kind: 'add', dungeon: 'deep-limestone-cavern', species: 'Walking Wake', weight: 4, floors: [35, 68], reason: PARADOX },
    { kind: 'add', dungeon: 'future-temporal-tower', species: 'Iron Leaves', weight: 4, floors: [37, 72], reason: PARADOX },
    { kind: 'add', dungeon: 'rock-path', species: 'Iron Thorns', weight: 8, floors: [38, 74], reason: PARADOX },
    { kind: 'add', dungeon: 'crystal-cave-depths', species: 'Iron Valiant', weight: 4, floors: [46, 90], reason: PARADOX },

    // The dex data has no tag on these two, so the generator let them in.
    // It leaves them out now (`isNeverWild`): delete these rows after the next run.
    { kind: 'remove', dungeon: 'future-temporal-tower', species: 'Gouging Fire', reason: LEGENDARY },
    { kind: 'remove', dungeon: 'future-temporal-tower', species: 'Raging Bolt', reason: LEGENDARY },
];
