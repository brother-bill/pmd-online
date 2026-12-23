import { environment } from '../../../environments/environment';

/**
 * The purchased art packs (owner, 2026-12-22): the camps' seasons and
 * houses, the garden's flowers, the furniture, and the rooms and the shop
 * built of them. One switch for all of it: with the packs off, the game
 * stands exactly as it did before them.
 *
 * Their license keeps the files off the public repository and off any public
 * folder. `environment.packsUrl` says where a build finds them: a
 * developer's own computer (`tools/pack-preview/serve.mjs`), the CDN once
 * the owner puts them there, and nowhere (the packs are off) until then.
 *
 * `main.ts` switches them on before the app loads, for some tables read the
 * switch as they are built. A unit spec that wants them calls `usePacks`.
 */
let on = false;

/** Where the packs' files are, with a slash at the end. */
export const PACKS_URL: string = environment.packsUrl || 'http://localhost:8098/';

/** Switch the packs on for this page, where the build knows where they are; `usePacks(false)` switches them off. */
export function usePacks(use = true): void {
    on = use;
}

/** Whether the game stands in the packs' art. */
export function packsOn(): boolean {
    return on;
}

let converts = false;

/** Switch the old furniture's conversion on or off for this page, as `usePacks` does the packs: before the app loads. */
export function convertFurniture(convert = true): void {
    converts = convert;
}

/** Whether this page turns the old furniture into the packs' (`furniture-swaps.config.ts`). Off until the owner has seen it work on a real save. */
export function furnitureConverts(): boolean {
    return converts && on;
}
