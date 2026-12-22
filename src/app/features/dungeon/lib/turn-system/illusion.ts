/**
 * Illusion (#6486, part 19; pmd-ability-effects.ts, "One-hit shields and
 * disguises"): who a Zorua or a Zoroark appears as.
 *
 * A wild holder wears a species from its own floor's spawn table, picked on
 * a stream of its own off the floor's seed and its id (`wildIllusionGuise`),
 * as its moveset is (`wild-moveset.ts`). Every client of a party builds the
 * same body from the same seed, id and table, so every screen draws the
 * same guise without a word on the wire, and the gameplay stream never
 * moves. A holder on a player's team wears the last other member of its
 * team (`teamIllusionGuise`), set as a floor begins; a party member's leader
 * tells its teammates through presence `il`.
 *
 * The guise is `EntityStats.illusion`. It names the body in the log for the
 * other side and the other players (`who`, log-ref.ts) and draws it
 * (the spawner, the scene, a teammate's ghost); a player's own team is
 * always shown to that player as it is. A hit that takes HP off the holder
 * ends it (`CombatResolver`, `applyReplicatedHit`), on every copy of the
 * body, since every copy hears of the hit.
 *
 * The Hallucination omen (doc 95 §3) is this same guise on every wild body:
 * `wildIllusionGuise`'s `anySpecies`. Allies see through it, as they do
 * through a Zoroark's (`ally-move-scoring.ts` reads the real types).
 *
 * An impostor outlaw (#7152) wears one too, whatever its species
 * (`impostorGuise`).
 */
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { isKecleonShopEnemy } from '../../../../shared/config/shops/kecleon-shop.config';
import { eosAbilities, getPMDAbilityMechanics } from '../../../../shared/lib/pokemon-data';
import { mixSeed } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, IllusionGuise } from './entity-types';
import { entityName } from './log-ref';

/** Salts the guise stream apart from the moveset stream on the same seed and id. */
const ILLUSION_SALT = 0x1_11_05_10;

/** Salts the Hallucination omen's guises apart from Illusion's own (doc 95 §3.2). */
const HALLUCINATION_SALT = 0x4a11_0c19;

/** Salts an impostor outlaw's guise apart from both (#7152). */
const IMPOSTOR_SALT = 0x1a90_5702;

/** True when the ability `name` gives its holder a guise. */
function isIllusion(name: string): boolean {
    return getPMDAbilityMechanics(name).some(mechanic => mechanic.kind === 'illusion');
}

/** True when a body of `species` holds Illusion (either of its abilities, Explorers of Sky's rule). */
export function speciesHoldsIllusion(species: string): boolean {
    return eosAbilities(species).some(isIllusion);
}

/**
 * True when this body's abilities include Illusion, whatever Gastro Acid
 * says: its own two, or the one an ability swap left it holding for the
 * floor (`EntityStats.abilityOverride`, #6486 part 17), which replaces both.
 */
export function holdsIllusion(entity: Pick<DungeonEntity, 'stats'>): boolean {
    const { ability, secondAbility, abilityOverride } = entity.stats;
    const held = abilityOverride ? [abilityOverride] : [ability, secondAbility];
    return held.some(name => !!name && isIllusion(name));
}

/** One of `names`, evenly, on the body's own stream under `salt`. Undefined when there are none. */
function drawGuise(
    names: readonly string[],
    salt: number,
    floorSeed: number | undefined,
    enemyId: string,
): IllusionGuise | undefined {
    if (names.length === 0) return undefined;
    const rng = mulberry32(mixSeed(mixSeed(floorSeed ?? 0, salt), hashString(enemyId)));
    const name = names[Math.min(names.length - 1, Math.floor(rng() * names.length))];
    return { species: name, name };
}

/**
 * The guise a wild `species` wears on this floor: a species of the floor's
 * spawn table (`pool`, its entries' names) that holds no Illusion itself,
 * picked evenly on the body's own stream (`floorSeed`, `enemyId`). Undefined
 * for a species without Illusion, and for a table with nothing else in it.
 *
 * With `anySpecies` (the Hallucination omen, doc 95 §3), a body Illusion
 * gives no guise wears one too: any species of the table, its own included,
 * on a stream of its own. A Kecleon shopkeeper's id never does: nobody may
 * strike him by mistake.
 *
 * Draws nothing from the gameplay stream.
 */
export function wildIllusionGuise(
    species: string,
    pool: readonly { readonly name: string }[],
    floorSeed: number | undefined,
    enemyId: string,
    anySpecies = false,
): IllusionGuise | undefined {
    const names = [...new Set(pool.map(entry => entry.name))];
    if (speciesHoldsIllusion(species)) {
        const own = drawGuise(names.filter(name => !speciesHoldsIllusion(name)), ILLUSION_SALT, floorSeed, enemyId);
        if (own) return own;
    }
    if (!anySpecies || isKecleonShopEnemy(enemyId)) return undefined;
    return drawGuise(names, HALLUCINATION_SALT, floorSeed, enemyId);
}

/**
 * The guise an impostor outlaw wears (#7152): a species of the floor's spawn
 * table other than its own, picked evenly on the body's own stream
 * (`floorSeed`, `enemyId`), so every client of a party picks the same one.
 * Undefined when the table holds no other species: the job is then an
 * ordinary outlaw's. Draws nothing from the gameplay stream.
 */
export function impostorGuise(
    species: string,
    pool: readonly { readonly name: string }[],
    floorSeed: number | undefined,
    enemyId: string,
): IllusionGuise | undefined {
    const names = [...new Set(pool.map(entry => entry.name))].filter(name => name !== species);
    return drawGuise(names, IMPOSTOR_SALT, floorSeed, enemyId);
}

/**
 * The guise a holder on a player's team wears: the last member of `team`
 * (in team order: leader, allies, then teammate players) that is standing,
 * is not the holder and is not wearing a guise itself, drawn as its species
 * and named as its own player names it. Undefined for a body without
 * Illusion, and for a team with nobody else on it. No draw.
 */
export function teamIllusionGuise(holder: DungeonEntity, team: readonly DungeonEntity[]): IllusionGuise | undefined {
    if (!holdsIllusion(holder)) return undefined;
    for (let index = team.length - 1; index >= 0; index--) {
        const member = team[index];
        if (member === holder || member.id === holder.id || member.stats.hp <= 0) continue;
        if (member.stats.illusion || holdsIllusion(member)) continue;
        return { species: member.speciesName, name: entityName(member) };
    }
    return undefined;
}

/** The species a body is drawn as: its guise's while it wears one, else its own. */
export function drawnSpecies(entity: Pick<DungeonEntity, 'speciesName' | 'stats'>): string {
    return entity.stats.illusion?.species ?? entity.speciesName;
}
