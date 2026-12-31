import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import type { PMDMoveRange, PMDMoveTarget } from './pmd-types';

/**
 * Canonical PMD move ranges, transcribed from the mainline Mystery Dungeon
 * games ("List of moves by range", Bulbapedia). Where the games disagree the
 * precedence is Explorers (TDS) > Rescue Team (RB) > Gates to Infinity >
 * Super Mystery Dungeon — our game is Rescue-Team-flavored, and the classic
 * tables carry the range identities players remember (Thunderbolt as an
 * adjacent burst, Ember as a corner-cutting spit, Flamethrower as a line).
 *
 * Mechanics our engine doesn't model get the closest playable approximation,
 * marked in the group comments:
 *  - charge moves (Dig, Fly, Solar Beam…) → their release shape, no charge turn
 *  - move-callers (Metronome, Assist…)   → self (no-op until modeled)
 *  - "targets a wall" (Rock Smash)       → front-1
 *  - random-adjacent (Thrash)            → front-1
 *
 * Every Explorers of Sky move has a row: the wiki's list leaves out the
 * default "enemy in front, no corners", so an EoS move it does not name gets
 * that row (`EOS_FRONT_DEFAULT` below), and the classifier only ever answers
 * for a move EoS never had.
 *
 * Resolution order in the adapter: PMD_MOVE_OVERRIDES (our game's explicit
 * tuning) → CHOSEN_MOVE_RANGES (the owner's hand choices,
 * pmd-chosen-ranges.ts) → CANON_MOVE_RANGES (this table) → classifier
 * inference (new moves). A row here stays the games' own when the owner chose
 * another reach for the move: Hyper Voice, Snore and Eruption are Explorers'
 * tile in front below, and play the 8 tiles around the user.
 *
 * Every row was checked against the games' own move tables (pret/pmd-sky,
 * pret/pmd-red) on 2026-12-30: docs/audit/move-ranges-against-the-games.md.
 * The rows that differed from every game were corrected on 2026-12-31: Dream
 * Eater, Thrash, Ice Shard, Mimic and Geomancy.
 */
export interface CanonMoveRange {
    range: PMDMoveRange;
    target: PMDMoveTarget;
    cutsCorners: boolean;
}

/** Normalize a display name to a dex id ("Sand-Attack" → "sandattack"). */
function toId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function group(
    names: string[],
    range: PMDMoveRange,
    target: PMDMoveTarget,
    cutsCorners: boolean,
    into: Record<string, CanonMoveRange>,
): void {
    for (const name of names) {
        const id = toId(name);
        // First classification wins: classic groups are registered before
        // the GtI/SMD supplements, so era precedence falls out of ordering
        if (!(id in into)) into[id] = { range, target, cutsCorners };
    }
}

// ─── Classic (RB/TDS) ───

/** "Enemy in front, cuts corners" — spits, small shots, close-range status. */
const FRONT_CUTS_CORNERS = [
    'Acid', 'Barrage', 'Dragon Rage', 'Egg Bomb', 'Ember', 'Fire Blast', 'Hypnosis',
    'Leech Seed', 'Poison Sting', 'Sand Attack', 'Screech', 'Sing', 'Sludge',
    'Smokescreen', 'Supersonic', 'Swift', 'Tri Attack', 'Water Gun', 'Ancient Power',
    'Attract', 'Bone Rush', 'Destiny Bond', 'Flame Wheel', 'Hidden Power', 'Megahorn',
    'Mud-Slap', 'Present', 'Spider Web', 'Air Cutter', 'Eruption', 'Frenzy Plant',
    'Grass Whistle', 'Hyper Voice', 'Ice Ball', 'Icicle Spear', 'Magical Leaf',
    'Metal Sound', 'Mist Ball', 'Mud Shot', 'Rock Blast', 'Will-O-Wisp', 'Aqua Tail',
    'Brave Bird', 'Charge Beam', 'Copycat', 'Dragon Pulse', 'Drain Punch',
    'Flash Cannon', 'Mirror Shot', 'Mud Bomb', 'Power Gem', 'Psycho Cut', 'Seed Bomb',
    'Wood Hammer',
];

/** "Facing Pokémon" (any side), no corners. */
const FRONT_ANY_NO_CORNERS = ['Substitute', 'Psych Up', 'Psycho Shift'];

/** "Facing Pokémon, cuts corners" (any side). */
const FRONT_ANY_CORNERS = [
    'Gastro Acid', 'Guard Swap', 'Heart Swap', 'Power Swap', 'Skill Swap', 'Switcheroo',
];

/** Random adjacent tile (Thrash) — approximated as front. No game cuts corners with it. */
const RANDOM_ADJACENT = ['Thrash'];

/**
 * "Enemy up to 2 tiles away": dash moves. The row says no corners, which is
 * EoS's `RANGE_FRONT_2`: used, it passes a wall corner all the same (EoS
 * reads its tiles with no corner test), and only the AI keeps the corner
 * rule when aiming it (`passesWallCorner` in `range-resolver.ts`).
 */
const FRONT_2 = [
    'Quick Attack', 'Extreme Speed', 'Mach Punch', 'Fake Out', 'Volt Tackle',
    'Aqua Jet', 'Bullet Punch', 'Shadow Sneak', 'Sucker Punch', 'U-turn',
    'Vacuum Wave',
];

/**
 * "Enemy up to 2 tiles away, cuts corners" (EoS's `RANGE_FRONT_2_WITH_CORNER_
 * CUTTING`, `0x90`). Used, it reaches what a row above does; the AI also aims
 * it past a wall corner.
 */
const FRONT_2_CORNERS = ['Ice Shard'];

/** "Enemies within 1-tile range" — bursts centered on the user. */
const AROUND_1_ENEMIES = [
    'Cut', 'Lovely Kiss', 'Night Shade', 'Sleep Powder', 'Stun Spore', 'Thunderbolt',
    'Blast Burn', 'Overheat', 'Bug Buzz', 'Chatter', 'Dark Pulse', 'Lava Plume',
    'Seed Flare',
];

/** "Pokémon within 1-tile range" incl. user (user cost handled by the effect). */
const AROUND_1_ALL = ['Self-Destruct'];

/** "Pokémon within 2-tile range" incl. user. */
const AROUND_2_ALL = ['Explosion'];

/**
 * "Line of sight" — projectile, 10 tiles, first target hit. Projectiles fly
 * over corners, so these cut corners by construction.
 */
const LINE_10 = [
    'Aurora Beam', 'Bubble', 'Bubble Beam', 'Flamethrower', 'Hydro Pump',
    'Hyper Beam', 'Pin Missile', 'Psybeam', 'Psywave', 'Razor Leaf', 'Sonic Boom',
    'Spike Cannon', 'String Shot', 'Twineedle', 'Aeroblast', 'Dragon Breath',
    'Icy Wind', 'Octazooka', 'Shadow Ball', 'Sludge Bomb', 'Zap Cannon',
    'Bullet Seed', 'Hydro Cannon', 'Meteor Mash', 'Shock Wave', 'Signal Beam',
    'Water Pulse', 'Weather Ball', 'Aura Sphere', 'Energy Ball', 'Focus Blast',
    'Gunk Shot', 'Leaf Storm', 'Rock Wrecker', 'Worry Seed', 'Ice Beam',
];

/** "All enemies in the room". */
const ROOM_ENEMIES = [
    'Blizzard', 'Growl', 'Spore', 'Powder Snow', 'Silver Wind', 'Sweet Scent',
    'Heat Wave', 'Memento', 'Odor Sleuth', 'Dark Void', 'Defog', 'Discharge',
    'Draco Meteor', 'Earth Power', 'Heal Block', 'Judgment', 'Ominous Wind',
    'Roar of Time', 'Spacial Rend',
];

/** "All team members in the room" — includes the user. */
const ROOM_PARTY = [
    'Agility', 'Soft-Boiled', 'Safeguard', 'Aromatherapy', 'Heal Bell', 'Refresh',
    'Uproar', 'Acupressure', 'Healing Wish', 'Lucky Chant', 'Lunar Dance', 'Tailwind',
];

/** "Only the allies in the room" — excludes the user. */
const ROOM_ALLIES_ONLY = ['Helping Hand'];

/** "All in the room except user". */
const ROOM_ALL_EXCEPT_USER = ['Earthquake', 'Magnitude'];

/** "All Pokémon in the room" (user handled by effects, not targeting). */
const ROOM_ALL = ['Haze', 'Baton Pass', 'Teeter Dance'];

const FLOOR_ENEMIES = ['Perish Song'];
const FLOOR_PARTY = ['Beat Up', 'Milk Drink', 'Moonlight', 'Morning Sun'];

/** Weather, terrain-ish, and tile moves — affect the floor itself. */
const FLOOR_ALL = [
    'Rain Dance', 'Sandstorm', 'Sunny Day', 'Hail', 'Mud Sport', 'Water Sport',
    'Trick Room', 'Gravity', 'Spikes', 'Stealth Rock', 'Toxic Spikes',
];

/** "Enemy in front" without corner-cutting (default range, listed for clarity). */
const FRONT_NO_CORNERS = ['Snore', 'Rock Smash', 'Me First'];

/**
 * Every EoS move the groups leave out gets the default, "enemy in front, no
 * corners" (`EOS_FRONT_DEFAULT` in `buildCanon`).
 *
 * Checked move by move on 2026-12-05: each of the 179 EoS moves (a
 * `PMD_MOVE_DATA` row) with no row above, read off its Bulbapedia page's
 * "Pokémon Mystery Dungeon series" table, Explorers row. 177 are Front,
 * Enemy, no corners. The page has Dream Eater cutting corners, but the game's
 * own data does not (`0x00`), so it takes the default too (2026-12-31). Vital
 * Throw, whose Explorers range is the user, is in `SELF` since its state is
 * played (2026-12-25, doc 83 §3.15).
 */

/**
 * Charge moves — canonically "User" range with a release hit in front. The
 * range here is the release hit's; the charge turn is the turn system's
 * (`stats.charging`, `move-rules/deferred.ts`), and Bide's is its own.
 */
const CHARGE_FRONT = [
    'Bide', 'Dig', 'Fly', 'Skull Bash', 'Bounce', 'Dive', 'Revenge', 'Avalanche',
    'Shadow Force',
];
const CHARGE_FRONT_CORNERS = ['Razor Wind', 'Solar Beam', 'Sky Attack'];

/**
 * "User" — plus move-callers and inventory moves we treat as self for now.
 * Future Sight and Doom Desire are here because Explorers of Sky casts them
 * on the user: each gives it Set Damage (doc 83 §3.17), not a delayed hit.
 */
const SELF = [
    'Acid Armor', 'Amnesia', 'Barrier', 'Conversion', 'Counter', 'Defense Curl',
    'Double Team', 'Focus Energy', 'Light Screen', 'Growth', 'Meditate', 'Minimize',
    'Mirror Move', 'Mist', 'Rage', 'Recover', 'Reflect', 'Rest', 'Sharpen',
    'Swords Dance', 'Teleport', 'Transform', 'Withdraw', 'Belly Drum', 'Conversion 2',
    'Detect', 'Endure', 'Future Sight', 'Lock-On', 'Mind Reader', 'Mirror Coat',
    'Pursuit', 'Protect', 'Synthesis', 'Bulk Up', 'Calm Mind', 'Camouflage', 'Charge',
    'Cosmic Power', 'Doom Desire', 'Dragon Dance', 'Follow Me', 'Grudge', 'Howl',
    'Ingrain', 'Iron Defense', 'Magic Coat', 'Slack Off', 'Snatch', 'Stockpile',
    'Swallow', 'Tail Glow', 'Wish', 'Aqua Ring', 'Defend Order', 'Heal Order',
    'Magnet Rise', 'Metal Burst', 'Nasty Plot', 'Payback', 'Power Trick',
    'Rock Polish', 'Roost', 'Splash', 'Curse', 'Vital Throw',
    // Move-callers / inventory (perform other moves; self until modeled)
    'Assist', 'Sleep Talk', 'Metronome', 'Nature Power', 'Recycle',
];

// ─── Gates to Infinity / Super Mystery Dungeon supplements ───
// Only ids not already classified above land here (classic wins).

const GTI_FRONT_CORNERS = [
    'Pay Day', 'Twister', 'Spit Up', 'Acid Spray', 'Electro Ball', 'Electroweb',
    'Frost Breath', 'Incinerate', 'Scald', 'Belch', 'Eerie Impulse',
];

const GTI_FRONT_ANY_NO_CORNERS = [
    'Seismic Toss', 'Pain Split', 'Sketch', 'Role Play', 'Trick', 'Bestow',
    'Entrainment', 'Soak', 'Telekinesis', 'Trick-or-Treat', 'Guard Split',
    'Power Split',
];

const GTI_FRONT_ANY_CORNERS = ['Mimic'];

/**
 * Fan / 5×5 area in front. Not Fling: Gates to Infinity made it a fan, but
 * the move played here is Explorers of Sky's, which throws the foe in front,
 * so it takes the Explorers default (`EOS_FRONT_DEFAULT`).
 */
const GTI_FRONT_AREA = ['Fusion Bolt', 'Fusion Flare', 'Dragon Ascent'];

const GTI_FRONT_2 = ['Feint', 'Drill Run'];
const GTI_FRONT_2_CORNERS = ['Water Shuriken', 'Vine Whip'];

const GTI_LINE_10 = [
    'Psycho Boost', 'Flame Burst', 'Relic Song', 'Simple Beam', 'Techno Blast',
    'Electrify', 'Hyperspace Fury', 'Hyperspace Hole', 'Precipice Blades',
    'Venom Drench',
];

/** Ally-seeking projectile. */
const GTI_LINE_10_ALLY = ['Heal Pulse'];

/** 10-tile piercing projectiles — hit everything in the path. */
const LINE_10_PIERCING = [
    'Bonemerang', 'Oblivion Wing', 'Bolt Strike', 'Freeze Shock',
];

const GTI_AROUND_1_ENEMIES = [
    'Luster Purge', 'Water Spout', 'Bulldoze', 'Echoed Voice', 'Night Daze',
    'Searing Shot', 'Sludge Wave', 'Snarl', 'Struggle Bug', 'Synchronoise',
    'Dazzling Gleam', 'Diamond Storm', 'Disarming Voice', 'Fairy Lock',
    'Parabolic Charge', 'Origin Pulse',
];

const GTI_AROUND_2_ENEMIES = ['Brutal Swing'];

const GTI_ROOM_ENEMIES = [
    'Sacred Fire', 'Attack Order', 'Blue Flare', 'Glaciate', 'Ice Burn',
    "Land's Wrath", 'Petal Blizzard', 'Powder',
];

const GTI_ROOM_PARTY = [
    'Quick Guard', 'Wide Guard', 'Crafty Shield', 'Flower Shield', 'Magnetic Flux',
    'Mat Block', 'Rototiller', 'Geomancy',
];

const GTI_ROOM_ALLIES_ONLY = ['Aromatic Mist'];

const GTI_ROOM_ALL_EXCEPT_USER = ['Surf', 'Muddy Water', 'Boomburst'];

const GTI_FLOOR_ENEMIES = ['Imprison'];

const GTI_FLOOR_ALL = [
    'Magic Room', 'Wonder Room', 'Ion Deluge', 'Electric Terrain', 'Grassy Terrain',
    'Misty Terrain',
];

const GTI_FRONT_ALLY = ['After You', 'Ally Switch'];

const GTI_SELF = [
    'Harden', 'Autotomize', 'Coil', 'Cotton Guard', 'Hone Claws', 'Quiver Dance',
    'Rage Powder', 'Shell Smash', 'Shift Gear', 'Work Up', "King's Shield",
    'Spiky Shield',
];

// ─── Build the lookup ───

function buildCanon(): Record<string, CanonMoveRange> {
    const canon: Record<string, CanonMoveRange> = {};
    // Classic first (precedence), then supplements
    group(FRONT_CUTS_CORNERS, 'front-1', 'enemy', true, canon);
    group(FRONT_ANY_NO_CORNERS, 'front-1', 'all', false, canon);
    group(FRONT_ANY_CORNERS, 'front-1', 'all', true, canon);
    group(RANDOM_ADJACENT, 'front-1', 'enemy', false, canon);
    group(FRONT_2, 'front-2', 'enemy', false, canon);
    group(FRONT_2_CORNERS, 'front-2', 'enemy', true, canon);
    group(AROUND_1_ENEMIES, 'around-1', 'enemy', true, canon);
    group(AROUND_1_ALL, 'around-1', 'all', true, canon);
    group(AROUND_2_ALL, 'around-2', 'all', true, canon);
    group(LINE_10, 'front-10', 'enemy', true, canon);
    group(LINE_10_PIERCING, 'front-10-piercing', 'enemy', true, canon);
    group(ROOM_ENEMIES, 'room', 'enemy', true, canon);
    group(ROOM_PARTY, 'room', 'party', true, canon);
    group(ROOM_ALLIES_ONLY, 'room', 'allies-only', true, canon);
    group(ROOM_ALL_EXCEPT_USER, 'room', 'all', true, canon);
    group(ROOM_ALL, 'room', 'all', true, canon);
    group(FLOOR_ENEMIES, 'floor', 'enemy', true, canon);
    group(FLOOR_PARTY, 'floor', 'party', true, canon);
    group(FLOOR_ALL, 'floor', 'all', true, canon);
    group(FRONT_NO_CORNERS, 'front-1', 'enemy', false, canon);
    group(CHARGE_FRONT, 'front-1', 'enemy', false, canon);
    group(CHARGE_FRONT_CORNERS, 'front-1', 'enemy', true, canon);
    group(SELF, 'self', 'self', false, canon);

    group(GTI_FRONT_CORNERS, 'front-1', 'enemy', true, canon);
    group(GTI_FRONT_ANY_NO_CORNERS, 'front-1', 'all', false, canon);
    group(GTI_FRONT_ANY_CORNERS, 'front-1', 'all', true, canon);
    group(GTI_FRONT_AREA, 'front-area', 'enemy', true, canon);
    group(GTI_FRONT_2, 'front-2', 'enemy', false, canon);
    group(GTI_FRONT_2_CORNERS, 'front-2', 'enemy', true, canon);
    group(GTI_LINE_10, 'front-10', 'enemy', true, canon);
    group(GTI_LINE_10_ALLY, 'front-10', 'ally', true, canon);
    group(GTI_AROUND_1_ENEMIES, 'around-1', 'enemy', true, canon);
    group(GTI_AROUND_2_ENEMIES, 'around-2', 'enemy', true, canon);
    group(GTI_ROOM_ENEMIES, 'room', 'enemy', true, canon);
    group(GTI_ROOM_PARTY, 'room', 'party', true, canon);
    group(GTI_ROOM_ALLIES_ONLY, 'room', 'allies-only', true, canon);
    group(GTI_ROOM_ALL_EXCEPT_USER, 'room', 'all', true, canon);
    group(GTI_FLOOR_ENEMIES, 'floor', 'enemy', true, canon);
    group(GTI_FLOOR_ALL, 'floor', 'all', true, canon);
    group(GTI_FRONT_ALLY, 'front-1', 'ally', false, canon);
    group(GTI_SELF, 'self', 'self', false, canon);

    // EOS_FRONT_DEFAULT: an Explorers move no group names is the enemy in
    // front, no corners (the note above `CHARGE_FRONT` says how that was checked).
    for (const id of Object.keys(PMD_MOVE_DATA)) {
        if (!(id in canon)) canon[id] = { range: 'front-1', target: 'enemy', cutsCorners: false };
    }
    return canon;
}

/** Move id → canonical PMD range/target/corner data. */
export const CANON_MOVE_RANGES: Readonly<Record<string, CanonMoveRange>> = buildCanon();

/** Canonical range data for a move name/id, if the wiki classified it. */
export function getCanonMoveRange(nameOrId: string): CanonMoveRange | undefined {
    return CANON_MOVE_RANGES[toId(nameOrId)];
}
