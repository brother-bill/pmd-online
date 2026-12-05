/**
 * What Bulbapedia's Mystery Dungeon pages say about moves the audit
 * (`audit-move-mechanics.ts`) flagged as unchecked: damaging moves in no
 * doc-83 category whose mainline effect no turn-system file names, so the
 * dungeon plays them as plain damage. Each row was read off the move's
 * Bulbapedia page ("In the Mystery Dungeon series", the Explorers row) and
 * cites it. Keyed by dex id.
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
const STRIKE_INPUTS = 'src/app/features/dungeon/lib/turn-system/strike-inputs.ts';
const MOVE_SUPPORT = 'src/app/features/dungeon/lib/turn-system/move-support.ts';

/**
 * Read 2026-12-05 through the wiki's API (`action=parse&prop=wikitext`),
 * the "Pokémon Mystery Dungeon series" section of each page. A move EoS
 * never had is read off its Gates to Infinity, Super Mystery Dungeon or
 * Rescue Team DX rows, whichever Mystery Dungeon data there is for it.
 */
export const MD_REFERENCE: Readonly<Record<string, MdReference>> = {
    acrobatics: {
        explorers: 'Super Mystery Dungeon: double damage when the user holds no item (Gates to Infinity: +50%).',
        differs: true,
        gap: 'always doubled: the held item never reaches the calc, so a holder hits as hard as an empty hand',
        owner: 'none',
        file: STRIKE_INPUTS,
        source: `${BP}Acrobatics_(move)`,
    },
    hex: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: 50% more damage on a target with a bad status condition.',
        differs: true,
        gap: 'flat power: no dungeon status reaches the calc, so a statused target takes no extra damage',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Hex_(move)`,
    },
    venoshock: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: double damage on a poisoned target.',
        differs: true,
        gap: 'flat power: poison never reaches the calc, so a poisoned target takes no extra damage',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Venoshock_(move)`,
    },
    stompingtantrum: {
        explorers: 'Rescue Team DX: more damage when the user\'s last move failed.',
        differs: true,
        gap: 'flat power: nothing records whether the user\'s last move failed',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Stomping_Tantrum_(move)`,
    },
    dragontail: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: true,
        gap: 'plain damage: no blow-away (`BLOW_AWAY_MOVES` holds Roar and Whirlwind only)',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Dragon_Tail_(move)`,
    },
    circlethrow: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: true,
        gap: 'plain damage: no blow-away (`BLOW_AWAY_MOVES` holds Roar and Whirlwind only)',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Circle_Throw_(move)`,
    },
    voltswitch: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the user swaps places with a teammate right behind it.',
        differs: true,
        gap: 'plain damage: no swap with the teammate behind',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Volt_Switch_(move)`,
    },
    retaliate: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Pokémon that knows it gets its Attack sharply raised when a teammate faints.',
        differs: true,
        gap: 'plain damage: no Attack rise when a teammate faints',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Retaliate_(move)`,
    },
    clearsmog: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, and the enemy\'s stat changes are reset.',
        differs: true,
        gap: 'plain damage: the target\'s stages are not reset',
        owner: 'stat-stages',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Clear_Smog_(move)`,
    },
    fellstinger: {
        explorers: 'Super Mystery Dungeon: when it makes its target faint, the user\'s Attack rises two stages.',
        differs: true,
        gap: 'plain damage: no Attack rise on a knockout',
        owner: 'stat-stages',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Fell_Stinger_(move)`,
    },
    smackdown: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Flying or levitating enemy is left Grounded, so Ground moves hit it.',
        differs: true,
        gap: 'plain damage: no Grounded status',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Smack_Down_(move)`,
    },
    throatchop: {
        explorers: 'Rescue Team DX: damage, and the Throat Chop status stops the target using sound-based moves.',
        differs: true,
        gap: 'plain damage: no Throat Chop status',
        owner: 'status-chance',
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
};
