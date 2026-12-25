/**
 * "Compared with Mystery Dungeon" on a move's page (doc 101 §4 and §8, ticket
 * 9): one sentence on how the move differs from Pokémon Mystery Dungeon.
 *
 * - Explorers of Sky has it: the difference we know of (`SKY_DIFFERENCES`, or
 *   a condition that works its own way here, `CONDITION_DIFFERENCES`), or that
 *   we know of none. Never "identical": the list is only what somebody checked.
 * - Explorers of Sky never had it: whose range it has (`LATER_GAMES`) or that
 *   no Mystery Dungeon game has the move, and that the rest is based on the
 *   main games, with what this game changes on purpose (`CHANGES`).
 *
 * The differences are written by hand, from doc 83 (docs/design/83-move-balance.md)
 * and a check on 2026-12-25 of all 434 Explorers moves with a page against the
 * Explorers row and text of its Bulbapedia page, each difference confirmed by
 * using the move in the real `CombatResolver`. The ranges are the ones after
 * #7785 (`pmd-chosen-ranges.ts`).
 *
 * These are sentences for players: no file, field, ticket or document name.
 * When a move changes, change its sentence here in the same pull request;
 * `mystery-dungeon.spec.ts` holds the ones a table in the game can answer for.
 */
import type { MoveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { PMD_MOVE_DATA } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts';

/** The same words for several moves, keyed by move id. */
function each(ids: string, words: string): Record<string, string> {
    return Object.fromEntries(ids.split(' ').map(id => [id, words]));
}

// ─── Moves Explorers of Sky has ───

const FRONT_THERE = 'there it hits only the foe in front, and here it hits';
const ONLY_DAMAGE = 'and here it only deals damage';

/** What differs from Explorers of Sky: the end of "Explorers of Sky has this move, but ...". */
export const SKY_DIFFERENCES: Readonly<Record<string, string>> = {
    // ── Where it reaches (the ten doc 83 §3.17 and the range report name, and five corners) ──
    ...each('surf muddywater', `${FRONT_THERE} every other Pokémon in the room, teammates too`),
    sacredfire: `${FRONT_THERE} every foe in the room`,
    ...each('lusterpurge waterspout', `${FRONT_THERE} every foe next to the user`),
    psychoboost: 'there it reaches only the foe in front, and here it flies up to ten tiles in a line',
    vinewhip: 'there it reaches only the foe in front, and here it reaches two tiles',
    feint: 'there it reaches one tile and breaks through Protect, and here it reaches two tiles and Protect stops it',
    bonemerang: 'there each of its two throws stops at the first Pokémon in the line, and here both go through every foe in it',
    ...each('copycat mudslap payday spitup twister', 'here it also reaches diagonally past the corner of a wall'),
    ...each('bulletseed pinmissile twineedle', 'there the shots left when the target faints go on to the next Pokémon, and here they stop'),
    thrash: 'there each of its three strikes goes in a random direction and can hit a teammate, and here all three hit the foe in front, with less power',

    // ── What it does, changed on purpose or by the main games' rule ──
    ...each('outrage petaldance', 'here each strike is weaker, so that one use adds up to about one full hit'),
    growth: 'there it raises only Special Attack, and here it raises Attack as well',
    disable: 'there it paralyzes the target, and here it seals the last move the target used',
    wrap: 'there it holds the user as well as the target and does not hit, and here it hits and holds only the target',
    ...each('fissure guillotine horndrill sheercold', 'here it never works on a boss or on a target of a higher level, and it hits more often the further the target is below the user’s level'),
    highjumpkick: 'here a miss never costs the user more than half of the HP the target had left',
    ...each('explosion selfdestruct', 'here the blast spares the goods in a Kecleon shop and an item a job asks for'),
    bellydrum: 'here a wild Pokémon, which has no Belly to spend, pays half of its max HP instead',
    ...each('milkdrink softboiled', 'there it heals a quarter of max HP, and here it heals half'),
    ...each('moonlight morningsun synthesis', 'there it heals a set amount of HP, and here it heals a share of max HP'),
    teeterdance: 'there it confuses the user as well, and here it does not',
    present: 'there a harmful gift deals a set 25, 50 or 75 damage before type counts, and here it hits with a power of 40, 80 or 120',

    // ── What it does, where this game has a simpler version ──
    ...each('bide revenge avalanche', 'there the user stores up damage for four turns, and here it does so only until its next turn'),
    skullbash: 'there the user’s Defense is raised while it charges, and here it is not',
    charm: 'there it cuts the target’s Attack in half, and here it lowers it by four stages',
    screech: 'there it cuts the target’s Defense to a quarter, and here it lowers it by four stages',
    memento: 'there it cuts Attack and Special Attack to a quarter, and here it lowers each by four stages',
    aurorabeam: 'there it often cuts the target’s Attack in half, and here it has a 10% chance to lower it by two stages',
    vitalthrow: 'there the user waits and throws whoever strikes it, and here it just hits the foe in front',
    strength: 'there it throws the foe in front across the room, and here it just hits that foe',
    rocksmash: 'there it only breaks walls, and here it also hits a foe in front',
    gravity: 'there it also stops Fly, Bounce, High Jump Kick and Magnet Rise, and here those still work',
    ...each('rollout iceball', 'there it strikes up to five times in one use, and here it strikes once'),
    rage: 'there the user’s Attack rises each time it is hurt, and here the move does nothing yet',
    pursuit: 'there it sends physical attacks back at the attacker, and here the move does nothing yet',
    snore: 'there it works by itself when a sleeping user is attacked, and here it is an attack the user makes while awake',
    lastresort: 'there it fails unless one of the user’s moves is out of PP, and here it always works',
    dreameater: 'there it hits a sleeping target hard and fails on any other, and here it deals only 1 damage, asleep or not',
    wakeupslap: 'there it hits a sleeping target twice as hard and wakes it, and here it hits every target the same',
    smellingsalts: 'there it hits a paralyzed target twice as hard and cures it, and here it hits every target the same',
    facade: 'there it hits twice as hard while the user is burned or poisoned, and here it does not',
    falseswipe: 'there it always leaves the target with 1 HP, and here it can knock the target out',
    shadowforce: 'there it breaks through Protect, and here Protect stops it',
    rapidspin: `there it also frees the user from anything that holds it in place, ${ONLY_DAMAGE}`,
    ...each('thief covet', `there it also takes the target’s held item, ${ONLY_DAMAGE}`),
    ...each('bugbite pluck', `there the user also eats food the target is carrying, ${ONLY_DAMAGE}`),
    knockoff: `there it knocks the target’s held item away and deals no damage, ${ONLY_DAMAGE}`,
    secretpower: 'there its extra effect depends on the dungeon, and here it is always paralysis',
};

/**
 * A condition that works its own way here (doc 83 §3.9, §3.11 and §5.1), for
 * every Explorers move that lays it and has no difference of its own above.
 */
export const CONDITION_DIFFERENCES = {
    paralysis: {
        moves: 'bodyslam bounce discharge dragonbreath forcepalm glare lick spark stunspore thunder thunderbolt thunderfang thunderpunch thundershock thunderwave triattack zapcannon'.split(' '),
        words: 'paralysis differs: there the target cannot attack for two or three turns, and here it loses some of its turns, never two in a row, for four to seven',
    },
    sleep: {
        moves: 'darkvoid grasswhistle hypnosis lovelykiss nightmare sing sleeppowder spore yawn'.split(' '),
        words: 'here a Pokémon that has just woken gets a turn before anything can put it back to sleep',
    },
    hold: {
        moves: 'bind block clamp firespin magmastorm meanlook sandtomb spiderweb whirlpool'.split(' '),
        words: 'here a Pokémon that has just been freed gets a turn before anything can hold it again',
    },
} as const;

const SKY: ReadonlyMap<string, string> = new Map([
    ...Object.values(CONDITION_DIFFERENCES).flatMap(({ moves, words }) => moves.map(id => [id, words] as const)),
    ...Object.entries(SKY_DIFFERENCES),
]);

// ─── Moves Explorers of Sky never had ───

/**
 * The later Mystery Dungeon game each move's range follows, read off the
 * game's row on its Bulbapedia page on 2026-12-25. A move Explorers of Sky
 * never had that is not here has no Mystery Dungeon section there at all: it
 * is in the appendix of docs/audit/move-ranges-without-md.md, and the spec
 * holds the two lists to every such move, once each.
 */
export const LATER_GAMES: Readonly<Record<string, readonly string[]>> = {
    'Gates to Infinity':
        'acidspray acrobatics autotomize bulldoze chipaway clearsmog coil cottonguard dragontail drillrun dualchop echoedvoice electroball electroweb fierydance finalgambit flameburst flamecharge foulplay frostbreath geargrind glaciate healpulse heatcrash heavyslam hex honeclaws hurricane iceburn iciclecrash incinerate inferno leaftornado lowsweep magicroom nightdaze psyshock quickguard quiverdance ragepowder razorshell relicsong retaliate round sacredsword scald searingshot shellsmash shiftgear skydrop sludgewave smackdown snarl soak storedpower strugglebug synchronoise tailslap venoshock voltswitch wideguard wildcharge workup'.split(' '),
    'Super Mystery Dungeon':
        'aromaticmist babydolleyes belch blueflare boltstrike boomburst circlethrow confide craftyshield dazzlinggleam diamondstorm disarmingvoice dragonascent drainingkiss eerieimpulse electricterrain fairylock fairywind fellstinger firepledge flowershield flyingpress forestscurse freezedry freezeshock fusionbolt fusionflare geomancy grasspledge grassyterrain headcharge hornleech hyperspacefury hyperspacehole infestation iondeluge judgment kingsshield landswrath magneticflux mistyterrain moonblast mysticalfire nobleroar nuzzle oblivionwing originpulse paraboliccharge petalblizzard phantomforce playnice playrough poweruppunch precipiceblades psystrike quash rototiller secretsword spikyshield stormthrow technoblast topsyturvy trickortreat venomdrench waterpledge watershuriken wonderroom'.split(' '),
    'Rescue Team DX': 'auroraveil brutalswing highhorsepower laserfocus liquidation smartstrike stompingtantrum tearfullook throatchop toxicthread'.split(' '),
};

const LATER: ReadonlyMap<string, string> = new Map(Object.entries(LATER_GAMES).flatMap(([game, ids]) => ids.map(id => [id, game] as const)));

/**
 * In Explorers of Sky's data, but no Pokémon there could learn it: its row in
 * `PMD_MOVE_DATA` is missing for that reason, and "never had it" would be wrong.
 */
const NOBODY_LEARNED_IT = 'judgment';

const FOUR_TILES = 'Its line is four tiles long there and ten here.';
const HOLDS_SOMETIMES = 'Here it holds the target only sometimes, not every time.';
const DASHES = 'A dungeon has no priority, so here it reaches two tiles instead.';
const RECOIL = 'Here its recoil is a share of the user’s max HP, not of the damage it deals.';
const CRASH = 'Here a miss costs the user half of the damage it would have dealt, not half of its max HP.';
const STOPS_ALL = 'Here it stops every move, status moves too.';
const PLEDGE = 'Here it never combines with another Pledge.';
const NEVER_BELOW_ONE = 'Here its price never takes the user below 1 HP.';

/** What this game changes in a move Explorers of Sky never had (doc 83 §4), as a sentence of its own. */
export const CHANGES: Readonly<Record<string, string>> = {
    ...each('hyperspacefury hyperspacehole precipiceblades technoblast toxicthread venomdrench', FOUR_TILES),
    ...each('accelerock firstimpression jetpunch thunderclap', DASHES),
    ...each('drainingkiss oblivionwing', 'Here it heals the user by half of the damage dealt, not three quarters.'),
    ...each('headcharge lightofruin wavecrash wildcharge', RECOIL),
    ...each('axekick supercellslam', CRASH),
    ...each('chloroblast mindblown steelbeam', NEVER_BELOW_ONE),
    ...each('anchorshot infestation snaptrap spiritshackle thundercage', HOLDS_SOMETIMES),
    ...each('kingsshield obstruct silktrap', STOPS_ALL),
    ...each('firepledge grasspledge waterpledge', PLEDGE),
    alluringvoice: 'Here it confuses a target whose stats rose this turn only sometimes, not every time.',
    direclaw: 'Here its extra effect comes 30% of the time, not half of the time.',
    doubleshock: 'Here the user gets its Electric type back on the next floor.',
    finalgambit: 'Here the user is left with 1 HP instead of fainting.',
    flipturn: 'Here the user trades places with a teammate right behind it.',
    jawlock: 'Here it holds only the target, and only sometimes.',
    nuzzle: 'Here it paralyzes the target only sometimes, not every time.',
    populationbomb: 'Here it strikes five times, not up to ten.',
    ragefist: 'Here it counts the hits the user has taken on this floor.',
    ragingfury: 'Here it strikes two to five times in one use, with less power, instead of over several turns.',
    syrupbomb: 'Here it lowers the target’s speed once, not three times.',
    upperhand: 'Here it always works, but makes the target cringe only sometimes.',
};

// ─── The sentence ───

/** Beside a power number of a move Explorers also has: the two games' numbers are on different scales (doc 83 §6). */
export const POWER_NOTE = 'Power is on the main Pokémon games’ scale, so compare it with other moves here, not with the number in Explorers.';

/** Moves with a power number here that deal no damage of their own in Explorers, so there is no number there to compare. */
const NO_POWER_THERE = new Set('knockoff pursuit rage rocksmash strength vitalthrow wrap'.split(' '));

/** How the move differs from Pokémon Mystery Dungeon, for its page. */
export function mysteryDungeonText(move: Pick<MoveFacts, 'id' | 'power'>): string {
    if (Object.hasOwn(PMD_MOVE_DATA, move.id)) {
        const difference = SKY.get(move.id);
        const sentence = difference
            ? `Explorers of Sky has this move, but ${difference}.`
            : 'Explorers of Sky has this move, and we know of no difference in what it does.';
        return /^\d/.test(move.power) && !NO_POWER_THERE.has(move.id) ? `${sentence} ${POWER_NOTE}` : sentence;
    }
    const start = move.id === NOBODY_LEARNED_IT ? 'No Pokémon could learn this move in Explorers of Sky' : 'Explorers of Sky never had this move';
    const game = LATER.get(move.id);
    const sentence = game
        ? `${start}, so its range follows ${game}, a later Mystery Dungeon game, and the rest is based on the main Pokémon games.`
        : `${start}, and we know of no other Mystery Dungeon game that does, so it is based on the main Pokémon games.`;
    const change = CHANGES[move.id];
    return change ? `${sentence} ${change}` : sentence;
}
