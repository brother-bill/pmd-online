import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';

/**
 * The `objects/` manifest key for a Decorations entry.
 *
 * PMDO names the entity (`Flowers_Town_1`, `Stump_Chair`); the sheet family
 * suffixes it by how the art mirrors (`.Flip` for the ones with a flipped
 * twin, `.None` otherwise). Asked of the live manifest rather than tabled,
 * so a re-cut sheet that changes suffix costs no code change and an unknown
 * decoration costs nothing at all — no request, no 404, no console noise.
 */
export function objectSheetFor(loader: Pick<SheetLoaderService, 'exists'>, name: string): string | null {
    if (!name) return null;
    for (const key of [name, `${name}.Flip`, `${name}.None`]) {
        if (loader.exists('objects', key)) return key;
    }
    return null;
}
