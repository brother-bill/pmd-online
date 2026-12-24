import { environment } from '../../../environments/environment';
import { packsOn } from './pack-switch';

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
let yard = false;

/** Where the packs' files are, with a slash at the end. */
export const PACKS_URL: string = environment.packsUrl || 'http://localhost:8098/';

/** The picture of a ware of the rooms (`wareId`); null for one of the outdoor packs, which have none there. */
export function warePicture(ware: string): string | null {
    const [file, name] = ware.split('/');
    return name && file !== 'nature' ? `${PACKS_URL}pack/thumbs/${name}.webp` : null;
}

export { packsOn, usePacks } from './pack-switch';
export { convertFurniture, furnitureConverts } from './furniture-switch';

/**
 * Switch the yard's pieces on or off for this page, as `usePacks` does the
 * packs. They stay off for players until whoever visits a camp is shown them
 * too (owner 2026-12-23, #7720); a developer has a switch.
 */
export function useYardPieces(use = true): void {
    yard = use;
}

/** Whether the packs' pieces may stand outside. Never without the packs. */
export function yardPiecesOn(): boolean {
    return yard && packsOn();
}
