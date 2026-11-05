import { MODEL_REGISTRY, type ModelRow } from '../../config/model-registry';

/**
 * A local preview of model slots that are not shipped yet (#3519): the
 * operator stages a model's tiers in the asset overlay
 * (`?assets=http://localhost:8790`, docs/asset-pipeline.md) and wants to
 * see them in the camp before the upload, without committing the row as
 * shipped. Dev builds and the e2e build's `debugHooks` only; the view never
 * reads it in a production build.
 *
 * `localStorage['pmd:model-preview']` is a comma list of slot ids, each
 * either exact (`scenery_boulder`) or a prefix ending in `*` (`scenery_*`).
 * Each matching row is treated as shipped, with its own path, size, base and
 * tiers, so a staged file loads exactly as the shipped row will. Remove the
 * key (or leave it empty) and every row is the registry's again.
 */
export const MODEL_PREVIEW_KEY = 'pmd:model-preview';

/** Does a slot id match the preview list? */
function matches(id: string, patterns: readonly string[]): boolean {
    return patterns.some(pattern => (pattern.endsWith('*') ? id.startsWith(pattern.slice(0, -1)) : id === pattern));
}

/**
 * The registry with the listed rows shipped, or undefined when the list
 * names none (the library then reads `MODEL_REGISTRY` itself).
 */
export function previewModelRegistry(
    list: string | null | undefined,
    base: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
): Readonly<Record<string, ModelRow>> | undefined {
    const patterns = (list ?? '').split(',').map(part => part.trim()).filter(Boolean);
    if (!patterns.length) return undefined;
    let changed = false;
    const out: Record<string, ModelRow> = {};
    for (const [id, row] of Object.entries(base)) {
        const preview = row.status !== 'shipped' && matches(id, patterns);
        changed ||= preview;
        out[id] = preview ? { ...row, status: 'shipped' } : row;
    }
    return changed ? out : undefined;
}

/** The stored preview list, where storage can be read (a private window may throw); null otherwise. */
export function storedModelPreview(storage: () => Pick<Storage, 'getItem'> | null = () => globalThis.localStorage ?? null): string | null {
    try {
        return storage()?.getItem(MODEL_PREVIEW_KEY) ?? null;
    } catch {
        return null;
    }
}
