import type { CanonMoveRange } from './pmd-canon-ranges';

/**
 * The ranges the owner chose by hand, 59 moves.
 *
 * Forty are from 2026-12-24 (page row w234, "All four groups"): moves whose
 * range did not fit Mystery Dungeon. The report they come from is
 * docs/audit/move-ranges-without-md.md (§1), and each row's reason is that
 * report's. None of them has a row in `CANON_MOVE_RANGES`: the classic games
 * never had them, and the list that table was copied from leaves out the
 * later games' plain "enemy in front". So a rule (`move-rules/range.ts`,
 * `classifyMove`) used to answer for them, and got them wrong.
 *
 * Hyper Voice (2026-12-30, w524), Snore and Eruption (2026-12-31) are a choice
 * between games: Explorers and Rescue Team hit the tile in front (the
 * `CANON_MOVE_RANGES` row, which their own data confirms), and the later games
 * the 8 tiles around the user. The owner chose the later games' reach.
 *
 * The other 16 are from 2026-12-31 too: moves Explorers never had, whose range
 * here no game backed (docs/audit/move-ranges-against-the-games.md, "What I
 * would change"). The rules let most of them cut corners.
 *
 * This is the one place these ranges live. The adapter reads it before the
 * canon table, and everything that shows or plays a range reads the adapter
 * (`getPMDMove`). `pmd-chosen-ranges.spec.ts` holds all 59.
 */
export interface ChosenMoveRange extends CanonMoveRange {
    /** Why this range: the game that has it, or the nearest move that does. */
    readonly reason: string;
}

const LINE: CanonMoveRange = { range: 'front-10', target: 'enemy', cutsCorners: true };
const TWO_TILES: CanonMoveRange = { range: 'front-2', target: 'enemy', cutsCorners: false };
const FRONT: CanonMoveRange = { range: 'front-1', target: 'enemy', cutsCorners: false };
const FRONT_CUTS_CORNERS: CanonMoveRange = { range: 'front-1', target: 'enemy', cutsCorners: true };
const AROUND: CanonMoveRange = { range: 'around-1', target: 'enemy', cutsCorners: true };
const ANYONE_IN_FRONT: CanonMoveRange = { range: 'front-1', target: 'all', cutsCorners: false };
/** Floral Healing's reach (`PMD_MOVE_OVERRIDES`). */
const TEAMMATE_IN_FRONT: CanonMoveRange = { range: 'front-1', target: 'ally', cutsCorners: true };

/** Move id → the range the owner chose for it, and why. */
export const CHOSEN_MOVE_RANGES: Readonly<Record<string, ChosenMoveRange>> = {
    // A: no Mystery Dungeon version, and the rules made it too short.
    pyroball: { ...LINE, reason: 'Gunk Shot and Rock Wrecker, the thrown 120 and 150 power moves, are lines' },
    spiritshackle: { ...LINE, reason: 'An arrow; Pin Missile, the nearest physical shot, is a line in every game' },
    flowertrick: { ...LINE, reason: 'A thrown bouquet; Razor Leaf, also Grass, physical and good at critical hits, is a line in every game' },
    dragondarts: { ...LINE, reason: 'Launches two Dreepy; Twineedle, which also hits twice, is a line in every game that has it' },
    barbbarrage: { ...LINE, reason: 'A volley of barbs, as Pin Missile. A close call: Poison Sting is the tile in front' },
    scaleshot: { ...LINE, reason: '2 to 5 shots of 25 power, as Pin Missile and Bullet Seed. A close call: Icicle Spear and Rock Blast are the tile in front' },
    twinbeam: { ...LINE, reason: 'Psybeam is a line in every game' },
    terrainpulse: { ...LINE, reason: 'Weather Ball has the same rule (50 power, doubled, type changes) and is a line' },
    tarshot: { ...LINE, reason: 'String Shot is a line in every game, and Rescue Team DX gives the similar Toxic Thread 4 tiles' },

    // B: a later Mystery Dungeon game has a range, and the rules gave another.
    moonblast: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    psyshock: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    hurricane: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    inferno: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    freezedry: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    voltswitch: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    mysticalfire: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    fierydance: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    psystrike: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    secretsword: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    firepledge: { ...FRONT, reason: 'Super Mystery Dungeon and Rescue Team DX: tile in front' },
    grasspledge: { ...FRONT, reason: 'Super Mystery Dungeon and Rescue Team DX: tile in front' },
    waterpledge: { ...FRONT, reason: 'Super Mystery Dungeon and Rescue Team DX: tile in front' },
    round: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front' },
    nobleroar: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    confide: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front' },
    toxicthread: { ...LINE, reason: 'Rescue Team DX: 4 tiles away. A line here is always 10' },

    // C: no Mystery Dungeon version, and longer than what those games do with similar moves.
    electrodrift: { ...TWO_TILES, reason: 'The user charges into the target; Volt Tackle is 2 tiles from Explorers on' },
    expandingforce: { ...FRONT, reason: 'Psychic is the tile in front in every game. Psychic Terrain still makes it fill the room (`floorMoveReach`)' },
    mysticalpower: { ...FRONT, reason: 'Psychic and Extrasensory are the tile in front' },
    esperwing: { ...FRONT, reason: 'A wing slash, as Air Slash' },
    revelationdance: { ...FRONT, reason: 'Fiery Dance is the tile in front' },
    thundercage: { ...FRONT, reason: 'Magma Storm, the other strong special that traps, is the tile in front' },
    risingvoltage: { ...FRONT, reason: 'Thunder is the tile in front' },
    bittermalice: { ...FRONT, reason: 'Hex is the tile in front' },
    strangesteam: { ...FRONT, reason: 'Smog and Clear Smog are the tile in front' },
    scorchingsands: { ...FRONT_CUTS_CORNERS, reason: 'Mud Shot, Mud Bomb and Sand Attack' },
    appleacid: { ...FRONT_CUTS_CORNERS, reason: 'Acid and Acid Spray' },
    luminacrash: { ...AROUND, reason: 'Luster Purge, also a Psychic light that lowers Special Defense' },

    // D: helps whoever it hits, and the rules aimed it at an enemy.
    decorate: { ...TEAMMATE_IN_FRONT, reason: 'It raises the Attack and Special Attack of whoever it hits; Coaching, Helping Hand and Aromatic Mist go to teammates' },
    purify: { ...TEAMMATE_IN_FRONT, reason: 'It cures whoever it hits; Floral Healing goes to the teammate in front' },

    // Owner, 2026-12-30 (w524): the later games' reach, over the Explorers row.
    hypervoice: { ...AROUND, reason: 'Gates to Infinity and Super Mystery Dungeon: all 8 tiles around the user. Explorers and Rescue Team: tile in front' },

    // Owner, 2026-12-31: the same case as Hyper Voice.
    snore: { ...AROUND, reason: 'Super Mystery Dungeon: all 8 tiles around the user, a sound attack as Hyper Voice. Explorers and Rescue Team: tile in front' },
    eruption: { ...AROUND, reason: 'Super Mystery Dungeon: all 8 tiles around the user, as its twin, Water Spout. Explorers and Rescue Team: tile in front' },

    // Owner, 2026-12-31: what every game that has the move does.
    forestscurse: { ...FRONT, reason: 'Super Mystery Dungeon: the foe in front, not a teammate' },
    topsyturvy: { ...ANYONE_IN_FRONT, reason: 'Super Mystery Dungeon: anyone in front, a teammate too' },
    babydolleyes: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front, no corners' },
    clearsmog: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    drainingkiss: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front, no corners' },
    finalgambit: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    hex: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    iciclecrash: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    infestation: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front, no corners' },
    leaftornado: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    playnice: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front, no corners' },
    quash: { ...FRONT, reason: 'Super Mystery Dungeon: tile in front, no corners' },
    smackdown: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    storedpower: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
    tearfullook: { ...FRONT, reason: 'Rescue Team DX: tile in front, no corners' },
    venoshock: { ...FRONT, reason: 'Gates to Infinity and Super Mystery Dungeon: tile in front, no corners' },
};

/** The chosen range of a dex move id, if it has one. */
export function getChosenMoveRange(id: string): ChosenMoveRange | undefined {
    return Object.hasOwn(CHOSEN_MOVE_RANGES, id) ? CHOSEN_MOVE_RANGES[id] : undefined;
}
