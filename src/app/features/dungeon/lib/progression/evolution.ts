import type { Specie, TypeName } from '@pkmn/data';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { PMD_EVOLUTIONS, type EvoReq } from './pmd-evolution.generated';
import { getItemDef } from '../../../../shared/config/item-registry';
import { formRegionOf, regionalSpringFor } from './regional-evolution';
import { evolutionHourAt, type EvolutionHour } from './evolution-hours';

/**
 * Evolution conditions (design doc 12 + doc 16): PMD-faithful — only at the
 * hub's Luminous Spring, never mid-dungeon. The generated PMD table
 * (PMD_EVOLUTIONS) is a BRANCHING list of EoS requirements per species —
 * level / gender / item / IQ / move — and wins over @pkmn for its targets.
 * Species not in the table (gen 5+) fall back to @pkmn: level → level, anything
 * else → the generic Luminous Ribbon. A fallback target only one gender can
 * be is that gender's alone (`fallbackGender`): Salazzle is a female
 * Salandit's, and an Espurr, a Lechonk and a Basculin-White-Striped each
 * become the form of their gender (Meowstic, or Meowstic-F).
 *
 * A regional form evolves into the next regional form of its own region at
 * any Spring, like any other Pokémon (owner, 2026-12-10, #6340): Vulpix-Alola
 * into Ninetales-Alola, Zigzagoon-Galar into Linoone-Galar, on the fallback
 * above (the game has no Ice Stone or Galarica Cuff, so those take the
 * Ribbon). Those edges are usual edges, so the Guild Register carries them.
 *
 * A usual form evolving into a regional one (Pikachu into Raichu-Alola,
 * Cubone into Marowak-Alola) stays closed at the town's Spring: it happens
 * only at the Spring in that form's region (`regional-evolution.ts`), on the
 * same requirement as its usual form where Explorers of Sky has one
 * (Pikachu's Thunder Stone, Cubone's level 28), and otherwise on the
 * fallback above, read off the form itself. The Guild Register carries
 * those edges without their region (#6996), so a registered Pokémon takes
 * them too; which region is the Spring's to enforce.
 *
 * A few evolutions depend on the game clock's hour (`HOUR_EVOLUTIONS`,
 * owner 2026-12-14): a Rockruff becomes Lycanroc (Midday Form) by day,
 * Lycanroc-Dusk at dusk and Lycanroc-Midnight at night, each at the level
 * @pkmn gives (25). The hour is read from `EvolutionSite.at`, an instant the
 * caller passes, so the rule never reads a clock itself.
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
    condition: 'level' | 'iq' | 'item' | 'ribbon' | 'time';
    /** For level/gender/move/time conditions: the level that gates it (informational). */
    evoLevel?: number;
    /** For IQ conditions: the IQ that gates it (informational). */
    iqReq?: number;
    /** For item conditions: the evolution-item id consumed (and its display name). */
    evoItem?: string;
    evoItemName?: string;
    /** A regional form: the game region whose Spring offers it (`REGIONAL_SPRINGS`). */
    regionId?: string;
    /** For the `time` condition: the stretch of the game clock it is open in (`EvolutionHour`). */
    hour?: EvolutionHour;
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
    /**
     * When: the game clock's instant (the town sky's, `TownLightingService.now()`),
     * which decides an evolution that depends on the hour (`HOUR_EVOLUTIONS`).
     * Absent: no such evolution is on offer, and each is a `time` need.
     */
    at?: Date;
}

/**
 * The evolutions the game clock's hour decides, by the @pkmn id of the
 * species that evolves, then target: Rockruff's three Lycanroc forms (owner,
 * 2026-12-14; main series: Midday by day, Midnight at night, Dusk in the
 * evening). These, a regional line's own and a female's own form
 * (`isFemaleForme`) are the alt formes `evolutionEdges` lets through; @pkmn
 * files Lycanroc-Dusk under Rockruff-Dusk (an Own Tempo Rockruff, which this
 * game has no way to tell apart), so it is added here rather than read from
 * `evos`.
 */
const HOUR_EVOLUTIONS: Readonly<Record<string, Readonly<Record<string, EvolutionHour>>>> = {
    rockruff: { Lycanroc: 'day', 'Lycanroc-Dusk': 'dusk', 'Lycanroc-Midnight': 'night' },
};

/**
 * The stretch of the game clock `from` → `to` is tied to (`HOUR_EVOLUTIONS`),
 * or undefined for an evolution the hour does not decide. For the wiki's
 * words and anything else that describes a step without a member to test.
 */
export function evolutionHourOf(from: string, to: string): EvolutionHour | undefined {
    const gen = pmdGenerations.get(9);
    const id = gen.species.get(from)?.id;
    const target = gen.species.get(to)?.name;
    return id && target ? HOUR_EVOLUTIONS[id]?.[target] : undefined;
}

/**
 * The forms of each family the hour decides (`HOUR_EVOLUTIONS`' targets, one
 * group a family): the forms a Pokémon may change between at the Spring
 * (`hourFormSwapFor`). The Guild Register's `REGISTER_FORM_SWAPS` must hold
 * the same groups, or the Spring would offer a change the server refuses;
 * `evolution.spec.ts` holds the two equal.
 */
export function hourFormGroups(): string[][] {
    return Object.values(HOUR_EVOLUTIONS).map(forms => Object.keys(forms));
}

/** A change of form the Spring may offer (`hourFormSwapFor`): the form of `hour`. */
export interface HourFormSwap {
    toSpecies: string;
    toDexNo: number;
    toTypes: TypeName[];
    hour: EvolutionHour;
}

/**
 * The form of the current hour a Pokémon of an hour-decided family may change
 * into, free and as often as wanted (owner, 2026-12-15, #6651: a Lycanroc
 * becomes the Lycanroc of the hour at the Luminous Spring). Undefined when
 * `species` is not one of `HOUR_EVOLUTIONS`' targets (Rockruff itself
 * evolves, it does not change form), or is already the form of the hour.
 *
 * The hour is the Spring's to enforce: the Guild Register accepts any change
 * inside a `REGISTER_FORM_SWAPS` group (`registerSpeciesChange`) and has no
 * clock to check it against. Pure: the instant is always an argument.
 */
export function hourFormSwapFor(species: string, at: Date): HourFormSwap | undefined {
    const gen = pmdGenerations.get(9);
    const current = gen.species.get(species);
    if (!current) return undefined;
    const family = Object.values(HOUR_EVOLUTIONS).find(forms => Object.hasOwn(forms, current.name));
    if (!family) return undefined;
    const hour = evolutionHourAt(at);
    const formName = Object.keys(family).find(name => family[name] === hour);
    const form = formName ? gen.species.get(formName) : undefined;
    if (!form || form.name === current.name) return undefined;
    return { toSpecies: form.name, toDexNo: form.num, toTypes: [...form.types] as TypeName[], hour };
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
    /** An evolution tied to the game clock: the stretch of it the edge is open in (`HOUR_EVOLUTIONS`). */
    hour?: EvolutionHour;
    /** The @pkmn fallback's gender rule (`fallbackGender`); the PMD table's is in `req`. */
    gender?: 'M' | 'F';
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

    // The evolutions the hour decides (Rockruff's Lycanroc), alt formes
    // included, in the day's order; the @pkmn walk below skips them.
    for (const [toName, hour] of Object.entries(HOUR_EVOLUTIONS[current.id] ?? {})) {
        const evolved = gen.species.get(toName);
        if (!evolved || handled.has(evolved.name)) continue;
        handled.add(evolved.name);
        edges.push({ evolved, req: null, hour });
    }

    // @pkmn fallback for evolutions the PMD table doesn't cover (gen 5+), and
    // for every regional form's own line (Vulpix-Alola → Ninetales-Alola).
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        if (!evolved) continue;
        const usual = evolved.name === evolved.baseSpecies || sameRegionStep(current, evolved) || isFemaleForme(evolved);
        if (!usual) continue;
        if (handled.has(evolved.name)) continue;
        const gender = fallbackGender(current, evolved);
        edges.push({ evolved, req: null, ...(gender ? { gender } : {}) });
    }
    return edges;
}

/** A species' female form, a species of its own in the dex: Meowstic-F, Oinkologne-F, Basculegion-F. */
function isFemaleForme(species: Specie): boolean {
    return species.forme === 'F' && species.gender === 'F';
}

/**
 * The one gender that may take a fallback edge: the target's, when the
 * target has only one and `from` can be either. Undefined when the edge is
 * open to both, or `from` has no other gender to be.
 */
function fallbackGender(from: Specie, evolved: Specie): 'M' | 'F' | undefined {
    if (from.gender) return undefined;
    return evolved.gender === 'M' || evolved.gender === 'F' ? evolved.gender : undefined;
}

/**
 * The one gender the fallback edge `from` → `to` is open to, or undefined
 * (`fallbackGender`; the PMD table's own are in `PMD_EVOLUTIONS`). For the
 * wiki's words, as `evolutionHourOf` is.
 */
export function evolutionGenderOf(from: string, to: string): 'M' | 'F' | undefined {
    return springEdges(from).find(edge => edge.evolved.name === to)?.gender;
}

/**
 * This member's gender can never take the edge, so it is neither offered
 * nor listed as a need.
 *
 * A Pokémon with no gender on record (a save from before genders were kept)
 * still takes a fallback edge into a male form, as it always could: an
 * Espurr would otherwise have no evolution left. A female's edge asks for a
 * female, as Combee's does.
 */
function wrongGender(edge: EvolutionEdge, gender: 'M' | 'F' | undefined): boolean {
    if (edge.req) return edge.req.method === 'item' && !!edge.req.gender && gender !== edge.req.gender;
    if (edge.gender === 'F') return gender !== 'F';
    return edge.gender === 'M' && gender === 'F';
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
 * The one test of an edge against a member, for `evolutionOptionsFor` and
 * `evolutionNeedsFor` alike: the member's gender, its requirement (the PMD
 * one, else the fallback's), and for an edge tied to the hour, the game
 * clock in its window too. Undefined when it is not satisfied.
 */
function edgeMeta(edge: EvolutionEdge, ctx: EvoContext, site: EvolutionSite): EvoMeta | undefined {
    if (wrongGender(edge, ctx.gender)) return undefined;
    const meta = edge.req ? evalReq(edge.req, ctx) : fallbackMeta(edge.evolved, ctx.level, ctx.ribbonsInBag);
    if (!edge.hour || !meta) return meta;
    if (!site.at || evolutionHourAt(site.at) !== edge.hour) return undefined;
    return { condition: 'time', evoLevel: meta.evoLevel, hour: edge.hour };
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
        const { evolved, regionId } = edge;
        const meta = edgeMeta(edge, ctx, site);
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
 *    registered Pokémon yet (`EvolutionSite.accepts`);
 *  - `time`: an evolution tied to the game clock (`HOUR_EVOLUTIONS`) whose
 *    hour it is not, or whose level (`level`) the member has not reached:
 *    listed at any level, since the hour is a rule the team menu cannot show.
 *
 * Plain level evolutions (and the level-gated gender ones) are left out:
 * the level is the whole requirement and the team menu already shows it.
 * An edge this member can NEVER take (its gender is the wrong one) is left
 * out too, rather than listed as something to work toward.
 */
export interface EvolutionNeed {
    toSpecies: string;
    toDexNo: number;
    need: 'item' | 'iq' | 'ribbon' | 'move' | 'region' | 'register' | 'time';
    /** item: the evolution item's id. */
    item?: string;
    /** iq: the IQ it must reach. */
    iqReq?: number;
    /** iq: it also takes a Luminous Ribbon. */
    needsRibbon?: boolean;
    /** move: the move it must know; move and time: the level it must be at least. */
    move?: string;
    level?: number;
    /** region: the game region whose Spring offers it. */
    regionId?: string;
    /** time: the stretch of the game clock it is open in. */
    hour?: EvolutionHour;
}

/** The requirement behind one edge this member cannot take yet, or undefined. */
function needOf(req: EvoReq): Omit<EvolutionNeed, 'toSpecies' | 'toDexNo'> | undefined {
    switch (req.method) {
        case 'level':
        case 'gender':
            return undefined;
        case 'item':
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
        const ready = edgeMeta(edge, ctx, site);
        const here = edgeHere(edge, site);
        // A wrong gender is never anything to work toward, here or elsewhere.
        if (wrongGender(edge, gender)) continue;
        if (!edgeAccepted(edge, site)) {
            if (here || ready) needs.push({ ...target, need: 'register' });
            continue;
        }
        if (!here) {
            if (ready && regionId) needs.push({ ...target, need: 'region', regionId });
            continue;
        }
        if (ready) continue;
        if (edge.hour) {
            needs.push({ ...target, need: 'time', hour: edge.hour, ...(evolved.evoLevel ? { level: evolved.evoLevel } : {}) });
            continue;
        }
        const need = req ? needOf(req) : evolved.evoLevel ? undefined : { need: 'ribbon' as const };
        if (need) needs.push({ ...target, ...need });
    }
    return needs;
}

/**
 * Every species `species` can ever become at the town's Luminous Spring,
 * whatever its level, bag or IQ — the edges `evolutionOptionsFor` filters
 * (a regional Spring adds `regionalEvolutionTargets`).
 *
 * This is what the Guild Register learns evolutions from, with
 * `regionalEvolutionTargets`. A registered Pokémon's species is the
 * server's, and evolving it is the one legitimate way that species changes,
 * so api-time accepts a save naming an evolved form only along these edges
 * — shipped to it as `EVOLUTION_EDGES` in `@singularity/pmd-contracts`,
 * generated from here by `scripts/generate-evolution-edges.ts`.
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
 * Kept apart from `evolutionTargets` because these carry a region: the
 * town's Spring never offers one (owner, 2026-12-10). The Guild Register
 * accepts them all the same (#6996): `EVOLUTION_EDGES` is generated from
 * both lists, a regional edge without its region, so a registered Cubone
 * takes Marowak-Alola at the Sealed Coast as an unregistered one does. The
 * `register` need (`EvolutionSite.accepts`) stays as a guard for an edge the
 * register a client talks to has not learned yet.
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
