import { ingredientName, isKitchenIngredient } from '../../config/cafe/recipes.config';
import { getFurniturePiece } from '../../config/furniture-registry';
import { ITEM_REGISTRY, getItemDef } from '../../config/item-registry';
import { getSwatchDef } from '../../config/swatch-registry';
import { registryItemId } from '../../config/treasure-box.config';
import type { LogLine, Translate } from '../log-line/log-line-model';

/**
 * An item's name in the player's language (owner 2026-12-21, #7288): THE way
 * to show one. `ItemDef.name` stays English and is an identifier as much as
 * a label: Natural Gift looks its type up by it (`naturalGiftFor`) and a
 * saved correction stores it, so it is never translated in place.
 *
 * The rows are `item_names.*`:
 *
 *  - `id.<itemId>` for everything without a rule below;
 *  - `tm`, one template: the move in it stays English (owner);
 *  - `wallpaper` / `floor`, one template each, around the swatch's own
 *    `themeKey`;
 *  - `kitchen.<id>` for the ingredients only the café has.
 *
 * A piece of furniture is `FurniturePiece.nameKey`, the row the home editor
 * already reads. An Explorers of Sky exclusive item has an `id.<itemId>` row
 * like any other: doc 88 §2.6 says where its Spanish name comes from.
 */

/** An item name before translation. Narrower than `LogLine`: a param is plain text or one nested line. */
export interface ItemNameLine extends LogLine {
    readonly params?: Record<string, string | ItemNameLine>;
}

/** The languages whose pack has the `item_names` rows. Japanese shows the English ones. */
const ITEM_NAME_LANGUAGES: readonly string[] = ['es'];

/** The registry's English name, the kitchen's own, or the id when nothing knows it. */
const englishName = ingredientName;

/** An item's name as a line to resolve at render time, or its plain English name when it has no row. */
export function itemNameLine(id: string): ItemNameLine | string {
    if (isKitchenIngredient(id)) return { key: `item_names.kitchen.${id}` };
    const def = getItemDef(id);
    if (!def) return englishName(id);
    if (def.effect.kind === 'teach-move') return { key: 'item_names.tm', params: { move: def.effect.move } };
    const swatch = getSwatchDef(id);
    if (swatch) {
        return {
            key: swatch.section === 'wall' ? 'item_names.wallpaper' : 'item_names.floor',
            params: { theme: { key: swatch.themeKey } },
        };
    }
    const furniture = getFurniturePiece(id);
    return { key: furniture ? furniture.nameKey : `item_names.id.${registryItemId(id)}` };
}

/** The line as text, or null when `t` hands back a key: the pack has no such row. */
function resolve(line: ItemNameLine, t: Translate): string | null {
    const flat: Record<string, string> = {};
    for (const [name, value] of Object.entries(line.params ?? {})) {
        const text = typeof value === 'string' ? value : resolve(value, t);
        if (text === null) return null;
        flat[name] = text;
    }
    const text = line.params ? t(line.key, flat) : t(line.key);
    return text === line.key ? null : text;
}

/**
 * An item's name, resolved. A key that comes back untranslated (a pack from
 * the deploy before, a spec's mocked `t`) shows the English name instead.
 */
export function itemNameText(id: string, t: Translate): string {
    const line = itemNameLine(id);
    return typeof line === 'string' ? line : (resolve(line, t) ?? englishName(id));
}

/**
 * A café ingredient's name in the player's language: `ingredientName`
 * (`recipes.config.ts`), translated. It lives here because that file cannot
 * import this one back. No ingredient is a TM or a swatch, so its row takes
 * no params, and a key-only `t` will do.
 */
export function ingredientNameText(item: string, t: (key: string) => string): string {
    return itemNameText(item, t);
}

let idsByEnglishName: ReadonlyMap<string, string> | null = null;

/**
 * The item each English name belongs to, built once. The garden's Lucky
 * Charm and Chansey's exclusive one share a name in English and not in
 * Spanish, so the item that is not exclusive answers for it.
 */
function idByEnglishName(name: string): string | undefined {
    if (!idsByEnglishName) {
        const ids = new Map<string, string>();
        for (const def of Object.values(ITEM_REGISTRY)) {
            if (def.category !== 'exclusive' || !ids.has(def.name)) ids.set(def.name, def.id);
        }
        idsByEnglishName = ids;
    }
    return idsByEnglishName.get(name);
}

/**
 * The translated name for an exact English registry name, for text that was
 * stored with the name in it (the dungeon log, a saved correction). Anything
 * else comes back unchanged.
 */
export function itemNameFromEnglish(name: string, t: Translate): string {
    const id = idByEnglishName(name);
    return id === undefined ? name : itemNameText(id, t);
}

/**
 * The `lang` attribute an item's name needs on a page in `lang` (WCAG 3.1.2):
 * `'en'` when the name shown there is English, null when it is the page's own
 * language. Furniture has its names in every pack.
 */
export function itemNameLang(id: string, lang: string): 'en' | null {
    if (lang === 'en') return null;
    if (typeof itemNameLine(id) === 'string') return 'en';
    return ITEM_NAME_LANGUAGES.includes(lang) || getFurniturePiece(id) ? null : 'en';
}
