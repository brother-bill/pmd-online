/**
 * What Bulbapedia's Mystery Dungeon pages say about moves the audit
 * (`audit-move-mechanics.ts`) flagged as unchecked: damaging moves in no
 * doc-83 category whose mainline effect no turn-system file names, so the
 * dungeon plays them as plain damage. Each row was read off the move's
 * Bulbapedia page ("In the Mystery Dungeon series", the Explorers row) and
 * cites it. A move no Mystery Dungeon game has is read off the same page's
 * main-series Effect section, which is what doc 83 gives a move EoS never had
 * with no later Mystery Dungeon reading. Keyed by dex id.
 *
 * Below it, the tracking the audit's `## Open items` is written from
 * (`AUDIT_TRACKING`, `CATEGORY_TICKETS`): the ticket, or the reason for none,
 * of each candidate the audit lists under `## Needs a decision`, and of each
 * category ticket that owns a difference.
 */

/** The category ticket under #5461 that owns a gap (doc 83 §3's rule files), or none of them. */
export type ReferenceOwner =
    | 'multi-hit'
    | 'fixed-damage'
    | 'range'
    | 'recoil-drain'
    | 'deferred'
    | 'trapping'
    | 'stat-stages'
    | 'status-chance'
    | 'protection'
    | 'counter'
    | 'self-ko'
    | 'none';

export interface MdReference {
    /** What the Explorers row says the move does, in brief. */
    readonly explorers: string;
    /** Whether the game's current behavior differs from it. */
    readonly differs: boolean;
    /** The gap, said as the audit table says it. */
    readonly gap: string;
    readonly owner: ReferenceOwner;
    /** The file a fix starts in. */
    readonly file: string;
    /** The page read. */
    readonly source: string;
}

const BP = 'https://bulbapedia.bulbagarden.net/wiki/';
const RESOLVER = 'src/app/features/dungeon/lib/turn-system/combat-resolver.ts';
const MOVE_SUPPORT = 'src/app/features/dungeon/lib/turn-system/move-support.ts';
const MOVE_POWER = 'src/app/shared/lib/pokemon-data/pmd-move-power.ts';
const FLOOR_RULES = 'src/app/features/dungeon/lib/turn-system/floor-conditions.ts';
const ABILITY_ENGINE = 'src/app/features/dungeon/lib/turn-system/ability-engine.ts';

/**
 * Read 2026-12-05 through the wiki's API (`action=parse&prop=wikitext`),
 * the "Pokémon Mystery Dungeon series" section of each page. A move EoS
 * never had is read off its Gates to Infinity, Super Mystery Dungeon or
 * Rescue Team DX rows, whichever Mystery Dungeon data there is for it.
 */
export const MD_REFERENCE: Readonly<Record<string, MdReference>> = {
    acrobatics: {
        explorers: 'Super Mystery Dungeon: double damage when the user holds no item (Gates to Infinity: +50%).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Acrobatics_(move)`,
    },
    hex: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: 50% more damage on a target with a bad status condition.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Hex_(move)`,
    },
    venoshock: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: double damage on a poisoned target.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Venoshock_(move)`,
    },
    stompingtantrum: {
        explorers: 'Rescue Team DX: more damage when the user\'s last move failed.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/move-outcome.ts',
        source: `${BP}Stomping_Tantrum_(move)`,
    },
    dragontail: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Dragon_Tail_(move)`,
    },
    circlethrow: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Circle_Throw_(move)`,
    },
    voltswitch: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the user swaps places with a teammate right behind it.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Volt_Switch_(move)`,
    },
    retaliate: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Pokémon that knows it gets its Attack sharply raised when a teammate faints.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/retaliate.ts',
        source: `${BP}Retaliate_(move)`,
    },
    clearsmog: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, and the enemy\'s stat changes are reset. Here: a target the hit leaves standing goes back to neutral stages, as Haze resets each body (`stageRider` `reset-target`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Clear_Smog_(move)`,
    },
    fellstinger: {
        explorers: 'Super Mystery Dungeon: when it makes its target faint, the user\'s Attack rises two stages. Here: +2 Attack steps on a knockout, doc 83 §4.9\'s count for a lone stat (`stageRider` `knockout-boost`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Fell_Stinger_(move)`,
    },
    smackdown: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Flying or levitating enemy is left Grounded, so Ground moves hit it. Here: the dex\'s `smackdown` volatile maps to `grounded` on every landed hit of a body that flies or floats (Thousand Arrows lays the same), and Levitate, a Flying type\'s Ground resistance and Magnet Rise stop no Ground move while it holds.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/dex-status.ts',
        source: `${BP}Smack_Down_(move)`,
    },
    throatchop: {
        explorers: 'Rescue Team DX: damage, and the Throat Chop status stops the target using sound-based moves. Here: a landed hit lays `throatChop` (`FIXED_STATUS_EFFECTS`), and its holder cannot use a move the dex flags as sound for 2 turns.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Throat_Chop_(move)`,
    },
    chipaway: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: ignores the target\'s Defense and evasion stages.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Chip_Away_(move)`,
    },
    sacredsword: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: ignores the target\'s Defense and evasion stages.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Sacred_Sword_(move)`,
    },
    psyshock: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage from the target\'s Defense, not its Sp. Def.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Psyshock_(move)`,
    },

    // ─── The audit's 31 unchecked moves (#6320) ───
    // Read 2026-12-13 off the Wayback Machine's 2026 snapshots of each page
    // (Bulbapedia's own server answered with a Cloudflare challenge, as it
    // did for doc 06's TM check). Only Stored Power has a Mystery Dungeon
    // section; every other move here is in no Mystery Dungeon game, so its
    // row is the main series' Effect section held to doc 83's rules (§3.4:
    // the nearest EoS sibling's rule shape; §4.2: a condition on the order
    // of moves within a turn has no dungeon meaning unless a speed reading
    // gives it one). Jaw Lock's snapshot did not load (HTTP 403 twice); its
    // row is the dex's description, which is the page's first sentence. A
    // move fixed in this pass reads `same` and names the file its rule is in.
    astralbarrage: {
        explorers: 'No Mystery Dungeon game. Main series: damage to every adjacent foe and nothing else, which is plain damage at the range the classifier gives a spread.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Astral_Barrage_(move)`,
    },
    bloodmoon: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the user cannot select it twice in a row unless it failed. Here: the slot is shut while it is the user\'s last move and that use did not fail (the dex\'s `cantusetwice`, rule `repeatLockout`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/deferred.ts',
        source: `${BP}Blood_Moon_(move)`,
    },
    boltbeak: {
        explorers: 'No Mystery Dungeon game. Main series: double power when the user attacks before the target. Here: ×2 when the user\'s travel speed is above the target\'s, Electro Ball\'s dungeon reading of speed (rule `moves-first`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Bolt_Beak_(move)`,
    },
    coreenforcer: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the target\'s Ability is suppressed if it already moved that turn (Gastro Acid\'s state). Here: a landed hit lays `gastroAcid` on a target that has used a move or the regular attack this round (field `movedTargetStatus`, the turn engine\'s `hasActedThisTurn`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Core_Enforcer_(move)`,
    },
    doubleshock: {
        explorers: 'No Mystery Dungeon game. Main series: fails unless the user is Electric-type; on use the user loses its Electric type (typeless if it was pure Electric) until it leaves the field. Here: the same, until the floor ends (field `typeCost`, the state `discharged`; doc 98).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/self-ko.ts',
        source: `${BP}Double_Shock_(move)`,
    },
    dragonenergy: {
        explorers: 'No Mystery Dungeon game. Main series: Eruption\'s formula (150 × HP ÷ max HP) on every adjacent foe. Here: Eruption\'s EoS falloff on the user\'s HP (rule `user-hp-falloff`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Dragon_Energy_(move)`,
    },
    expandingforce: {
        explorers: 'No Mystery Dungeon game. Main series: on Psychic Terrain under a grounded user, ×1.5 power (with the terrain\'s own boost) and it hits both foes. Here: the ×1.5 (`floorConditionDamageScale`), and on Psychic Terrain under a grounded user it reaches every foe in the room (`floorMoveReach`, doc 83 §3.13, #7114).',
        differs: false,
        gap: '',
        owner: 'range',
        file: FLOOR_RULES,
        source: `${BP}Expanding_Force_(move)`,
    },
    fishiousrend: {
        explorers: 'No Mystery Dungeon game. Main series: double power when the user attacks before the target. Here: Bolt Beak\'s rule (`moves-first`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Fishious_Rend_(move)`,
    },
    gigatonhammer: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the user cannot select it twice in a row unless it failed. Here: the slot is shut while it is the user\'s last move and that use did not fail (the dex\'s `cantusetwice`, rule `repeatLockout`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/deferred.ts',
        source: `${BP}Gigaton_Hammer_(move)`,
    },
    glaciallance: {
        explorers: 'No Mystery Dungeon game. Main series: damage to every adjacent foe and nothing else, which is plain damage at the range the classifier gives a spread.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Glacial_Lance_(move)`,
    },
    glaiverush: {
        explorers: 'No Mystery Dungeon game. Main series: damage, then the user is Wide Open until its next move: every move against it hits and deals double damage. Here: a landed hit lays `wideOpen` on the user (the dex\'s `self.volatileStatus`, field `selfStatus`), every strike on it skips the accuracy roll and deals double, and the state ends as the user\'s next turn starts.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Glaive_Rush_(move)`,
    },
    icespinner: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and any terrain on the field ends. Here: the terrain ends on the cast-level floor path the terrain moves lay it on (`checkFloorConditionMove`), so a miss ends it too.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
        source: `${BP}Ice_Spinner_(move)`,
    },
    ivycudgel: {
        explorers: 'No Mystery Dungeon game. Main series: high critical-hit ratio; Grass-type in the Teal Mask, the other masks retype it. Every Ogerpon here is the Teal Mask (the boss spawns as species 1017, and no mask is an item), so plain Grass damage with the ratio the crit roll reads is the move.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Ivy_Cudgel_(move)`,
    },
    jawlock: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and neither the user nor the target can switch out or flee. Here: Anchor Shot\'s Shadow Hold on the target at doc 83 §4.1\'s capped chance; the user is not held, as this game\'s Wrap does not hold its user.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/trapping.ts',
        source: `${BP}Jaw_Lock_(move)`,
    },
    moongeistbeam: {
        explorers: 'No Mystery Dungeon game. Main series: damage, ignoring the target\'s ignorable Abilities. Here: the dungeon\'s Mold Breaker path (`withAbilitiesSuppressed`, `moveIgnoresAbilities`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: ABILITY_ENGINE,
        source: `${BP}Moongeist_Beam_(move)`,
    },
    multiattack: {
        explorers: 'No Mystery Dungeon game. Main series: Normal-type unless the user holds a Memory. This game has no Memory items, so it is always the plain Normal hit.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Multi-Attack_(move)`,
    },
    orderup: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and a stat rise only when a Tatsugiri is in the user\'s mouth through Commander. This game has no Commander, so it is plain damage.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Order_Up_(move)`,
    },
    overdrive: {
        explorers: 'No Mystery Dungeon game. Main series: damage to every foe and nothing else (a sound move), which is plain damage at the range the classifier gives a spread.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Overdrive_(move)`,
    },
    photongeyser: {
        explorers: 'No Mystery Dungeon game. Main series: physical when the user\'s Attack is above its Sp. Atk, and it ignores the target\'s Abilities. Here: the Mold Breaker path for the Abilities, and @smogon/calc\'s own Photon Geyser case picks the category off the user\'s stats (the base Necrozma here, the only holder, is special).',
        differs: false,
        gap: '',
        owner: 'none',
        file: ABILITY_ENGINE,
        source: `${BP}Photon_Geyser_(move)`,
    },
    plasmafists: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and Normal moves are Electric for the rest of that turn. A dungeon turn has no rest of the turn to carry it (doc 83 §4.2), and the user\'s own hit is already Electric, so plain damage is the move.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Plasma_Fists_(move)`,
    },
    powertrip: {
        explorers: 'No Mystery Dungeon game. Main series: Stored Power\'s rule in Dark, +20 power per raised stage. Here: Stored Power\'s rule (`raised-user`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Power_Trip_(move)`,
    },
    psychicfangs: {
        explorers: 'No Mystery Dungeon game. Main series: Brick Break\'s rule, removing Reflect, Light Screen and Aurora Veil from the target\'s side before the damage. Brick Break\'s Explorers row shatters the target\'s Reflect or Light Screen. Here: Brick Break\'s rule (`breaksScreens`, move-rules/protection.ts); the dungeon has no Aurora Veil.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/protection.ts',
        source: `${BP}Psychic_Fangs_(move)`,
    },
    ragingfury: {
        explorers: 'No Mystery Dungeon game. Main series: Outrage\'s rule (the user rampages 2 to 3 turns, then is confused). Outrage\'s Explorers row is 2 to 5 strikes in one use, then the user is confused, and here Raging Fury takes that rule (`RAMPAGE_NON_EOS`), each strike a share of its power (`rampageStrikePower`).',
        differs: false,
        gap: '',
        owner: 'multi-hit',
        file: 'src/app/shared/lib/pokemon-data/move-rules/multi-hit.ts',
        source: `${BP}Raging_Fury_(move)`,
    },
    revelationdance: {
        explorers: 'No Mystery Dungeon game. Main series: its type is the user\'s primary type. Here: rule `user-type`, read by the damage and by every type-keyed reaction.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Revelation_Dance_(move)`,
    },
    shelltrap: {
        explorers: 'No Mystery Dungeon game. Main series: the user sets a trap; if a foe\'s physical move hits it that turn, it blasts every adjacent foe, and otherwise it fails.',
        differs: false,
        gap: '',
        owner: 'counter',
        file: 'src/app/shared/lib/pokemon-data/move-rules/counter.ts',
        source: `${BP}Shell_Trap_(move)`,
    },
    spectralthief: {
        explorers: 'No Mystery Dungeon game. Main series: before the damage, the user takes every raised stage the target has, and the target\'s go to neutral. Here: the same, once the strike passes the accuracy roll, travel speed left out (`stageRider` `steal-raised`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Spectral_Thief_(move)`,
    },
    storedpower: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: more power for every increased stat stage the user has. Here: the main series\' +20 a raised stage on the dex\'s 20, each stat counted to +6 and travel speed left out (rule `raised-user`). Before this, the calc was built with no stages and it was always 20.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Stored_Power_(move)`,
    },
    sunsteelstrike: {
        explorers: 'No Mystery Dungeon game. Main series: damage, ignoring the target\'s ignorable Abilities. Here: the dungeon\'s Mold Breaker path (`withAbilitiesSuppressed`, `moveIgnoresAbilities`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: ABILITY_ENGINE,
        source: `${BP}Sunsteel_Strike_(move)`,
    },
    syrupbomb: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the target\'s Speed falls a stage at the end of each of the next three turns. Here: one speed level down on every hit, which wears off on its own timed clock (`DEX_VOLATILE_STAGES`, doc 83 §4.9).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Syrup_Bomb_(move)`,
    },
    terastarstorm: {
        explorers: 'No Mystery Dungeon game. Main series: Stellar-type and a spread only for Terastallized Terapagos-Stellar; otherwise a single-target Normal hit. This game has no Terastal and its Terapagos is the Normal Form, so plain damage is the move.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Tera_Starstorm_(move)`,
    },
    terrainpulse: {
        explorers: 'No Mystery Dungeon game. Main series: on any terrain under a grounded user, double power and the terrain\'s type (Electric, Grass, Fairy, Psychic), with the terrain\'s own boost on top. Here: the same, from the floor\'s terrain (`floorMoveType`, `floorConditionDamageScale`).',
        differs: false,
        gap: '',
        owner: 'none',
        file: FLOOR_RULES,
        source: `${BP}Terrain_Pulse_(move)`,
    },

    // ─── Doc 06 §3.11's eleven held Scarlet and Violet TMs ───
    // Read 2026-12-13 off the Wayback Machine's December 2026 snapshots of
    // each page (Bulbapedia's own API answered this job's requests with a
    // Cloudflare challenge). Only the Pledges have a Mystery Dungeon section;
    // the other eight are in no Mystery Dungeon game, so each row is the
    // main series' Effect section held to doc 83's rules. A row that reads
    // `same` is a move doc 06 §3.11's rule sells; a `differs` row stays off
    // `TM_LIST` until its owner's fix lands. Alluring Voice and Burning
    // Jealousy read `same` since their status on a raised target (#7114).
    alluringvoice: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the target is confused if its stats rose earlier that turn. Here: confusion on a target whose stats rose this turn (`whenStatsRose`, the turn engine\'s `statsRoseThisTurn`, #7114), at §4.1\'s cap for a move EoS never had; a sound move, so the around-1 burst.',
        differs: false,
        gap: '',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Alluring_Voice_(move)`,
    },
    burningjealousy: {
        explorers: 'No Mystery Dungeon game. Main series: damage to every adjacent foe, and a foe whose stats rose earlier that turn is burned. Here: the around-1 burst at every foe, and a burn on each whose stats rose this turn (`whenStatsRose`, the turn engine\'s `statsRoseThisTurn`, #7114), at the dex\'s 100%.',
        differs: false,
        gap: '',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Burning_Jealousy_(move)`,
    },
    firepledge: {
        explorers: 'Super Mystery Dungeon: damage; with Water or Grass Pledge in an Alliance, a rainbow or a sea of fire. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Fire_Pledge_(move)`,
    },
    grasspledge: {
        explorers: 'Super Mystery Dungeon: damage; with Water or Fire Pledge in an Alliance, a swamp or a sea of fire. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Grass_Pledge_(move)`,
    },
    waterpledge: {
        explorers: 'Super Mystery Dungeon: damage; with Fire or Grass Pledge in an Alliance, a rainbow or a swamp. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Water_Pledge_(move)`,
    },
    flipturn: {
        explorers: 'No Mystery Dungeon game. Main series: damage, then the user switches out, as Volt Switch does; here it takes Volt Switch\'s dungeon shape (trade places with the teammate right behind).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/teammate-swap.ts',
        source: `${BP}Flip_Turn_(move)`,
    },
    grassyglide: {
        explorers: 'No Mystery Dungeon game. Main series: damage, with +1 priority while a grounded user stands on Grassy Terrain. Here: a front-1 hit, and on Grassy Terrain under a grounded user the front-2 dash §4.2 makes of +1 priority (`floorMoveReach`, doc 83 §3.13, #7114).',
        differs: false,
        gap: '',
        owner: 'range',
        file: FLOOR_RULES,
        source: `${BP}Grassy_Glide_(move)`,
    },
    poltergeist: {
        explorers: 'No Mystery Dungeon game. Main series: damage only when the target holds an item; against an empty hand it fails.',
        differs: true,
        gap: 'plain damage: hits a target that holds no item',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Poltergeist_(move)`,
    },
    supercellslam: {
        explorers: 'No Mystery Dungeon game. Main series: damage; a miss hurts the user by half its max HP. Doc 83 §4.8 gives it EoS\'s Jump Kick shape instead: half the damage the miss would have dealt (#6485).',
        differs: false,
        gap: '',
        owner: 'recoil-drain',
        file: 'src/app/shared/lib/pokemon-data/move-rules/recoil-drain.ts',
        source: `${BP}Supercell_Slam_(move)`,
    },
    temperflare: {
        explorers: 'No Mystery Dungeon game. Main series: double power when the user\'s last move failed, Stomping Tantrum\'s rule, which it takes here.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/move-outcome.ts',
        source: `${BP}Temper_Flare_(move)`,
    },
    terablast: {
        explorers: 'No Mystery Dungeon game. Main series: damage; only a Terastallized user changes its type or category, and this game has no Terastal.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Tera_Blast_(move)`,
    },
    // Read 2026-12-16, the same way, when the dungeon's modern level-up
    // learnsets (#6785) put these three in an enemy kit: Hawlucha, Primeape
    // and Tauros now spawn knowing them. Each was measured through the
    // shipped `calculatePMDDamage` against a same-power move of its type.
    // The two type rules below were fixed on 2026-12-16: the damage path reads
    // each slot under the move's own rule, through the dungeon chart
    // (`moveSlotFactor` in pmd-damage.ts, `pmd-damage-move-type-rules.spec.ts`).
    flyingpress: {
        explorers: 'Super Mystery Dungeon: a Fighting and Flying move that damages the enemy in front; both types count against the target. Main series: Flying\'s effectiveness is multiplied into Fighting\'s, while STAB, plates and berries read Fighting alone.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Flying_Press_(move)`,
    },
    // Not one the audit flagged: Freeze-Dry sits in the status category, so
    // the audit read it as checked. Measuring Flying Press found the same
    // seam under it (2026-12-16).
    freezedry: {
        explorers: 'Super Mystery Dungeon and Rescue Team DX: damage, super effective against Water types, and it may freeze the target. Main series: always ×2 into a Water type.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Freeze-Dry_(move)`,
    },
    ragefist: {
        explorers: 'No Mystery Dungeon game. Main series: 50 power, plus 50 for each time a damaging move hit the user during the battle, up to 350 after six hits (a confused self-hit and a hit on its substitute do not count). Here: the battle is the floor (doc 83 §4.2\'s conversion), so +50 for each hit the user has taken on this floor, up to 350 (rule `hits-taken`, `EntityStats.hitsTaken`); the stairs and a new spar game clear the count.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_POWER,
        source: `${BP}Rage_Fist_(move)`,
    },
    ragingbull: {
        explorers: 'No Mystery Dungeon game. Main series: Brick Break\'s rule, removing Reflect, Light Screen and Aurora Veil from the target\'s side before the damage; a Paldean Tauros makes it Fighting, Fire or Water by its breed, any other user Normal. Only the plain Tauros spawns here, so Normal is right. Here: Brick Break\'s rule (`breaksScreens`, move-rules/protection.ts); the dungeon has no Aurora Veil.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/protection.ts',
        source: `${BP}Raging_Bull_(move)`,
    },
};

// ─── Tracking ──────────────────────────────────────────────────────────────

/**
 * How one piece of the audit's undone work is tracked: the ticket that holds
 * it (`#1234`, or another repository's `api-time#620`), or `none` with the
 * reason it needs no ticket. It becomes the opening of the doc's Open items
 * bullet (docs/design/README.md, "Open items"; `pnpm run lint:doc-followups`).
 */
export type Tracking = { readonly ticket: string } | { readonly none: string };

/** The `AUDIT_TRACKING` key of the row for every unchecked move without a row of its own. */
export const UNCHECKED_GROUP = 'unchecked-group';

/**
 * The tracking of each Needs a decision candidate the audit emits: a
 * priority move not yet checked against Bulbapedia, or a difference no
 * category ticket under #5461 owns. Keyed by dex id, or `UNCHECKED_GROUP`
 * for every unchecked move without a row of its own. A candidate with no row
 * renders an Open items bullet with no ticket, which `lint:doc-followups`
 * fails, so a new candidate cannot land untracked.
 */
export const AUDIT_TRACKING: Readonly<Record<string, Tracking>> = {
    /** #6320 checked the 31 moves the audit first listed; a move that turns up unchecked later is tracked here again. */
    [UNCHECKED_GROUP]: { ticket: '#6320' },
};

/**
 * The category ticket under #5461 that owns each category's differences
 * (doc 83 §7). The children were filed without numbers of their own in this
 * repository: every category commit cites the parent ("Stat moves: … (#5461)",
 * "(#5461, deferred)"), and the owner confirmed on 2026-12-12 that there are
 * no separate child tickets, so each row cites #5461. A category with no row renders its Open items bullet with no ticket.
 * The status row cites #7114 since 2026-12-19: that ticket fixes the move
 * gaps doc 83a lists for the status category (Throat Chop's, Glaive Rush's,
 * Smack Down's and Core Enforcer's among them), and owns any that turns up.
 */
export const CATEGORY_TICKETS: Readonly<Partial<Record<Exclude<ReferenceOwner, 'none'>, Tracking>>> = {
    'multi-hit': { ticket: '#5461' },
    'fixed-damage': { ticket: '#5461' },
    range: { ticket: '#5461' },
    'recoil-drain': { ticket: '#5461' },
    deferred: { ticket: '#5461' },
    trapping: { ticket: '#5461' },
    'stat-stages': { ticket: '#5461' },
    // #7114 closed the status category's gaps on the priority list.
    'status-chance': { ticket: '#7114' },
    protection: { ticket: '#5461' },
    counter: { ticket: '#5461' },
    'self-ko': { ticket: '#5461' },
};
