import type { Specie, TypeName } from '@pkmn/data';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { PMD_EVOLUTIONS, type EvoReq } from './pmd-evolution.generated';
import { getItemDef } from '../../../../shared/config/item-registry';

/**
 * Evolution conditions (design doc 12 + doc 16): PMD-faithful — only at the
 * hub's Luminous Spring, never mid-dungeon. The generated PMD table
 * (PMD_EVOLUTIONS) is a BRANCHING list of EoS requirements per species —
 * level / gender / item / IQ / move — and wins over @pkmn for its targets.
 * Species not in the table (gen 5+) fall back to @pkmn: level → level, anything
 * else → the generic Luminous Ribbon.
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

    // @pkmn fallback for evolutions the PMD table doesn't cover (gen 5+).
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        if (!evolved) continue;
        if (evolved.name !== evolved.baseSpecies) continue; // base formes only
        if (handled.has(evolved.name)) continue;
        edges.push({ evolved, req: null });
    }
    return edges;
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
 */
export function evolutionOptionsFor(
    species: string,
    level: number,
    ribbonsInBag: number,
    iq = 0,
    bagItemIds: readonly string[] = [],
    moves: readonly string[] = [],
    gender?: 'M' | 'F',
): EvolutionOption[] {
    const ctx: EvoContext = { level, iq, ribbonsInBag, bagItemIds, moves, gender };
    const options: EvolutionOption[] = [];
    for (const { evolved, req } of evolutionEdges(species)) {
        const meta = req ? evalReq(req, ctx) : fallbackMeta(evolved, level, ribbonsInBag);
        if (meta) {
            options.push({
                toSpecies: evolved.name,
                toDexNo: evolved.num,
                toTypes: [...evolved.types] as TypeName[],
                ...meta,
            });
        }
    }
    return options;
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
 *  - `move`: a move it must know, from a level on.
 *
 * Plain level evolutions (and the level-gated gender ones) are left out:
 * the level is the whole requirement and the team menu already shows it.
 * An edge this member can NEVER take (its gender is the wrong one) is left
 * out too, rather than listed as something to work toward.
 */
export interface EvolutionNeed {
    toSpecies: string;
    toDexNo: number;
    need: 'item' | 'iq' | 'ribbon' | 'move';
    /** item: the evolution item's id. */
    item?: string;
    /** iq: the IQ it must reach. */
    iqReq?: number;
    /** iq: it also takes a Luminous Ribbon. */
    needsRibbon?: boolean;
    /** move: the move it must know, and the level it must be at least. */
    move?: string;
    level?: number;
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
): EvolutionNeed[] {
    const ctx: EvoContext = { level, iq, ribbonsInBag, bagItemIds, moves, gender };
    const needs: EvolutionNeed[] = [];
    for (const { evolved, req } of evolutionEdges(species)) {
        const ready = req ? evalReq(req, ctx) : fallbackMeta(evolved, level, ribbonsInBag);
        if (ready) continue;
        const need = req ? needOf(req, gender) : evolved.evoLevel ? undefined : { need: 'ribbon' as const };
        if (need) needs.push({ toSpecies: evolved.name, toDexNo: evolved.num, ...need });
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
