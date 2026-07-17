import type { TypeName } from '@pkmn/data';
import { pmdGenerations } from '../../pokemon-data';
import { PMD_EVOLUTIONS, type EvoReq } from './pmd-evolution.generated';
import { getItemDef } from '../../../config/item-registry';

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
    const gen = pmdGenerations.get(9);
    const current = gen.species.get(species);
    if (!current) return [];

    const options: EvolutionOption[] = [];
    const handled = new Set<string>();
    const ctx: EvoContext = { level, iq, ribbonsInBag, bagItemIds, moves, gender };

    // PMD-authentic branching evolutions (gen 1-4) — authoritative for their targets.
    for (const req of PMD_EVOLUTIONS[current.id] ?? []) {
        handled.add(req.to); // known target: suppress the @pkmn ribbon fallback for it
        const evolved = gen.species.get(req.to);
        if (!evolved) continue;
        const meta = evalReq(req, ctx);
        if (meta) {
            options.push({
                toSpecies: evolved.name,
                toDexNo: evolved.num,
                toTypes: [...evolved.types] as TypeName[],
                ...meta,
            });
        }
    }

    // @pkmn fallback for evolutions the PMD table doesn't cover (gen 5+).
    for (const evoName of current.evos ?? []) {
        const evolved = gen.species.get(evoName);
        if (!evolved) continue;
        if (evolved.name !== evolved.baseSpecies) continue; // base formes only
        if (handled.has(evolved.name)) continue;

        if (evolved.evoLevel) {
            if (level >= evolved.evoLevel) {
                options.push({
                    toSpecies: evolved.name,
                    toDexNo: evolved.num,
                    toTypes: [...evolved.types] as TypeName[],
                    condition: 'level',
                    evoLevel: evolved.evoLevel,
                });
            }
        } else if (ribbonsInBag > 0) {
            options.push({
                toSpecies: evolved.name,
                toDexNo: evolved.num,
                toTypes: [...evolved.types] as TypeName[],
                condition: 'ribbon',
            });
        }
    }
    return options;
}
