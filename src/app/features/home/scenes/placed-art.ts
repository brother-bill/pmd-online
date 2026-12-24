import type * as Phaser from 'phaser';

import { SceneLoadCancelled, SceneLoadVisit } from '../../../core/scenes/base/scene-load-visit';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { flowerStripTextureKey } from '../lib/flower-strip';
import { FLOWER_SPECIES_DEFS, flowerSpeciesOf } from '../../../shared/config/flower-genetics';
import { propKey } from './interior-set';

/**
 * The still pictures of the pieces that stand somewhere, and of no other:
 * the camp used to fetch every picture of the catalog, some 440 files, on
 * its way in, for a yard that holds a dozen (owner 2026-12-24: "it feels
 * sluggish still to load into the map").
 *
 * An animated row is not here: its PNG is a strip of frames, and comes from
 * the sheet atlas (`ensureAnimatedProp`).
 */
export function placedSheets(placed: readonly Pick<PlacedItem, 'furnitureId'>[]): ReadonlyMap<string, string> {
    const sheets = new Map<string, string>();
    for (const id of new Set(placed.map(item => item.furnitureId))) {
        const def = getFurnitureDef(id);
        if (def?.baseTexture && !def.animated) {
            sheets.set(propKey(def), def.baseTexture);
            // Only the supported 2/4/8-view strips replace a turned piece's
            // legacy rotatedTexture (doc 56 §1.1): the draw path cuts them.
            const turned = def.turnaround && /^Turn[248]_/.test(def.turnaround.sheet) ? def.turnaround.sheet : def.rotatedTexture;
            if (turned) sheets.set(propKey(def, 1), turned);
        }
        // A flower draws one frame of each of its species' two stage strips.
        const species = flowerSpeciesOf(id);
        const strip = species && FLOWER_SPECIES_DEFS[species].stageStrip;
        if (strip) for (const sheet of [strip.base, strip.petals]) sheets.set(flowerStripTextureKey(sheet), sheet);
    }
    return sheets;
}

/**
 * Fetches `placedSheets` into a scene. A picture that did not come is not
 * asked for again by this loader; the scene makes a new one each visit.
 */
export class PlacedArtLoader {
    private readonly missing = new Set<string>();

    constructor(private readonly scene: Phaser.Scene, private readonly urlOf: (path: string) => string) {}

    /** True when a picture came that was not here: whoever drew without it draws again. False for a scene that was left. */
    async load(placed: readonly Pick<PlacedItem, 'furnitureId'>[]): Promise<boolean> {
        const { textures, load } = this.scene;
        const wanted = [...placedSheets(placed)].filter(([key]) => !this.missing.has(key) && !textures.exists(key));
        if (!wanted.length) return false;
        const visit = new SceneLoadVisit(this.scene);
        try {
            visit.check();
            for (const [key, sheet] of wanted) load.image(key, this.urlOf(`objects/${sheet}.png`));
            await visit.start();
            visit.check();
        } catch (error) {
            if (error instanceof SceneLoadCancelled) return false;
            throw error;
        } finally {
            visit.close();
        }
        const came = wanted.filter(([key]) => textures.exists(key) || !this.missing.add(key));
        return came.length > 0;
    }
}
