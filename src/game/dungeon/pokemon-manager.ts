import {
    DungeonPokemon,
    PokemonMove,
    createDefaultPokemonData,
    MAX_MOVES,
} from './types/pokemon';

// todo fix all this
export class PokemonManager {
    private damageModule: any; // Type from damage-eos WASM
    private supportedMoves: Set<string>;
    private pokemonBaseStats: Map<string, any>; // Loaded from JSON files

    constructor(damageModule: any) {
        this.damageModule = damageModule;
        this.supportedMoves = new Set(
            this.damageModule
                .getMoves()
                .filter(
                    (move: string) =>
                        !this.damageModule.getMoveDetails(move, false)
                            .unsupported,
                ),
        );
        this.pokemonBaseStats = new Map();
    }

    async loadPokemonBaseStats(species: string): Promise<any> {
        if (this.pokemonBaseStats.has(species)) {
            return this.pokemonBaseStats.get(species);
        }

        try {
            // Load from JSON file (similar to your existing structure)
            const response = await fetch(`assets/pokemon/${species}.json`);
            const stats = await response.json();
            this.pokemonBaseStats.set(species, stats);
            return stats;
        } catch (err) {
            console.error(`Failed to load base stats for ${species}:`, err);
            return null;
        }
    }

    createPokemon(
        pokedexNumber: number,
        species: string,
        level: number = 1,
    ): DungeonPokemon {
        const pokemon = createDefaultPokemonData(pokedexNumber, species);
        pokemon.stats.level = level;

        // Get species details from damage-eos
        const details = this.damageModule.getSpeciesDetails(species);
        if (details) {
            pokemon.type1 = details.type1;
            pokemon.type2 = details.type2;
            pokemon.ability1 = details.ability1;
            pokemon.ability2 = details.ability2;
        }

        return pokemon;
    }

    async initializePokemonStats(pokemon: DungeonPokemon): Promise<void> {
        const baseStats = await this.loadPokemonBaseStats(pokemon.species);
        if (!baseStats || !baseStats[pokemon.stats.level - 1]) {
            console.error(
                `No base stats found for ${pokemon.species} at level ${pokemon.stats.level}`,
            );
            return;
        }

        const levelStats = baseStats[pokemon.stats.level - 1];
        pokemon.stats.hp = levelStats.hp;
        pokemon.stats.maxHp = levelStats.hp;
        pokemon.stats.atk = levelStats.atk;
        pokemon.stats.spAtk = levelStats.spa;
        pokemon.stats.def = levelStats.def;
        pokemon.stats.spDef = levelStats.spd;
    }

    addMove(pokemon: DungeonPokemon, moveId: string): boolean {
        // Validate move exists and is supported
        if (!this.supportedMoves.has(moveId)) {
            console.warn(`Move ${moveId} is not supported`);
            return false;
        }

        // Get move details from damage-eos
        const moveDetails = this.damageModule.getMoveDetails(moveId, false);
        if (!moveDetails) {
            return false;
        }

        // Check if pokemon already has max moves
        if (pokemon.moves.length >= MAX_MOVES) {
            console.warn(
                `Pokemon already has maximum number of moves (${MAX_MOVES})`,
            );
            return false;
        }

        const move: PokemonMove = {
            id: moveId,
            pp: moveDetails.pp,
            maxPp: moveDetails.pp,
            ginseng: 0,
        };

        pokemon.moves.push(move);
        return true;
    }

    calculateDamage(
        attacker: DungeonPokemon,
        defender: DungeonPokemon,
        moveId: string,
    ) {
        // Format data for damage-eos calculation
        const config = {
            move: {
                id: moveId,
                ginseng: 0,
                pp: 0,
                prior_successive_hits: 0,
                time_darkness: false,
            },
            attacker: {
                species: attacker.species,
                is_team_member: attacker.isTeamMember,
                is_team_leader: attacker.isTeamLeader,
                level: attacker.stats.level,
                hp: attacker.stats.hp,
                max_hp: attacker.stats.maxHp,
                atk: attacker.stats.atk,
                sp_atk: attacker.stats.spAtk,
                def: attacker.stats.def,
                sp_def: attacker.stats.spDef,
                stat_modifiers: attacker.statModifiers,
                iq: attacker.iq,
                iq_skills: attacker.iqSkills,
                belly: attacker.belly,
                hidden_power_type: attacker.hiddenPowerType,
                hidden_power_base_power: attacker.hiddenPowerBasePower,
                held_item: attacker.heldItem,
                exclusive_items: attacker.exclusiveItems,
                statuses: attacker.statuses,
            },
            defender: {
                species: defender.species,
                is_team_member: defender.isTeamMember,
                is_team_leader: defender.isTeamLeader,
                level: defender.stats.level,
                hp: defender.stats.hp,
                max_hp: defender.stats.maxHp,
                atk: defender.stats.atk,
                sp_atk: defender.stats.spAtk,
                def: defender.stats.def,
                sp_def: defender.stats.spDef,
                stat_modifiers: defender.statModifiers,
                iq: defender.iq,
                iq_skills: defender.iqSkills,
                belly: defender.belly,
                hidden_power_type: defender.hiddenPowerType,
                hidden_power_base_power: defender.hiddenPowerBasePower,
                held_item: defender.heldItem,
                exclusive_items: defender.exclusiveItems,
                statuses: defender.statuses,
            },
            dungeon: {
                weather: 'clear',
                mud_sport: false,
                water_sport: false,
                gravity: false,
                plus: { team: false, enemy: false },
                minus: { team: false, enemy: false },
                iq_disabled: false,
                fixed_room_id: 0,
                other_monsters: {
                    iq: [],
                    abilities: [],
                },
            },
            rng: {
                huge_pure_power: false,
                critical_hit: false,
            },
            misc: {
                version: 'NA',
            },
        };

        return this.damageModule.calcDamage(JSON.stringify(config));
    }
}
