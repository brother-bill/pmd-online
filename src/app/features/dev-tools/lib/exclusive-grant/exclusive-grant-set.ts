import type { ItemDef } from '../../../../shared/config/item-registry';
import { EXCLUSIVE_ROW_KINDS } from '../../../../shared/config/exclusive-items/exclusive-item-defs';
import type { ExclusiveType } from '../../../../shared/config/exclusive-items/exclusive-effects';

/**
 * The exclusive items the Dev tools hub grants (doc 88 §8 EX-1g, parent
 * #7091), for testing them before EX-2 to EX-5 give players a way to get
 * one. A small fixed set, not the 667 rows: one item per effect kind with
 * rows (EX-1's ten and those EX-6 wires, `EXCLUSIVE_ROW_KINDS`), then one
 * whole type family and one species line, so a tester can see a family's
 * tiers and a line's items side by side.
 *
 * It is read from the registry rows that carry `exclusive`, so it never
 * names a row that does not exist: the Grass family's Gem and Globe
 * (`weatherSpeed`, `typeGuard`) and Strike Ruff (`thrownGuard`) have no
 * row yet, and join the grant on their own when EX-3 and EX-6 build their
 * rows.
 */

/** The type family granted whole: Grass Silk, Grass Dust, Grass Gem, Soothe Globe. */
export const GRANT_TYPE_FAMILY: ExclusiveType = 'Grass';

/** The species line granted whole: every item for Scizor (Scyther's and Scizor's). */
export const GRANT_SPECIES_LINE = 'Scizor';

/** A registry row that is an exclusive item, with its facts. */
type ExclusiveRow = ItemDef & { exclusive: NonNullable<ItemDef['exclusive']> };

/**
 * The ids to grant, each once: the first row of every kind with rows
 * (`EXCLUSIVE_ROW_KINDS`), then every row of the type family or the
 * species line, in the registry's order.
 */
export function exclusiveGrantSet(registry: Readonly<Record<string, ItemDef>>): string[] {
    const rows = Object.values(registry).filter((def): def is ExclusiveRow => def.exclusive !== undefined);
    const ids = new Set<string>();
    for (const kind of EXCLUSIVE_ROW_KINDS) {
        const first = rows.find(row => row.exclusive.effect.kind === kind);
        if (first) ids.add(first.id);
    }
    for (const row of rows) {
        const who = row.exclusive.appliesTo;
        if ('type' in who ? who.type === GRANT_TYPE_FAMILY : who.species.includes(GRANT_SPECIES_LINE)) {
            ids.add(row.id);
        }
    }
    return [...ids];
}
