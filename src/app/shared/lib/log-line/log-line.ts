/**
 * The dungeon log speaks the player's language (doc 30 §1.7).
 *
 * Every line the turn system produces is a `dungeon.log.*` i18n KEY plus its
 * parameters — never a finished English sentence. The store keeps the pair,
 * and the HUD (chat widget, defeat dialog) resolves it at RENDER time, which
 * is what makes a language switch re-translate scrollback that was written
 * turns ago rather than freezing it in whatever language it was logged in.
 *
 * `shared/` stays Angular-free, so nothing in here can reach ngx-translate:
 * the engine carries an optional `translate` hook for the few places that
 * genuinely need a resolved string in `shared/` (a Phaser floor banner), and
 * everything else hands the key onwards untouched.
 */
import { itemNameFromEnglish } from '../items/item-name';
import { isEntityRef, type LogLine, type LogParamValue, type Translate } from './log-line-model';

export * from './log-line-model';

/**
 * The params that carry an item's English registry name. The engine writes
 * that name, and the party link sends it, so a party on mixed builds still
 * understands every line; it is translated only here, where the line is
 * drawn. A param counts by its NAME, never by its value: a nickname, a
 * species or a move can equal an item's name ("Apple").
 */
const ITEM_PARAMS: ReadonlySet<string> = new Set([
    'item',
    'held',
    'dropped',
    'returned',
    'result',
    // The Mega Stone lines' stone (`mega-floor-hint.ts`).
    'stone',
    // The bag item that stopped a throw (`dungeon.log.item.exclusive-throw-*`).
    'guard',
]);

/**
 * `indefiniteItem` nests the item's name one line down, as this key's `name`.
 * `indefiniteTrap` nests a trap's the same way, and a Wonder Tile is both a
 * trap and an item, so the param the article line sits in tells them apart.
 */
const ARTICLE_KEY = /^dungeon\.log\.article\./;

/** One piece of Kecleon's `items` list: a name, and its count when over one ("Apple ×2"). */
const LISTED_ITEM = /^(.*?)( ×\d+)?$/;

/** A plain string param of the line `key`, with an item's name translated. */
function stringParamText(key: string, param: string, value: string, translate: Translate, ofItem: boolean): string {
    if (ITEM_PARAMS.has(param) || (ofItem && param === 'name' && ARTICLE_KEY.test(key))) {
        return itemNameFromEnglish(value, translate);
    }
    // `dungeon.log.shop.checkout`: every ware held, joined by the engine.
    if (param === 'items') {
        return value
            .split(', ')
            .map(piece => piece.replace(LISTED_ITEM, (_, name: string, count = '') => itemNameFromEnglish(name, translate) + count))
            .join(', ');
    }
    return value;
}

/**
 * Resolve a line to prose. Nested `LogLine` params resolve first, innermost
 * out, so the whole sentence is in one language. Shared by every renderer
 * (chat log, defeat dialog, test API) and by the engine's own `tr`.
 */
export function translateLine(line: LogLine, translate: Translate): string {
    return lineText(line, translate, true);
}

/** `ofItem`: an article line here names an item, not a trap. */
function lineText(line: LogLine, translate: Translate, ofItem: boolean): string {
    if (!line.params) return translate(line.key);
    const flat: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(line.params)) {
        flat[name] = paramText(line.key, name, value, translate, ofItem);
    }
    return translate(line.key, flat);
}

/**
 * The param `name` of the line `key`, as the text it prints: a ref prints its
 * name, a nested line resolves, an item's name is translated.
 */
export function paramText(
    key: string,
    name: string,
    value: LogParamValue,
    translate: Translate,
    ofItem = true,
): string | number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return stringParamText(key, name, value, translate, ofItem);
    return isEntityRef(value) ? value.name : lineText(value, translate, ITEM_PARAMS.has(name));
}
