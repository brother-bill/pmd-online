import type Phaser from 'phaser';
import { getItemDef } from '../../../../shared/config/item-registry';
import { dishTexture, getDish, isCookedStep } from '../../../../shared/config/recipes.config';
import type { DishDef } from '../../../../shared/config/recipes.config';
import { menuIngredients } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenItem, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { cookMenu } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * What a kitchen token LOOKS like (doc 45 §2.3, §4.5): which item texture
 * stands for it, and how the textures get into the registry.
 *
 * A token is not a bag item, but its `itemId` names an `item-registry.ts`
 * row for its art — so an apple on a board is the bag's own apple. A finished
 * dish draws its own `Dish_*` icon (`dishTexture`). The textures load under
 * their own key from `item/<texture>.png`,
 * the dungeon's key and path (`DungeonItemManager`), so a texture already in
 * the registry from a dungeon run is simply reused.
 *
 * Pure except `loadKitchenItemTextures`, so the lookups stay spec-able.
 */

/** The texture key an item id draws with, if the registry knows it. */
export function itemTexture(itemId: string | undefined): string | null {
    return itemId ? (getItemDef(itemId)?.texture ?? null) : null;
}

/**
 * Every texture a service on this menu can show: its ingredients and each
 * dish's icon. A kitchen-only ingredient and a drawn dish (the steak) have
 * none, so nothing is asked for.
 */
export function kitchenTextures(menu: readonly string[]): string[] {
    const textures = menuIngredients(menu).map(itemTexture);
    for (const id of menu) {
        const dish = getDish(id);
        if (dish) textures.push(dishTexture(dish));
    }
    const out: string[] = [];
    for (const texture of textures) {
        if (texture && !out.includes(texture)) out.push(texture);
    }
    return out;
}

/** The raw ingredient ids inside a token, flattened and sorted (a multiset key). */
function ingredientsOf(state: KitchenState, item: KitchenItem): string[] {
    const out: string[] = [];
    for (const id of item.contents ?? []) {
        const inner = state.items[id];
        if (!inner) continue;
        if (inner.kind === 'ing') out.push(inner.itemId ?? '');
        else out.push(...ingredientsOf(state, inner));
    }
    return out.sort();
}

function sameItems(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * The menu dish a bottle or a cooked mix IS, by what went into it — so a
 * finished Oran Stew on a plate shows the stew's icon rather than three
 * loose berries. Null for a mix no dish on the menu matches (it never
 * reaches a plate — the machine refuses it — but a view must not throw).
 */
export function dishOfVessel(state: KitchenState, item: KitchenItem): DishDef | null {
    if (item.kind !== 'bottle' && item.kind !== 'mix') return null;
    const inside = ingredientsOf(state, item);
    for (const id of cookMenu(state)) {
        const dish = getDish(id);
        if (!dish) continue;
        for (const component of dish.components) {
            if (!isCookedStep(component) || component.vessel !== item.vessel) continue;
            if (sameItems(component.of.map(step => step.item).sort(), inside)) return dish;
        }
    }
    return null;
}

/** The texture a token's own picture uses: an ingredient's, or a finished vessel dish's icon. */
export function tokenTexture(state: KitchenState, item: KitchenItem): string | null {
    if (item.kind === 'ing') return itemTexture(item.itemId);
    const dish = dishOfVessel(state, item);
    return dish ? dishTexture(dish) : null;
}

/** The narrow slice of `AssetService` a load needs. */
export interface AssetUrls {
    getAssetUrl(path: string): string;
}

/**
 * Queue the textures the registry lacks and start the loader. Fire and
 * forget: until a texture lands its token draws as a primitive, so a slow
 * CDN is a plainer kitchen, never a broken one.
 */
export function loadKitchenItemTextures(scene: Phaser.Scene, textures: readonly string[], assets: AssetUrls): void {
    let queued = 0;
    for (const texture of textures) {
        if (scene.textures.exists(texture)) continue;
        scene.load.image(texture, assets.getAssetUrl(`item/${texture}.png`));
        queued += 1;
    }
    if (queued > 0 && !scene.load.isLoading()) scene.load.start();
}
