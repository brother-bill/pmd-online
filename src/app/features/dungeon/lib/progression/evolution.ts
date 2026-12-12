import type { Specie, TypeName } from '@pkmn/data';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { PMD_EVOLUTIONS, type EvoReq } from './pmd-evolution.generated';
import { getItemDef } from '../../../../shared/config/item-registry';
import { formRegionOf, regionalSpringFor } from './regional-evolution';

/**
 * Evolution conditions (design doc 12 + doc 16): PMD-faithful — only at the
 * hub's Luminous Spring, never mid-dungeon. The generated PMD table
 * (PMD_EVOLUTIONS) is a BRANCHING list of EoS requirements per species —
 * level / gender / item / IQ / move — and wins over @pkmn for its targets.
 * Species not in the table (gen 5+) fall back to @pkmn: level → level, anything
 * else → the generic Luminous Ribbon.
 *
 * A regional form evolves into the next regional form of its own region at
 * any Spring, like any other Pokémon (owner, 2026-12-10, #6340): Vulpix-Alola
 * into Ninetales-Alola, Zigzagoon-Galar into Linoone-Galar, on the fallback
 * above (the game has no Ice Stone or Galarica Cuff, so those take the
 * Ribbon). Those edges are usual edges, so the Guild Register carries them.
 *
 * A usual form evolving into a regional one (Pikachu into Raichu-Alola,
 * Cubone into Marowak-Alola) stays closed at the town's Spring and in the
 * register: it happens only at the Spring in that form's region
 * (`regional-evolution.ts`), on the same requirement as its usual form where
 * Explorers of Sky has one (Pikachu's Thunder Stone, Cubone's level 28), and
 * otherwise on the fallback above, read off the form itself.
 */

export const LUMINOUS_RIBBON_ID = 'luminous_ribbon';

export interface EvolutionOption {
    /** Evolved species name (branching evolutions produce several options). */
    toSpecies: string;
    toDexNo: number;
    toTypes: TypeName[];
    /**
     * 'level' = satisfied by level (incl. gender/move evos once met); 'iq' =
     * satisfied by IQ (fed Gummis); 'item' = consumes a specific evolution item;
     * 'ribbon' = consumes the generic Luminous Ribbon (gen-5+ non-level evos and
     * IQ evos that also need a Sun/Lunar Ribbon).
     */
    condition: 'level' | 'iq' | 'item' | 'ribbon';
    /** For level/gender/move conditions: the level that gates it (informational). */
    evoLevel?: number;
    /** For IQ conditions: the IQ that gates it (informational). */
    iqReq?: number;
    /** For item conditions: the evolution-item id consumed (and its display name). */
    evoItem?: string;
    evoItemName?: string;
    /** A regional form: the game region whose Spring offers it (`REGIONAL_SPRINGS`). */
    regionId?: string;
}

/**
 * Where the evolving happens, and for whom (`evolutionOptionsFor`'s last
 * argument). Absent: the town's own Spring, for a Pokémon the Guild
 * Register does not hold.
 */
export interface EvolutionSite {
    /** The game region whose Spring this is; absent or null for the town's Spring. */
    springRegion?: string | null;
    /**
     * For a registered Pokémon: does the Guild Register accept it as
     * `toSpecies`? An evolution it refuses would have every later save of
     * the team refused whole (doc 28), so it is never offered, and shows as
     * a `register` need instead. Absent: anything goes.
     */
    accepts?: (toSpecies: string) => boolean;
}

/** Context an EvoReq is evaluated against. */
interface EvoContext {
    level: number;
    iq: number;
    ribbonsInBag: number;
    bagItemIds: readonly string[];
    moves: readonly string[];
    gender?: 'M' | 'F';
}

type EvoMeta = Omit<EvolutionOption, 'toSpecies' | 'toDexNo' | 'toTypes'>;

/** Evaluate one requirement against the member; undefined when not satisfied. */
function evalReq(req: EvoReq, ctx: EvoContext): EvoMeta | undefined {
    switch (req.method) {
        case 'level':
            return ctx.level >= (req.level ?? Infinity)
                ? { condition: 'level', evoLevel: req.level }
                : undefined;
        case 'gender':
            // e.g. Burmy → Wormadam (Female @20) / Mothim (Male @20).
            return req.gender === ctx.gender && ctx.level >= (req.level ?? Infinity)
                ? { condition: 'level', evoLevel: req.level }
                : undefined;
        case 'move':
            // e.g. Lickitung → Lickilicky once it knows Rollout (by a level).
            return ctx.moves.includes(req.move ?? '') && ctx.level >= (req.level ?? 0)
                ? { condition: 'level', evoLevel: req.level }
                : undefined;
        case 'iq': {
            const ribbonOk = !req.needsRibbon || ctx.ribbonsInBag > 0;
            return ctx.iq >= (req.iqReq ?? Infinity) && ribbonOk
                ? { condition: req.needsRibbon ? 'ribbon' : 'iq', iqReq: req.iqReq }
                : undefined;
        }
        case 'item': {
            if (req.gender && ctx.gender !== req.gender) return undefined; // Kirlia → Gallade (Male + Dawn Stone)
            return req.item && ctx.bagItemIds.includes(req.item)
                ? {
                      condition: 'item',
                      evoItem: req.item,
                      evoItemName: getItemDef(req.item)?.name ?? req.item,
                  }
                : undefined;
        }
    }
}

/** One way a species can evolve, before any condition is applied. */
interface EvolutionEdge {
    evolved: Specie;
    /** The PMD requirement, or null for the @pkmn fallback (gen 5+). */
    req: EvoReq | null;
    /** A regional form: the game region whose Spring alone offers it. */
    regionId?: string;
}

/**
 * Every evolution a species has, conditions not yet applied — the single
 * list both `evolutionOptionsFor` and `evolutionTargets` read, so what the
 * Luminous Spring can offer and what the Guild Register is told it may
 * accept cannot come from two different walks of the dex.
 */
function evolutionEdges(species: string): EvolutionEdge[] {
    const gen = pmdGenerations.get(9);
    const current = gen.species.get(species);
    if (!current) return [];

    const edges: EvolutionEdge[] = [];
    const handled = new Set<string>();

    // PMD-authentic branching evolutions (gen 1-4) — authoritative for their targets.
    for (const req of PMD_EVOLUTIONS[current.id] ?? []) {
        handled.add(req.to); // known target: suppress the @pkmn ribbon fallback for it
        const evolved = gen.species.get(req.to);
        if (evolved) edges.push({ evolved, req });
    }

    // @pkmn fallback for evolutions the PMD table doesn't cover (gen 5+), and
    // for every regional form's own line (Vulpix-Alola → Ninetales-Alola).
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        if (!evolved) continue;
        if (evolved.name !== evolved.baseSpecies && !sameRegionStep(current, evolved)) continue;
        if (handled.has(evolved.name)) continue;
        edges.push({ evolved, req: null });
    }
    return edges;
}

/**
 * A regional form evolving into a regional form of the SAME region
 * (Vulpix-Alola → Ninetales-Alola), the one non-base forme `evolutionEdges`
 * takes. A usual form into a regional one (Cubone → Marowak-Alola) is not:
 * that is `regionalEdges`, at the form's own Spring only.
 */
function sameRegionStep(from: Specie, evolved: Specie): boolean {
    const region = formRegionOf(evolved);
    return region !== null && region === formRegionOf(from);
}

/**
 * The regional forms a usual form evolves into (Pikachu → Raichu-Alola), each
 * tied to its region's Spring. The requirement is the usual form's PMD one
 * when its edge has one, so a Raichu-Alola takes the Thunder Stone a Raichu
 * does; otherwise null, the fallback read off the regional form itself.
 */
function regionalEdges(species: string): EvolutionEdge[] {
    const gen = pmdGenerations.get(9);
    const current = gen.species.get(species);
    if (!current) return [];
    const usual = evolutionEdges(species);
    const edges: EvolutionEdge[] = [];
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        const spring = evolved ? regionalSpringFor(evolved) : null;
        if (!evolved || !spring) continue;
        // A regional form's own line is already a usual edge (`sameRegionStep`).
        if (usual.some(edge => edge.evolved.name === evolved.name)) continue;
        const sibling = usual.find(edge => edge.evolved.name === evolved.baseSpecies);
        edges.push({ evolved, req: sibling?.req ?? null, regionId: spring.regionId });
    }
    return edges;
}

/** Every edge the Spring walks for `species`: the usual ones, then the regional ones. */
function springEdges(species: string): EvolutionEdge[] {
    return [...evolutionEdges(species), ...regionalEdges(species)];
}

/** The @pkmn fallback's rule: level → level, anything else → the Luminous Ribbon. */
function fallbackMeta(evolved: Specie, level: number, ribbonsInBag: number): EvoMeta | undefined {
    if (evolved.evoLevel) {
        return level >= evolved.evoLevel
            ? { condition: 'level', evoLevel: evolved.evoLevel }
            : undefined;
    }
    return ribbonsInBag > 0 ? { condition: 'ribbon' } : undefined;
}

/**
 * Evolutions available to a roster member right now.
 *
 * @param species - current species name
 * @param level - current level
 * @param ribbonsInBag - Luminous Ribbons available (gates gen-5+ non-level evos)
 * @param iq - the member's IQ (gates PMD IQ-based evolutions; doc 16)
 * @param bagItemIds - item ids in the bag (gates item-based evolutions; doc 16)
 * @param moves - the member's known moves (gates move-based evolutions; doc 16)
 * @param gender - the member's gender (gates gender-based evolutions; doc 16)
 * @param site - which Spring, and for a registered Pokémon what the register accepts (`EvolutionSite`)
 */
export function evolutionOptionsFor(
    species: string,
    level: number,
    ribbonsInBag: number,
    iq = 0,
    bagItemIds: readonly string[] = [],
    moves: readonly string[] = [],
    gender?: 'M' | 'F',
    site: EvolutionSite = {},
): EvolutionOption[] {
    const ctx: EvoContext = { level, iq, ribbonsInBag, bagItemIds, moves, gender };
    const options: EvolutionOption[] = [];
    for (const edge of springEdges(species)) {
        if (!edgeHere(edge, site) || !edgeAccepted(edge, site)) continue;
        const { evolved, req, regionId } = edge;
        const meta = req ? evalReq(req, ctx) : fallbackMeta(evolved, level, ribbonsInBag);
        if (meta) {
            options.push({
                toSpecies: evolved.name,
                toDexNo: evolved.num,
                toTypes: [...evolved.types] as TypeName[],
                ...meta,
                ...(regionId ? { regionId } : {}),
            });
        }
    }
    return options;
}

/** The edge can be taken at this Spring: a usual one anywhere, a regional one only in its region. */
function edgeHere(edge: EvolutionEdge, site: EvolutionSite): boolean {
    return !edge.regionId || edge.regionId === (site.springRegion ?? null);
}

/** The Guild Register accepts the edge's target for this Pokémon (always, for one it does not hold). */
function edgeAccepted(edge: EvolutionEdge, site: EvolutionSite): boolean {
    return site.accepts?.(edge.evolved.name) ?? true;
}

/**
 * An evolution the Luminous Spring cannot offer YET, and what the player has
 * to bring for it (player reports 2026-12-04: Skitty, Gligar and Buneary
 * were simply missing from the Spring, and the Luminous Ribbon would not
 * take them, with nothing saying why).
 *
 *  - `item`: a specific evolution item (Moon Stone, Razor Fang …), which the
 *    Luminous Ribbon never stands in for;
 *  - `iq`: an IQ threshold, and with `needsRibbon` a Luminous Ribbon too
 *    (EoS's Sun / Lunar Ribbon evolutions);
 *  - `ribbon`: the Luminous Ribbon on its own (a trade or friendship
 *    evolution the PMD table does not cover);
 *  - `move`: a move it must know, from a level on;
 *  - `region`: a regional form it is otherwise ready for, which only the
 *    Spring in `regionId` offers (listed only once it is ready, so a
 *    level-5 Cubone is not told about Alola);
 *  - `register`: an evolution the Guild Register does not accept for this
 *    registered Pokémon yet (`EvolutionSite.accepts`).
 *
 * Plain level evolutions (and the level-gated gender ones) are left out:
 * the level is the whole requirement and the team menu already shows it.
 * An edge this member can NEVER take (its gender is the wrong one) is left
 * out too, rather than listed as something to work toward.
 */
export interface EvolutionNeed {
    toSpecies: string;
    toDexNo: number;
    need: 'item' | 'iq' | 'ribbon' | 'move' | 'region' | 'register';
    /** item: the evolution item's id. */
    item?: string;
    /** iq: the IQ it must reach. */
    iqReq?: number;
    /** iq: it also takes a Luminous Ribbon. */
    needsRibbon?: boolean;
    /** move: the move it must know, and the level it must be at least. */
    move?: string;
    level?: number;
    /** region: the game region whose Spring offers it. */
    regionId?: string;
}

/** The requirement behind one edge this member cannot take yet, or undefined. */
function needOf(req: EvoReq, gender: 'M' | 'F' | undefined): Omit<EvolutionNeed, 'toSpecies' | 'toDexNo'> | undefined {
    switch (req.method) {
        case 'level':
        case 'gender':
            return undefined;
        case 'item':
            if (req.gender && gender !== req.gender) return undefined;
            return req.item ? { need: 'item', item: req.item } : undefined;
        case 'iq':
            return { need: 'iq', iqReq: req.iqReq, ...(req.needsRibbon ? { needsRibbon: true } : {}) };
        case 'move':
            return { need: 'move', move: req.move, level: req.level };
    }
}

/**
 * The evolutions of `species` that are not on offer right now and need
 * more than a level (`EvolutionNeed`): the other half of
 * `evolutionOptionsFor`, over the same edges and the same rules, so an edge
 * is in exactly one of the two lists or (a plain level, a wrong gender) in
 * neither.
 */
export function evolutionNeedsFor(
    species: string,
    level: number,
    ribbonsInBag: number,
    iq = 0,
    bagItemIds: readonly string[] = [],
    moves: readonly string[] = [],
    gender?: 'M' | 'F',
    site: EvolutionSite = {},
): EvolutionNeed[] {
    const ctx: EvoContext = { level, iq, ribbonsInBag, bagItemIds, moves, gender };
    const needs: EvolutionNeed[] = [];
    for (const edge of springEdges(species)) {
        const { evolved, req, regionId } = edge;
        const target = { toSpecies: evolved.name, toDexNo: evolved.num };
        const ready = req ? evalReq(req, ctx) : fallbackMeta(evolved, level, ribbonsInBag);
        const here = edgeHere(edge, site);
        // A wrong gender is never anything to work toward, here or elsewhere.
        if (req?.method === 'item' && req.gender && gender !== req.gender) continue;
        if (!edgeAccepted(edge, site)) {
            if (here || ready) needs.push({ ...target, need: 'register' });
            continue;
        }
        if (!here) {
            if (ready && regionId) needs.push({ ...target, need: 'region', regionId });
            continue;
        }
        if (ready) continue;
        const need = req ? needOf(req, gender) : evolved.evoLevel ? undefined : { need: 'ribbon' as const };
        if (need) needs.push({ ...target, ...need });
    }
    return needs;
}

/**
 * Every species `species` can ever become at the Luminous Spring, whatever
 * its level, bag or IQ — the edges `evolutionOptionsFor` filters.
 *
 * This is what the Guild Register learns evolutions from. A registered
 * Pokémon's species is the server's, and evolving it is the one legitimate
 * way that species changes, so api-time accepts a save naming an evolved
 * form only along these edges — shipped to it as `EVOLUTION_EDGES` in
 * `@singularity/pmd-contracts`, generated from here by
 * `scripts/generate-evolution-edges.ts`.
 */
export function evolutionTargets(species: string): { toSpecies: string; toDexNo: number }[] {
    return evolutionEdges(species).map(({ evolved }) => ({
        toSpecies: evolved.name,
        toDexNo: evolved.num,
    }));
}

/**
 * The regional forms a usual form `species` can become, each at its region's
 * Spring (Pikachu → Raichu-Alola at the Sealed Coast). A regional form's own
 * line (Vulpix-Alola → Ninetales-Alola) is not here: it is a usual edge, in
 * `evolutionTargets`.
 *
 * Kept apart from `evolutionTargets` because the Guild Register does not
 * carry these edges: base-to-regional stays closed there (owner,
 * 2026-12-10), and `EVOLUTION_EDGES` is generated from `evolutionTargets`
 * alone. So the Spring offers one to an unregistered Pokémon only, and a
 * registered one is told why (`EvolutionSite.accepts`, the `register` need).
 */
export function regionalEvolutionTargets(species: string): { toSpecies: string; toDexNo: number; regionId: string }[] {
    return regionalEdges(species).flatMap(({ evolved, regionId }) =>
        regionId ? [{ toSpecies: evolved.name, toDexNo: evolved.num, regionId }] : [],
    );
}

/**
 * The evolution item (or Luminous Ribbon) a roster member holds that the
 * Spring may spend, or undefined. A held copy counts as one in the bag
 * (player reports 2026-12-04: a Gligar given its Razor Fang to hold, as the
 * main series has it, was told it had none). A stuck item (doc 30 §1.4)
 * never comes off, so it never counts.
 */
export function spendableHeldItem(member: { heldItem?: string | null; heldItemSticky?: boolean }): string | undefined {
    if (!member.heldItem || member.heldItemSticky === true) return undefined;
    return member.heldItem;
}

/** What one evolution item (or the Luminous Ribbon) would do for a member's evolutions. */
export interface ItemEvolutionFit {
    /** Evolutions it opens at the Spring now. */
    ready: string[];
    /** Ribbon only: IQ evolutions it opens once the IQ is reached (Eevee → Espeon / Umbreon). */
    iq: { toSpecies: string; iqReq: number }[];
    /** The evolution items this member's other evolutions take instead. */
    otherItems: string[];
}

/**
 * `itemId` as if the member had it in hand, over the same edges and rules
 * as `evolutionOptionsFor` and `evolutionNeedsFor`: which evolutions it
 * opens, which it opens once the IQ is there, and, when it opens none, the
 * items this member does evolve with (the bag's Give list, so tapping the
 * Ribbon for a Gligar says Gliscor takes a Razor Fang).
 */
export function evolutionFitFor(
    species: string,
    itemId: string,
    level: number,
    iq = 0,
    moves: readonly string[] = [],
    gender?: 'M' | 'F',
): ItemEvolutionFit {
    const ribbon = itemId === LUMINOUS_RIBBON_ID;
    const args = [species, level, ribbon ? 1 : 0, iq, ribbon ? [] : [itemId], moves, gender] as const;
    const ready = evolutionOptionsFor(...args)
        .filter(option => (ribbon ? option.condition === 'ribbon' : option.condition === 'item' && option.evoItem === itemId))
        .map(option => option.toSpecies);
    const needs = evolutionNeedsFor(...args);
    const iqNeeds = ribbon
        ? needs.flatMap(need =>
              need.need === 'iq' && need.needsRibbon ? [{ toSpecies: need.toSpecies, iqReq: need.iqReq ?? 0 }] : [],
          )
        : [];
    const otherItems = [
        ...new Set(needs.flatMap(need => (need.need === 'item' && need.item && need.item !== itemId ? [need.item] : []))),
    ];
    return { ready, iq: iqNeeds, otherItems };
}
