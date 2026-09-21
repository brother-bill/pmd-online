// Status effect system
export interface StatusEffect {
    type: string; // sleep, confusion, etc
    duration: number;
    onTurnStart?: () => void;
    onTurnEnd?: () => void;
    onMove?: () => void;
}

export interface PokemonStats {
    hp: number;
    maxHp: number;
    atk: number;
    spAtk: number;
    def: number;
    spDef: number;
    level: number;
}

export interface PokemonMove {
    id: string;
    pp: number;
    maxPp: number;
    ginseng: number;
}

export interface Player {
    teamName: string;

    pokemon: PlayerPokemon[];
    leaderIndex: number;

    money: number;
    inventory: string[];
    storage: string[];

    // quests: any; // active quests
    storyFlags: Record<string, boolean>;
    unlockedDungeons: string[];

    guildXP: number;
    rank: string;
}

interface PlayerPokemon {
    exp: number;
    created: number;
    pokemon: BasePokemon;
}

interface BasePokemon {
    id: number;
    species: string; // gender + species type
    shiny: boolean;
    stats: PokemonStats;
    moves: PokemonMove[];
    iq: number;
    iqSkills: string[];
}

export interface DungeonPokemon extends BasePokemon {
    belly: number;
    isTeamMember: boolean;
    isTeamLeader: boolean;
    statModifiers: {
        stages: {
            atk: number;
            spAtk: number;
            def: number;
            spDef: number;
            accuracy: number;
            evasion: number;
            speed: number;
            stockpile: number;
        };
        multipliers: {
            atk: number;
            spAtk: number;
            def: number;
            spDef: number;
        };
    };
    hiddenPowerType: string;
    hiddenPowerBasePower: number;
    /**
     * NOT the live model. `DungeonPokemon` and `createDefaultPokemonData`
     * below have no callers — the game's fighting entity is `DungeonEntity`
     * (`shared/lib/dungeon/turn-system/entity-types.ts`), which carries
     * `heldItem` + `heldItemSticky`, and the saved one is `PmdRosterEntry`.
     * Doc 30 §1.4 used to point HERE for "sticky held items are missing";
     * they shipped on the real types in G5b (2026-09-21), and this `sticky`
     * is still a hard-coded `false` only because nothing reads it.
     */
    heldItem: {
        id: string;
        sticky: boolean;
    };
    exclusiveItems: {
        effects: string[];
        statBoosts: {
            atk: number;
            spAtk: number;
            def: number;
            spDef: number;
        };
    };
    statuses: string[];
    // Optional type overrides from damage-eos
    type1?: string;
    type2?: string;
    ability1?: string;
    ability2?: string;
}

// Constants for Pokemon configurations
export const MAX_MOVES = 4;
export const MAX_LEVEL = 100;
export const MAX_BELLY = 100;
export const BASE_IQ = 0;

// Default stat modifiers
export const DEFAULT_STAT_STAGE = 10;
export const DEFAULT_STAT_MULTIPLIER = 1.0;

export const DEFAULT_STAT_MODIFIERS = {
    stages: {
        atk: DEFAULT_STAT_STAGE,
        spAtk: DEFAULT_STAT_STAGE,
        def: DEFAULT_STAT_STAGE,
        spDef: DEFAULT_STAT_STAGE,
        accuracy: DEFAULT_STAT_STAGE,
        evasion: DEFAULT_STAT_STAGE,
        speed: 1,
        stockpile: 0,
    },
    multipliers: {
        atk: DEFAULT_STAT_MULTIPLIER,
        spAtk: DEFAULT_STAT_MULTIPLIER,
        def: DEFAULT_STAT_MULTIPLIER,
        spDef: DEFAULT_STAT_MULTIPLIER,
    },
};

export const POKEMON_TYPES = [
    'None',
    'Normal',
    'Fire',
    'Water',
    'Grass',
    'Electric',
    'Ice',
    'Fighting',
    'Poison',
    'Ground',
    'Flying',
    'Psychic',
    'Bug',
    'Rock',
    'Ghost',
    'Dragon',
    'Dark',
    'Steel',
];

export const WEATHER_TYPES = [
    'Clear',
    'Sunny',
    'Sandstorm',
    'Cloudy',
    'Rain',
    'Hail',
    'Fog',
    'Snow',
];

// todo only damage relevant ones supported by damage-eos. Add more
export const POKEMON_IQ_SKILLS = [
    'Type-Advantage Master',
    'Sure-Hit Attacker',
    'Quick Dodger',
    'Sharpshooter',
    'Aggressor',
    'Defender',
    'Power Pitcher',
    'Concentrator',
    'Counter Basher',
    'Cheerleader',
    'Erratic Player',
    'Practice Swinger',
    'Clutch Performer',
    'Critical Dodger',
];

export const POKEMON_ABILITIES = [
    'Unknown',
    'Thick Fat',
    'Intimidate',
    'Battle Armor',
    'Torrent',
    'Guts',
    'Shell Armor',
    'Overgrow',
    'Sand Veil',
    'Huge Power',
    'Volt Absorb',
    'Water Absorb',
    'Hustle',
    'LightningRod',
    'CompoundEyes',
    'Marvel Scale',
    'Wonder Guard',
    'Levitate',
    'Plus',
    'Soundproof',
    'Minus',
    'Swarm',
    'Blaze',
    'Flash Fire',
    'Pure Power',
    'Anger Point',
    'Tinted Lens',
    'Mold Breaker',
    'Dry Skin',
    'Scrappy',
    'Super Luck',
    'Solar Power',
    'Reckless',
    'Sniper',
    'Heatproof',
    'Download',
    'Tangled Feet',
    'Adaptability',
    'Technician',
    'Iron Fist',
    'Motor Drive',
    'Unaware',
    'Rivalry',
    'No Guard',
    'Normalize',
    'Solid Rock',
    'Filter',
    'Klutz',
    'Flower Gift',
    'Snow Cloak',
    'Forewarn',
    'Storm Drain',
];

//todo statuses, held items, exclusive items, etc
// Helper functions todo ignore
export function createDefaultPokemonData(
    id: number,
    species: string,
    isTeamMember = false,
    isTeamLeader = false,
): DungeonPokemon {
    return {
        id,
        species,
        isTeamMember,
        isTeamLeader,
        stats: {
            hp: 100,
            maxHp: 100,
            atk: 10,
            spAtk: 10,
            def: 10,
            spDef: 10,
            level: 1,
        },
        shiny: false,
        moves: [],
        statModifiers: DEFAULT_STAT_MODIFIERS,
        iq: BASE_IQ,
        iqSkills: [],
        belly: MAX_BELLY,
        hiddenPowerType: 'normal',
        hiddenPowerBasePower: 0,
        heldItem: {
            id: 'nothing',
            sticky: false,
        },
        exclusiveItems: {
            effects: [],
            statBoosts: {
                atk: 0,
                spAtk: 0,
                def: 0,
                spDef: 0,
            },
        },
        statuses: [],
    };
}
