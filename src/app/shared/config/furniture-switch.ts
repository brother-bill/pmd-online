import { packsOn } from './pack-switch';

let converts = false;

/** Switch the old furniture's conversion on or off for this page, as `usePacks` does the packs: before the app loads. */
export function convertFurniture(convert = true): void {
    converts = convert;
}

/** Whether this page turns the old furniture into the packs' (`furniture-swaps.config.ts`). Never without the packs, whose furniture it gives. */
export function furnitureConverts(): boolean {
    return converts && packsOn();
}
