/**
 * Where a 2D particle sheet's picture is, relative to the CDN's root: what a
 * view's texture loader is handed. A file of its own, apart from
 * `particle-flipbook.ts`, so a view that only names a sheet's picture (the
 * camp, whose flipbooks all ride lazy chunks) carries none of the flipbook.
 */
export function particleSheetPath(sheet: { readonly image: string }): string {
    return `particle/${sheet.image}`;
}
