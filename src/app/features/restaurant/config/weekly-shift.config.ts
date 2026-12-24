import { hashString, parseRaidWeekKey, raidWeekMonday } from '@singularity/pmd-contracts';

/**
 * The café's Weekly Shift (doc 45 §20, #6476): one fixed solo service a
 * game week, the same for every player, so two people can compare what they
 * took in it. A row fixes everything that makes ordinary takings differ
 * before anyone has cooked: the layout, the menu, the special, who comes in
 * and the upgrades installed. None of it is read from the player's café (its
 * level, its palette) or from the daily special, which changes mid-week.
 *
 * What a row may hold (`weekly-shift.spec.ts` checks each):
 *
 * - a menu of 3 to 5 dishes the layout can cook, none of them TIMED: a
 *   steak's doneness is drawn as the order is taken, after play has begun,
 *   so two players would get different tickets;
 * - a special that is on that menu;
 * - upgrades that need no placing, since a one-day service has no planning;
 * - customers by species name, from the dungeons' spawn tables, so the pool
 *   does not depend on what the player has cleared. The machine mixes in the
 *   town regulars and draws the shift's six with the seed.
 */
export interface WeeklyShiftRow {
    readonly id: string;
    readonly blueprintId: string;
    readonly menu: readonly string[];
    readonly special: string;
    readonly species: readonly string[];
    readonly upgrades: readonly string[];
}

/** A row dealt to a week: the week it belongs to and the seed that week plays. */
export interface WeeklyShift extends WeeklyShiftRow {
    /** The game week, `ServerClock.gameWeek()`'s form (`2026-W41`). */
    readonly week: string;
    readonly seed: number;
}

/**
 * The rotation, one row a week, cycling as `SEEDED_WEEKLY_SCHEDULE` does.
 * APPEND ONLY: inserting or removing a row moves every later week, the one
 * being played included.
 */
export const WEEKLY_SHIFTS: readonly WeeklyShiftRow[] = [
    {
        id: 'berry-counter',
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
        special: 'oran_stew',
        species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage', 'Applin'],
        upgrades: ['running_shoes', 'plate_rack_plus'],
    },
    {
        id: 'terrace-soups',
        blueprintId: 'terrace',
        menu: ['lum_soup', 'gummi_salad', 'leppa_smoothie'],
        special: 'lum_soup',
        species: ['Lotad', 'Lillipup', 'Smeargle', 'Drifloon', 'Slakoth', 'Patrat', 'Rookidee'],
        upgrades: ['chansey_dishwasher', 'second_stove'],
    },
    {
        id: 'open-fire',
        blueprintId: 'open',
        menu: ['cheri_chili', 'blaze_fritter', 'aspear_sorbet'],
        special: 'blaze_fritter',
        species: ['Archen', 'Nosepass', 'Scorbunny', 'Numel', 'Slugma', 'Litten', 'Vulpix'],
        upgrades: ['plate_warmer', 'second_board'],
    },
    {
        id: 'split-sweets',
        blueprintId: 'split',
        menu: ['wonder_parfait', 'gummi_salad', 'sitrus_sizzle', 'dream_juice'],
        special: 'wonder_parfait',
        species: ['Litleo', 'Snom', 'Starly', 'Pikipek', 'Deerling', 'Caterpie', 'Surskit'],
        upgrades: ['kecleon_knife', 'running_shoes'],
    },
    {
        id: 'diner-pots',
        blueprintId: 'diner',
        menu: ['cheri_chili', 'lum_soup', 'leppa_smoothie', 'apple_slices'],
        special: 'cheri_chili',
        species: ['Geodude', 'Croagunk', 'Meditite', 'Hoppip', 'Machop', 'Wooper', 'Pancham'],
        upgrades: ['plate_warmer', 'second_stove'],
    },
    {
        id: 'terrace-grill',
        blueprintId: 'terrace',
        menu: ['blaze_fritter', 'sitrus_sizzle', 'aspear_sorbet'],
        special: 'aspear_sorbet',
        species: ['Shellder', 'Horsea', 'Remoraid', 'Wailmer', 'Clamperl', 'Slowbro', 'Seadra'],
        upgrades: ['running_shoes', 'second_board'],
    },
    {
        id: 'open-house',
        blueprintId: 'open',
        menu: ['oran_stew', 'wonder_parfait', 'dream_juice', 'gummi_salad'],
        special: 'dream_juice',
        species: ['Hoothoot', 'Dunsparce', 'Zigzagoon', 'Pachirisu', 'Cherubi', 'Stantler', 'Buneary'],
        upgrades: ['big_sink', 'kecleon_knife'],
    },
    {
        id: 'split-lunch',
        blueprintId: 'split',
        menu: ['apple_slices', 'blaze_fritter', 'leppa_smoothie', 'cheri_chili'],
        special: 'apple_slices',
        species: ['Meowth', 'Budew', 'Dewpider', 'Petilil', 'Whismur', 'Skiddo', 'Tangela'],
        upgrades: ['big_sink', 'plate_rack_plus'],
    },
];

/**
 * The shift of week `weekKey`, or null when the key is malformed or names a
 * week its year lacks. Pure: the row by the Weekly Trial's own index
 * (`seededPresetForWeekKey`: `year * 53 + week`), the seed by hashing the
 * key, so every player gets the same customers in the same order, offline.
 */
export function weeklyShiftFor(weekKey: string): WeeklyShift | null {
    const parsed = parseRaidWeekKey(weekKey);
    if (!parsed || raidWeekMonday(weekKey) === null) return null;
    const row = WEEKLY_SHIFTS[(parsed.year * 53 + parsed.week) % WEEKLY_SHIFTS.length];
    return { ...row, week: weekKey, seed: hashString(weekKey) };
}
