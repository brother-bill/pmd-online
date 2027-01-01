/**
 * Formes a Pokémon switches between in the middle of a floor: by a MOVE
 * (player report, Discord: Relic Song never switched Meloetta between Aria
 * and Pirouette) or by its ABILITY (#6486, part 18: Schooling, Shields
 * Down, Hunger Switch, Zero to Hero, Stance Change, Tera Shift; part 19:
 * Disguise, Ice Face and Gulp Missile, whose third forme is `also`). In the
 * main series Meloetta changes forme each time it uses Relic Song, hit or
 * miss, and goes back to Aria when the battle ends.
 *
 * A third kind changes with what the Pokémon holds (doc 109: Origin Dialga,
 * Palkia and Giratina, and Ogerpon's masks): the `held` rows of `HELD_FORMES`,
 * listed among the pairs here, so everything that reads, draws or validates a
 * forme knows them. A species has one pair an item, so Ogerpon has three.
 *
 * A fourth kind is two Pokémon in one (doc 113: Black and White Kyurem, Dusk
 * Mane and Dawn Wings Necrozma): `FUSIONS`, one pair a base species here, with
 * its second form as `also`. Nothing on a floor switches it.
 *
 * TWO tables of the same shape, a pair of formes each: the species it
 * applies to, its base forme (the roster's identity, and the body's
 * `speciesName`) and the other forme it switches to. The move table is keyed
 * by the move's id, and using the move in the other forme flips it back. The
 * ability table has a row for each species an ability switches; WHEN an
 * ability switches its holder is the ability's mechanic (`formeChange` in pmd-ability-effects.ts,
 * read by ability-engine.ts), and this table only says between which two.
 * Everything that reads a forme off the wire or draws one reads ALL of them
 * (`battleFormeSpecies`, `isBattleFormeOf`, `currentFormeSpecies`,
 * `battleFormeDisplayName`), so a new row is allowed on the wire by itself.
 * A forme a player picks in town is a move's only (`townFormeChoices`,
 * `entryFormeSpecies`): an ability's forme is battle state, never kept.
 * A Mega is a different thing (`pmd-mega.ts`: a held stone, the leader's
 * own act) and is not in here.
 *
 * Pure data and lookups: no dex read, no RNG, nothing on module load.
 * English display names, like a Mega's `displayName`.
 */
import type { TypeName } from '@pkmn/data';
import { FUSIONS, fusedFormeSpecies, type FusionNote } from './fusions';
import type { LogParamValue } from '../log-line/log-line-model';
import { HELD_FORMES, heldFormeRowOf, heldFormeSpecies } from './held-formes';

/** One forme a toggle switches between. */
export interface BattleForme {
    /** Dex species name of the forme: 'Meloetta', 'Meloetta-Pirouette'. */
    readonly species: string;
    /** What the player reads: 'Aria Forme', 'Pirouette Forme'. */
    readonly displayName: string;
    /** The same in the player's language; absent, the log prints `displayName`. */
    readonly nameKey?: string;
}

/** Two formes of one species: its own, and the one it switches to. */
export interface BattleFormePair {
    /** The species' own forme, the one a body is built in by default. */
    readonly base: BattleForme;
    /** The forme the move or ability switches the base forme to. */
    readonly alternate: BattleForme;
    /**
     * More formes of the same species, beside `alternate`: Gulp Missile's
     * Gorging Form, whose `alternate` is the Gulping Form (#6486, part 19),
     * and White Kyurem beside Black. Read wherever a forme is allowed or named.
     */
    readonly also?: readonly BattleForme[];
}

/** A move that flips its user between two formes. */
export interface BattleFormeToggle extends BattleFormePair {
    /** The move's display name, as a moveset holds it ('Relic Song'). */
    readonly move: string;
}

/** An ability that switches its holder between two formes. */
export interface AbilityFormePair extends BattleFormePair {
    /** The ability's name, as the dex spells it ('Schooling'). */
    readonly ability: string;
    /**
     * Moves whose type follows the forme, by move id: Aura Wheel is Electric
     * in Full Belly Mode and Dark in Hangry Mode (`formeMoveType`).
     */
    readonly moveTypes?: Readonly<Record<string, { readonly base: TypeName; readonly alternate: TypeName }>>;
}

/** Every forme toggle, by move id (`moveId`: lower case, letters and digits). */
const BATTLE_FORME_TOGGLES: Readonly<Record<string, BattleFormeToggle>> = {
    relicsong: {
        move: 'Relic Song',
        base: { species: 'Meloetta', displayName: 'Aria Forme' },
        alternate: { species: 'Meloetta-Pirouette', displayName: 'Pirouette Forme' },
    },
};

const ZYGARDE_COMPLETE: BattleForme = {
    species: 'Zygarde-Complete',
    displayName: 'Complete Forme',
    nameKey: 'dungeon.log.combat.forme-zygarde-complete',
};

/**
 * Every ability forme, one row for each species that has it. Where
 * SpriteCollab has no art for a forme its body is drawn in the base forme's (`formeFormVariant` answers
 * null): Minior-Meteor, whose dex forme name SpriteCollab does not list,
 * so a Minior in Meteor Form is drawn as its Core.
 */
const ABILITY_FORMES: readonly AbilityFormePair[] = [
    {
        ability: 'Schooling',
        base: { species: 'Wishiwashi', displayName: 'Solo Form' },
        alternate: { species: 'Wishiwashi-School', displayName: 'School Form' },
    },
    {
        ability: 'Shields Down',
        base: { species: 'Minior', displayName: 'Core Form' },
        alternate: { species: 'Minior-Meteor', displayName: 'Meteor Form' },
    },
    {
        ability: 'Hunger Switch',
        base: { species: 'Morpeko', displayName: 'Full Belly Mode' },
        alternate: { species: 'Morpeko-Hangry', displayName: 'Hangry Mode' },
        moveTypes: { aurawheel: { base: 'Electric', alternate: 'Dark' } },
    },
    {
        ability: 'Zero to Hero',
        base: { species: 'Palafin', displayName: 'Zero Form' },
        alternate: { species: 'Palafin-Hero', displayName: 'Hero Form' },
    },
    {
        ability: 'Stance Change',
        base: { species: 'Aegislash', displayName: 'Shield Forme' },
        alternate: { species: 'Aegislash-Blade', displayName: 'Blade Forme' },
    },
    {
        ability: 'Tera Shift',
        base: { species: 'Terapagos', displayName: 'Normal Form' },
        alternate: { species: 'Terapagos-Terastal', displayName: 'Terastal Form' },
    },
    // One-hit shields and disguises (#6486, part 19): the forme is what a
    // player sees of the shield's state; the state itself is the body's
    // (`EntityStats.shieldBroken`, `EntityStats.gulpMissile`). SpriteCollab
    // draws Mimikyu-Busted and Eiscue-Noice; Cramorant's catches are drawn
    // in its own art.
    {
        ability: 'Disguise',
        base: { species: 'Mimikyu', displayName: 'Disguised Form' },
        alternate: { species: 'Mimikyu-Busted', displayName: 'Busted Form' },
    },
    {
        ability: 'Ice Face',
        base: { species: 'Eiscue', displayName: 'Ice Face' },
        alternate: { species: 'Eiscue-Noice', displayName: 'Noice Face' },
    },
    {
        ability: 'Gulp Missile',
        base: { species: 'Cramorant', displayName: 'Normal Form' },
        alternate: { species: 'Cramorant-Gulping', displayName: 'Gulping Form' },
        also: [{ species: 'Cramorant-Gorging', displayName: 'Gorging Form' }],
    },
    // Two species, one ability (doc 114): the 50% and the 10% Forme.
    {
        ability: 'Power Construct',
        base: { species: 'Zygarde', displayName: '50% Forme', nameKey: 'dungeon.log.combat.forme-zygarde-50' },
        alternate: ZYGARDE_COMPLETE,
    },
    {
        ability: 'Power Construct',
        base: { species: 'Zygarde-10%', displayName: '10% Forme', nameKey: 'dungeon.log.combat.forme-zygarde-10' },
        alternate: ZYGARDE_COMPLETE,
    },
];

/** The pairs a held item switches between: its species' own forme and the item's. */
const HELD_PAIRS: readonly BattleFormePair[] = HELD_FORMES.flatMap(row =>
    row.names
        ? [{
              base: { species: row.species, displayName: row.names.base },
              alternate: { species: row.forme, displayName: row.names.forme },
          }]
        : [],
);

/** The forms a fusion puts its base species in, all of them in one pair (doc 113). */
const FUSION_PAIRS: readonly BattleFormePair[] = [...new Set(FUSIONS.map(row => row.base))].map(base => {
    const [alternate, ...also] = FUSIONS.filter(row => row.base === base)
        .map(row => ({ species: row.forme, displayName: row.displayName }));
    return { base: { species: base, displayName: base }, alternate, also };
});

/** Every pair of formes, the moves', the abilities', the held items' and the fusions'. */
const ALL_PAIRS: readonly BattleFormePair[] = [
    ...Object.values(BATTLE_FORME_TOGGLES),
    ...ABILITY_FORMES,
    ...HELD_PAIRS,
    ...FUSION_PAIRS,
];

/** Every forme of a pair: its base, its alternate, and its `also`. */
function formesOf(pair: BattleFormePair): readonly BattleForme[] {
    return [pair.base, pair.alternate, ...(pair.also ?? [])];
}

/** A move or species name reduced the dex's way: 'Relic Song' → 'relicsong'. */
function toId(name: string): string {
    return typeof name === 'string' ? name.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}

/** The toggle `moveName` belongs to, or undefined for every other move. */
function toggleForMove(moveName: string): BattleFormeToggle | undefined {
    return BATTLE_FORME_TOGGLES[toId(moveName)];
}

/** The MOVE toggle whose base forme is `species` (a roster spelling, matched loosely). */
function toggleForSpecies(species: string): BattleFormeToggle | undefined {
    const id = toId(species);
    if (!id) return undefined;
    return Object.values(BATTLE_FORME_TOGGLES).find(toggle => toId(toggle.base.species) === id);
}

/** Every pair, a move's, an ability's, a held item's or a fusion's, whose base forme is `species`. */
function pairsForSpecies(species: string): readonly BattleFormePair[] {
    const id = toId(species);
    return id ? ALL_PAIRS.filter(pair => toId(pair.base.species) === id) : [];
}

/** The ability pair whose base forme is `species`. */
function abilityPairForSpecies(species: string): AbilityFormePair | undefined {
    const id = toId(species);
    if (!id) return undefined;
    return ABILITY_FORMES.find(pair => toId(pair.base.species) === id);
}

/** True when `moves` holds the toggle's move (any spelling the moveset uses). */
function knowsMove(moves: readonly string[] | undefined, toggle: BattleFormeToggle): boolean {
    const id = toId(toggle.move);
    return (moves ?? []).some(move => toId(move) === id);
}

/**
 * The forme species a body is in after it uses `moveName`, or null when the
 * move changes nothing for it. `species` is the body's identity (the base
 * species, `DungeonEntity.speciesName`), `formeSpecies` the forme it is in
 * now (absent = the base). Relic Song: Meloetta → Meloetta-Pirouette, and
 * Meloetta-Pirouette → Meloetta. Any other species or move: null.
 */
export function formeAfterMove(
    body: { readonly species: string; readonly formeSpecies?: string },
    moveName: string,
): string | null {
    const toggle = toggleForMove(moveName);
    if (!toggle || toId(toggle.base.species) !== toId(body.species)) return null;
    const inAlternate = body.formeSpecies !== undefined && toId(body.formeSpecies) === toId(toggle.alternate.species);
    return inAlternate ? toggle.base.species : toggle.alternate.species;
}

/** A forme's name as a log line carries it: its key, or its English name where it has none. */
export function battleFormeName(formeSpecies: string): LogParamValue {
    const id = toId(formeSpecies);
    const forme = ALL_PAIRS.flatMap(formesOf).find(row => toId(row.species) === id);
    return forme?.nameKey ? { key: forme.nameKey } : (forme?.displayName ?? formeSpecies);
}

/**
 * The display name of a forme species ('Pirouette Forme', 'Aria Forme',
 * 'School Form'), or undefined for a species neither table names.
 */
export function battleFormeDisplayName(formeSpecies: string): string | undefined {
    const id = toId(formeSpecies);
    for (const toggle of ALL_PAIRS) {
        for (const forme of formesOf(toggle)) if (toId(forme.species) === id) return forme.displayName;
    }
    return undefined;
}

/**
 * The tables' own spelling of a forme species, base or alternate, a
 * move's or an ability's ('meloetta-pirouette' → 'Meloetta-Pirouette',
 * 'Meloetta' → 'Meloetta', 'wishiwashi-school' → 'Wishiwashi-School'), or
 * undefined for a name neither table names. What the party wire validates a
 * peer's forme against (presence `fm`, `CombatSheet.formeSpecies`, a
 * strike's `self.forme`): a name off the wire is only kept when it is one.
 */
export function battleFormeSpecies(name: unknown): string | undefined {
    const id = typeof name === 'string' ? toId(name) : '';
    if (!id) return undefined;
    for (const toggle of ALL_PAIRS) {
        for (const forme of formesOf(toggle)) if (toId(forme.species) === id) return forme.species;
    }
    return undefined;
}

/**
 * The forme species a BODY is in now, for whatever draws it: the dungeon
 * HUD's faces, a team card, a teammate's ghost. `formeSpecies` is the body's
 * battle state (`DungeonEntity.formeSpecies`, a peer's presence `fm`); it
 * counts while it is one of `species`' own formes, in the table's spelling
 * ('meloetta-pirouette' → 'Meloetta-Pirouette'), and anything else, absent
 * included, is `species` itself. A Pokémon in town has no battle state: the
 * forme it is drawn in there is the one it is kept in, `entryFormeSpecies`.
 */
export function currentFormeSpecies(species: string, formeSpecies?: string | null): string {
    const forme = battleFormeSpecies(formeSpecies);
    return forme && isBattleFormeOf(species, forme) ? forme : species;
}

/**
 * True when `formeSpecies` is one of `species`' switched formes, the base
 * included, a move's or an ability's. Meloetta: 'Meloetta' and
 * 'Meloetta-Pirouette'; Wishiwashi: 'Wishiwashi' and 'Wishiwashi-School'.
 * A species with no pair: false.
 */
export function isBattleFormeOf(species: string, formeSpecies: string): boolean {
    const id = toId(formeSpecies);
    return pairsForSpecies(species).some(pair => formesOf(pair).some(forme => toId(forme.species) === id));
}

/**
 * The toggle a species' formes belong to (Meloetta: Relic Song, Aria and
 * Pirouette), whatever its moveset holds, or undefined for every species
 * without one. What decides whether a forme choice is SHOWN at all; whether
 * it may be taken is `townFormeChoices`, which also wants the move.
 */
export function speciesFormeToggle(species: string): BattleFormeToggle | undefined {
    return toggleForSpecies(species);
}

/**
 * What `SaveService.setForme` stores for a forme species: null for a base
 * forme (the key is deleted), the dex forme suffix for an alternate one
 * ('Meloetta-Pirouette' → 'Pirouette', the species catalogue's `forme`, as
 * the roster schema keeps it). Undefined for a name no toggle names.
 */
export function storedFormeValue(formeSpecies: string): string | null | undefined {
    const id = toId(formeSpecies);
    if (!id) return undefined;
    for (const toggle of Object.values(BATTLE_FORME_TOGGLES)) {
        if (toId(toggle.base.species) === id) return null;
        if (toId(toggle.alternate.species) === id) return alternateSuffix(toggle);
    }
    return undefined;
}

/** The alternate forme's dex suffix: 'Meloetta-Pirouette' → 'Pirouette'. */
function alternateSuffix(toggle: BattleFormeToggle): string {
    const prefix = `${toggle.base.species}-`;
    const species = toggle.alternate.species;
    return species.startsWith(prefix) ? species.slice(prefix.length) : species;
}

/**
 * The formes a player may pick for this Pokémon in town: both of its formes,
 * base first, when its species has a selectable forme AND its moveset holds
 * the move that switches it (a Meloetta that knows Relic Song). Empty for
 * everyone else, a Meloetta without Relic Song included.
 */
export function townFormeChoices(entry: {
    readonly species: string;
    readonly moves: readonly string[];
}): readonly BattleForme[] {
    const toggle = toggleForSpecies(entry.species);
    if (!toggle || !knowsMove(entry.moves, toggle)) return [];
    return [toggle.base, toggle.alternate];
}

/**
 * The species to build a body from at dungeon entry: the stored `forme`
 * while it is still one of the species' formes and the moveset still holds
 * the move that switches it, else the base (`entry.species`, unchanged).
 * The roster keeps the dex suffix ('Pirouette', `storedFormeValue`); the
 * whole forme species ('Meloetta-Pirouette') is read the same way.
 *
 * An item it holds that gives it a forme (`heldFormeSpecies`, doc 109) comes
 * first: a Dialga holding its Adamant Crystal is Origin Dialga, in a dungeon,
 * in town and on every page about it. So does the partner it is fused with
 * (`fusedFormeSpecies`, doc 113). Hand it the whole entry: a field left out is
 * a form not seen.
 */
export function entryFormeSpecies(entry: {
    readonly species: string;
    readonly moves: readonly string[];
    readonly forme?: string;
    readonly heldItem?: string | null;
    readonly fusedWith?: FusionNote | null;
}): string {
    const given = fusedFormeSpecies(entry) ?? heldFormeSpecies(entry.species, entry.heldItem);
    if (given) return given;
    const forme = entry.forme;
    if (!forme) return entry.species;
    const toggle = toggleForSpecies(entry.species);
    if (!toggle || !knowsMove(entry.moves, toggle)) return entry.species;
    const id = toId(forme);
    if (id === toId(toggle.alternate.species) || id === toId(alternateSuffix(toggle))) {
        return toggle.alternate.species;
    }
    return entry.species;
}

/**
 * The ability pair `ability` switches `species` between (Schooling: Wishiwashi
 * and Wishiwashi-School), or undefined for an ability that switches no forme
 * of it. Without `species`, the ability's first pair.
 */
export function abilityFormePair(ability: string, species?: string): AbilityFormePair | undefined {
    const id = toId(ability);
    return ABILITY_FORMES.find(pair => toId(pair.ability) === id && (species === undefined || toId(pair.base.species) === toId(species)));
}

/**
 * The forme species `ability` puts this body in, `alternate` or base, or
 * null when it changes nothing: the body is not the pair's species (an
 * Aegislash's Stance Change copied onto another Pokémon does nothing), or
 * it is in that forme already. `species` is the body's identity
 * (`DungeonEntity.speciesName`), `formeSpecies` the forme it is in now
 * (absent = the base).
 */
export function abilityFormeTarget(
    body: { readonly species: string; readonly formeSpecies?: string },
    ability: string,
    alternate: boolean,
): string | null {
    const pair = abilityFormePair(ability, body.species);
    if (!pair) return null;
    const target = alternate ? pair.alternate.species : pair.base.species;
    const now = body.formeSpecies ?? body.species;
    return toId(now) === toId(target) ? null : target;
}

/**
 * True when `formeSpecies` is the ALTERNATE forme of an ability pair of
 * `species`: one its ability can put any body of that species in, whatever
 * it knows (a sealed fighter's forme, `sealedForme`). False for a move's
 * forme and for every base forme.
 */
export function isAbilityFormeOf(species: string, formeSpecies: string): boolean {
    const pair = abilityPairForSpecies(species);
    const id = toId(formeSpecies);
    return !!pair && formesOf(pair).some(forme => forme !== pair.base && toId(forme.species) === id);
}

/**
 * One-hit shields and disguises (#6486, part 19): `forme` in the tables'
 * spelling when `ability` can put this body in it and it is not in it now,
 * else null. A body that is not the pair's species changes nothing, as
 * `abilityFormeTarget` reads it. `forme` is any of the pair's formes, the
 * base included (Gulp Missile's Gorging Form is neither the base nor the
 * `alternate`).
 */
export function abilityFormeTo(
    body: { readonly species: string; readonly formeSpecies?: string },
    ability: string,
    forme: string,
): string | null {
    const pair = abilityFormePair(ability, body.species);
    if (!pair) return null;
    const target = formesOf(pair).find(entry => toId(entry.species) === toId(forme));
    if (!target) return null;
    const now = body.formeSpecies ?? body.species;
    return toId(now) === toId(target.species) ? null : target.species;
}

/**
 * The moves a SPECIES types, by move id and then the species' id, where no
 * forme change is behind it: Raging Bull is its Tauros breed's type (main
 * series), and a Morpeko stored as its Hangry Mode is always in it.
 */
const SPECIES_MOVE_TYPES: Readonly<Record<string, Readonly<Record<string, TypeName>>>> = {
    ragingbull: { taurospaldeacombat: 'Fighting', taurospaldeablaze: 'Fire', taurospaldeaaqua: 'Water' },
    aurawheel: { morpekohangry: 'Dark' },
};

/**
 * The type `moveId` has for a body in `formeSpecies` when the forme decides
 * it (Aura Wheel: Electric in Full Belly Mode, Dark in Hangry Mode; Ivy
 * Cudgel: its mask's, doc 109 §11; Raging Bull: the Tauros breed's), or
 * undefined for every other move and body. `species` is the body's identity;
 * `formeSpecies` its forme now (absent = the base). An Ogerpon stored as a
 * mask's forme, from another game, is always in it.
 */
export function formeMoveType(species: string, formeSpecies: string | undefined, moveId: string): TypeName | undefined {
    const own = SPECIES_MOVE_TYPES[toId(moveId)]?.[toId(formeSpecies ?? species)];
    return own ?? oldFormeMoveType(species, formeSpecies, moveId);
}

/**
 * `formeMoveType` before it knew `SPECIES_MOVE_TYPES`: for a Colosseum bout
 * sealed while those moves were still read as their dex type
 * (`DungeonEntity.oldMoveTypes`), and nothing else.
 */
export function oldFormeMoveType(species: string, formeSpecies: string | undefined, moveId: string): TypeName | undefined {
    const held = heldFormeRowOf(formeSpecies ?? species)?.moveTypes?.[toId(moveId)];
    if (held) return held;
    const pair = abilityPairForSpecies(species);
    const types = pair?.moveTypes?.[toId(moveId)];
    if (!pair || !types) return undefined;
    const alternate = formeSpecies !== undefined && toId(formeSpecies) === toId(pair.alternate.species);
    return alternate ? types.alternate : types.base;
}

/**
 * Whose move a screen shows: the species and the forme it is in now (absent =
 * its own). Hand it to whatever draws the move (`userMoveDetails`,
 * `moveRowFacts`, the move box's `user`) and the type is the one it gives it.
 */
export interface MoveUser {
    readonly species: string;
    readonly formeSpecies?: string;
    /**
     * The type this body's next use of a move would strike as, where a floor
     * can say (the turn system's `liveMoveUser`): its sky, its terrain, the
     * body's state and abilities. It answers undefined for a move that
     * strikes nobody. Absent off a floor, where only the user's own part is
     * known.
     */
    readonly typeNow?: (moveName: string) => TypeName | undefined;
}

/** A dungeon body, live or as the HUD's snapshot, as the user of its moves. */
export function bodyMoveUser(body: { readonly speciesName: string; readonly formeSpecies?: string } | null | undefined): MoveUser | undefined {
    if (!body) return undefined;
    return { species: body.speciesName, ...(body.formeSpecies ? { formeSpecies: body.formeSpecies } : {}) };
}

/** A saved Pokémon as the user of its moves, in the forme `entryFormeSpecies` gives it. */
export function entryMoveUser(entry: Parameters<typeof entryFormeSpecies>[0]): MoveUser {
    const formeSpecies = entryFormeSpecies(entry);
    return { species: entry.species, ...(formeSpecies === entry.species ? {} : { formeSpecies }) };
}

/**
 * The forme species the item in `body`'s hands puts it in now, `alternate` or
 * base, or null when nothing changes (doc 109): it holds its item and is not
 * in that item's forme, or it is in one and holds something else. `species` is
 * the body's identity, `formeSpecies` its forme now (absent = the base).
 */
export function heldFormeTarget(body: {
    readonly species: string;
    readonly formeSpecies?: string;
    readonly heldItem?: string | null;
}): string | null {
    const wanted = heldFormeSpecies(body.species, body.heldItem);
    const now = body.formeSpecies ?? body.species;
    if (wanted) return toId(now) === toId(wanted) ? null : wanted;
    const from = HELD_PAIRS.find(pair => toId(pair.base.species) === toId(body.species) && toId(pair.alternate.species) === toId(now));
    return from ? from.base.species : null;
}
