import { currentFormeSpecies } from './battle-formes';
import { HELD_FORMES, isPrimalForme } from './held-formes';
import { pmdGenerations as gens } from './pmd-generations';

/**
 * Mega evolution data (2026-07-16). Mega formes still live in the @pkmn
 * dex as `isNonstandard: 'Past'` species (kept by our pmdExists filter),
 * each carrying its own base stats / types / ability and a `requiredItem`
 * — the mega stone. We surface them as a held-item "mode switch": the
 * LEADER holding its own stone may Mega Evolve from the dungeon menu (the
 * turn's action, for the rest of the run), and it ends if the stone comes
 * off. The action is only the leader's, but the Mega is its member's for
 * the expedition (owner, 2026-12-20, replacing 2026-12-04's "only the
 * leader is ever Mega"): it stays through a leader switch, so the whole
 * party can be Mega at once, each one Mega Evolved while it led. A party
 * ally that never led stays in its base form whatever it holds.
 *
 * Primal Kyogre and Primal Groudon change the same way (doc 109): the
 * `action` rows of `HELD_FORMES` are read into the same lookups, their orb in
 * the stone's place, under the forme suffix 'Primal'. `megaFormes()` lists
 * the Megas alone, since a stone is sold and an orb is not. Mega Zygarde
 * (doc 114) is such a row too: a Mega in every word, look and wire key, whose
 * stone is its boss's, so it is `bossMegaFormes`' and not `megaFormes`'.
 *
 * Nothing here has a runtime cost beyond one dex sweep, on the first read
 * (not at module load: the dex is a chunk the front door awaits, PMD-04).
 */

export interface MegaForme {
    /** Dex species name, e.g. "Charizard-Mega-X", "Kyogre-Primal". */
    megaSpecies: string;
    /** Base species, e.g. "Charizard". */
    baseSpecies: string;
    /** Forme suffix from the dex: "Mega" | "Mega-X" | "Mega-Y", or "Primal". */
    forme: string;
    /** Human stone name, e.g. "Charizardite X". Empty for move-triggered megas. */
    stoneName: string;
    /** Item id we register the stone under, e.g. "charizardite_x". Empty for Rayquaza. */
    stoneId: string;
    /**
     * Rayquaza special case (2026-07-16): no stone — it mega-evolves by
     * knowing this move (Dragon Ascent), matching the canon rule. The
     * holder is eligible if its moveset includes it.
     */
    viaMove?: string;
    /** Pretty display, e.g. "Mega Charizard X". */
    displayName: string;
    types: string[];
    ability: string;
    /** Base-stat total (flavor for the shop tooltip). */
    bst: number;
    /** The forme a body has to be in to take this one (`HeldFormeRow.from`): 'Zygarde-Complete' for Mega Zygarde. */
    from?: string;
}

/** Rayquaza's canon move-trigger (Dragon Ascent, no stone). */
const RAYQUAZA_MOVE = 'Dragon Ascent';

/** Item id for a mega stone (slug of the dex stone name). */
export function megaStoneId(stoneName: string): string {
    return stoneName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/** "Charizard" + "Mega-X" → "Mega Charizard X" (plain "Mega" drops the suffix). */
function formeDisplayName(baseSpecies: string, forme: string): string {
    const suffix = forme === 'Mega' ? '' : ` ${forme.slice('Mega-'.length)}`;
    return `Mega ${baseSpecies}${suffix}`;
}

function buildMegaFormes(): MegaForme[] {
    const gen = gens.get(9);
    const out: MegaForme[] = [];
    for (const sp of gen.species) {
        const forme = sp.forme ?? '';
        if (!/^Mega/.test(forme) || !sp.baseSpecies) continue;
        if (HELD_FORMES.some(row => row.forme === sp.name)) continue;
        const stoneName = (sp as { requiredItem?: string }).requiredItem ?? '';
        // Stone-gated OR Rayquaza's move-gated mega — nothing else qualifies.
        const viaMove = !stoneName && sp.baseSpecies === 'Rayquaza' ? RAYQUAZA_MOVE : undefined;
        if (!stoneName && !viaMove) continue;
        const bst = Object.values(sp.baseStats).reduce((a, b) => a + (b as number), 0);
        out.push({
            megaSpecies: sp.name,
            baseSpecies: sp.baseSpecies,
            forme,
            stoneName,
            stoneId: stoneName ? megaStoneId(stoneName) : '',
            viaMove,
            displayName: formeDisplayName(sp.baseSpecies, forme),
            types: [...sp.types],
            ability: Object.values(sp.abilities)[0] as string,
            bst,
        });
    }
    return out;
}

/** The `action` rows of `HELD_FORMES`, the Primals and Mega Zygarde, with the dex's own stats, types and ability. */
function buildActionFormes(): MegaForme[] {
    const gen = gens.get(9);
    return HELD_FORMES.filter(row => row.how === 'action').flatMap(row => {
        const sp = gen.species.get(row.forme);
        if (!sp) return [];
        return [{
            megaSpecies: sp.name,
            baseSpecies: row.species,
            forme: sp.forme ?? '',
            stoneName: row.itemName,
            stoneId: row.itemId,
            displayName: `${sp.forme} ${row.species}`,
            types: [...sp.types],
            ability: Object.values(sp.abilities)[0] as string,
            bst: Object.values(sp.baseStats).reduce((a, b) => a + (b as number), 0),
            ...(row.from && { from: row.from }),
        }];
    });
}

interface MegaTables {
    /** The Megas (`megaFormes`). */
    readonly megas: readonly MegaForme[];
    /** The Primals (`primalFormes`). */
    readonly primals: readonly MegaForme[];
    /** The Megas whose stone is a boss's (`bossMegaFormes`). */
    readonly bossMegas: readonly MegaForme[];
    readonly byStoneId: ReadonlyMap<string, MegaForme>;
    readonly byBase: ReadonlyMap<string, readonly MegaForme[]>;
}

let tables: MegaTables | undefined;

/** The sweep and its two indexes, built on the first read. */
function megaTables(): MegaTables {
    if (tables) return tables;
    const megas = buildMegaFormes();
    const actions = buildActionFormes();
    const primals = actions.filter(m => isPrimalForme(m.forme));
    const bossMegas = actions.filter(m => !isPrimalForme(m.forme));
    const all = [...megas, ...actions];
    const byBase = new Map<string, MegaForme[]>();
    for (const m of all) {
        const alsoOf = HELD_FORMES.find(row => row.forme === m.megaSpecies)?.alsoOf ?? [];
        for (const key of [m.baseSpecies, ...alsoOf].map(normSpecies)) {
            (byBase.get(key) ?? byBase.set(key, []).get(key)!).push(m);
        }
    }
    tables = { megas, primals, bossMegas, byStoneId: new Map(all.filter(m => m.stoneId).map(m => [m.stoneId, m])), byBase };
    return tables;
}

/** All mega formes, evaluated once (on the first call). The Primals are `primalFormes`. */
export function megaFormes(): readonly MegaForme[] {
    return megaTables().megas;
}

/** Primal Kyogre and Primal Groudon (doc 109), in the shape the Mega path reads. */
export function primalFormes(): readonly MegaForme[] {
    return megaTables().primals;
}

/** Mega Zygarde (doc 114): a Mega whose stone no counter sells, so no list of stones has it. */
export function bossMegaFormes(): readonly MegaForme[] {
    return megaTables().bossMegas;
}

/**
 * The dex species of a body that is Primal ('Groudon-Primal'), or undefined:
 * what the damage roll types it by (`strikeSpeciesOf`) and its face and
 * sprite are drawn in.
 */
export function primalSpeciesOf(baseSpecies: string, forme: string | null | undefined): string | undefined {
    return isPrimalForme(forme) ? megaFormeByName(baseSpecies, forme!)?.megaSpecies : undefined;
}

/**
 * The mega forme a Pokémon actually gets from a held item: the item must be
 * a stone AND it must match the holder's base species (a Charizard can't
 * mega off Blastoisinite). Returns undefined otherwise — the caller falls
 * back to the base species.
 */
export function resolveMega(
    baseSpecies: string,
    heldItemId: string | null | undefined,
): MegaForme | undefined {
    if (!heldItemId) return undefined;
    const forme = megaTables().byStoneId.get(heldItemId);
    if (!forme) return undefined;
    return megaTables().byBase.get(normSpecies(baseSpecies))?.includes(forme) ? forme : undefined;
}

/**
 * The mega forme a party member is ELIGIBLE for right now (2026-07-16),
 * covering both paths: a held stone, OR Rayquaza knowing Dragon Ascent
 * (no stone). Returns undefined when it can't mega. Also what keeps a Mega
 * its Mega: the in-battle action itself asks `megaOffer`.
 */
export function megaEligibility(
    baseSpecies: string,
    heldItemId: string | null | undefined,
    moves: readonly string[] = [],
): MegaForme | undefined {
    // Stone path first
    const byStone = resolveMega(baseSpecies, heldItemId);
    if (byStone) return byStone;
    // Move path (Rayquaza)
    for (const forme of megaTables().byBase.get(normSpecies(baseSpecies)) ?? []) {
        if (forme.viaMove && moves.some(mv => sameSpecies(mv, forme.viaMove!))) {
            return forme;
        }
    }
    return undefined;
}

/** A body as the Mega Evolve action reads it (a `DungeonEntity` fits). */
export interface MegaCandidate {
    readonly speciesName: string;
    readonly heldItem?: string | null;
    readonly moves?: readonly string[];
    /** The Mega it is in already, if any. */
    readonly megaForme?: string;
    /** The forme a move, an ability or an item put it in. */
    readonly formeSpecies?: string;
}

/**
 * The forme a leader can take NOW: the one it is eligible for, while it is in
 * none, and for Mega Zygarde only once it is Complete (`MegaForme.from`). The
 * menu's row, the action and the floor's hint all ask this, so none of them
 * can promise what another refuses.
 */
export function megaOffer(body: MegaCandidate): MegaForme | undefined {
    if (body.megaForme) return undefined;
    const forme = megaEligibility(body.speciesName, body.heldItem, body.moves);
    return forme && (!forme.from || sameSpecies(forme.from, body.formeSpecies ?? body.speciesName)) ? forme : undefined;
}

/**
 * The mega forme a stone is FOR, whoever holds it ("sceptilite" → Mega
 * Sceptile). `resolveMega` answers "does this holder Mega Evolve"; this
 * answers "whose stone is it", for the hint a holder of another species'
 * stone gets (a Grovyle holding a Sceptilite). Undefined for a non-stone.
 */
export function megaFormeByStone(stoneId: string | null | undefined): MegaForme | undefined {
    return stoneId ? megaTables().byStoneId.get(stoneId) : undefined;
}

/**
 * A mega forme by its base species and forme suffix ("Charizard" + "Mega-X").
 * What a teammate's `CombatSheet` names (doc 55 §4.2): the host rebuilds the
 * body's types from the forme it reports, never from a stone it may not see.
 */
export function megaFormeByName(baseSpecies: string, forme: string): MegaForme | undefined {
    return megaTables().byBase.get(normSpecies(baseSpecies))?.find(m => m.forme === forme);
}

/**
 * A mega forme by its base species and display name ("Charizard" + "Mega
 * Charizard X"): what a teammate's `megaEvolve` cue names (`PeerCue.forme`),
 * since the cue was written for the log line. Undefined for a name that is
 * not one of that species' Megas.
 */
export function megaFormeByDisplayName(baseSpecies: string, displayName: string): MegaForme | undefined {
    return megaTables().byBase.get(normSpecies(baseSpecies))?.find(m => m.displayName === displayName);
}

/**
 * The species a dungeon body's face is drawn as: its Primal's, else the forme
 * a move or ability put it in (`currentFormeSpecies`), else its own. A Mega
 * keeps its species' face, which SpriteCollab has no other for, but for Mega
 * Zygarde, which has one.
 */
export function bodyFaceSpecies(species: string, formeSpecies?: string | null, megaForme?: string | null): string {
    const mega = megaForme ? megaFormeByName(species, megaForme) : undefined;
    if (mega?.from) return mega.megaSpecies;
    return primalSpeciesOf(species, megaForme) ?? currentFormeSpecies(species, formeSpecies);
}

/** Loose species match — dex base names vs roster species (case/spacing). */
function sameSpecies(a: string, b: string): boolean {
    return normSpecies(a) === normSpecies(b);
}

function normSpecies(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}
