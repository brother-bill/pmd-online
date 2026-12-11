/**
 * Formes a MOVE switches a Pokémon between (player report, Discord: Relic
 * Song never switched Meloetta between Aria and Pirouette). In the main
 * series Meloetta changes forme each time it uses Relic Song, hit or miss,
 * and goes back to Aria when the battle ends.
 *
 * ONE table, keyed by the move's id: the species it applies to, its base
 * forme (the roster's identity, and the body's `speciesName`) and the other
 * forme the move flips it to. Using the move in the other forme flips it
 * back. A Mega is a different thing (`pmd-mega.ts`: a held stone, the
 * leader's own act) and is not in here.
 *
 * Pure data and lookups: no dex read, no RNG, nothing on module load.
 * English display names, like a Mega's `displayName`.
 */

/** One forme a toggle switches between. */
export interface BattleForme {
    /** Dex species name of the forme: 'Meloetta', 'Meloetta-Pirouette'. */
    readonly species: string;
    /** What the player reads: 'Aria Forme', 'Pirouette Forme'. */
    readonly displayName: string;
}

/** A move that flips its user between two formes. */
export interface BattleFormeToggle {
    /** The move's display name, as a moveset holds it ('Relic Song'). */
    readonly move: string;
    /** The species' own forme, the one a body is built in by default. */
    readonly base: BattleForme;
    /** The forme the move switches the base forme to. */
    readonly alternate: BattleForme;
}

/** Every forme toggle, by move id (`moveId`: lower case, letters and digits). */
const BATTLE_FORME_TOGGLES: Readonly<Record<string, BattleFormeToggle>> = {
    relicsong: {
        move: 'Relic Song',
        base: { species: 'Meloetta', displayName: 'Aria Forme' },
        alternate: { species: 'Meloetta-Pirouette', displayName: 'Pirouette Forme' },
    },
};

/** A move or species name reduced the dex's way: 'Relic Song' → 'relicsong'. */
function toId(name: string): string {
    return typeof name === 'string' ? name.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}

/** The toggle `moveName` belongs to, or undefined for every other move. */
function toggleForMove(moveName: string): BattleFormeToggle | undefined {
    return BATTLE_FORME_TOGGLES[toId(moveName)];
}

/** The toggle whose base forme is `species` (a roster spelling, matched loosely). */
function toggleForSpecies(species: string): BattleFormeToggle | undefined {
    const id = toId(species);
    if (!id) return undefined;
    return Object.values(BATTLE_FORME_TOGGLES).find(toggle => toId(toggle.base.species) === id);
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

/**
 * The display name of a forme species ('Pirouette Forme', 'Aria Forme'),
 * or undefined for a species no toggle names.
 */
export function battleFormeDisplayName(formeSpecies: string): string | undefined {
    const id = toId(formeSpecies);
    for (const toggle of Object.values(BATTLE_FORME_TOGGLES)) {
        if (toId(toggle.base.species) === id) return toggle.base.displayName;
        if (toId(toggle.alternate.species) === id) return toggle.alternate.displayName;
    }
    return undefined;
}

/**
 * The table's own spelling of a forme species, base or alternate
 * ('meloetta-pirouette' → 'Meloetta-Pirouette', 'Meloetta' → 'Meloetta'),
 * or undefined for a name no toggle names. What the party wire validates a
 * peer's forme against (presence `fm`, `CombatSheet.formeSpecies`, a
 * strike's `self.forme`): a name off the wire is only kept when it is one.
 */
export function battleFormeSpecies(name: unknown): string | undefined {
    const id = typeof name === 'string' ? toId(name) : '';
    if (!id) return undefined;
    for (const toggle of Object.values(BATTLE_FORME_TOGGLES)) {
        if (toId(toggle.base.species) === id) return toggle.base.species;
        if (toId(toggle.alternate.species) === id) return toggle.alternate.species;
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
 * True when `formeSpecies` is one of `species`' toggled formes, the base
 * included. Meloetta: 'Meloetta' and 'Meloetta-Pirouette'. Every other
 * species: false.
 */
export function isBattleFormeOf(species: string, formeSpecies: string): boolean {
    const toggle = toggleForSpecies(species);
    if (!toggle) return false;
    const id = toId(formeSpecies);
    return id === toId(toggle.base.species) || id === toId(toggle.alternate.species);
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
 */
export function entryFormeSpecies(entry: {
    readonly species: string;
    readonly moves: readonly string[];
    readonly forme?: string;
}): string {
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
