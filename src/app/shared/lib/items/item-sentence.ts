import type { Translate } from '../log-line/log-line-model';

/** Stands in for the item while the sentence is translated; no pack holds it. */
const ITEM_SLOT = '\u0000';

/** A translated sentence cut where its item goes. */
export interface ItemSentence {
    before: string;
    after: string;
}

/**
 * The words around the item in the row at `key` (`{{item}}`, or the param
 * `slot` names), so a template can draw the
 * item (its icon and its name) in the place each language gives it. A row
 * without that param comes back whole in `before`.
 */
export function itemSentence(key: string, params: Record<string, string | number>, t: Translate, slot = 'item'): ItemSentence {
    const [before, ...rest] = t(key, { ...params, [slot]: ITEM_SLOT }).split(ITEM_SLOT);
    return { before, after: rest.join('') };
}
