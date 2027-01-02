import type { CollapseLosses } from '../../../core/services/save/collapse-hands';
import { BALANCE } from '../../../shared/config/balance.config';
import { itemNameText } from '../../../shared/lib/items/item-name';

type Translate = (key: string, params?: Record<string, string>) => string;

/**
 * A question that names what a collapse costs, with the one sentence on held
 * items after it while a collapse takes them (`BALANCE.collapseTakesHeldItems`).
 * Every such question goes through here, so the rule is worded once: the whole
 * of it is the wiki's "Ending a run", which the sentence names.
 */
export function withHeldAtRisk(body: string, t: Translate): string {
    if (!BALANCE.collapseTakesHeldItems) return body;
    return `${body} ${t('story.rescue.held-at-risk', { pct: String(Math.round(BALANCE.collapseItemLossPct * 100)) })}`;
}

/** What a collapse settled in town took from the team's hands, as sentences; empty for nothing. */
export function heldLostText({ hands, fusions }: CollapseLosses, t: Translate): string {
    const itemName = (itemId: string) => itemNameText(itemId, (key, params) => t(key, params as Record<string, string>));
    const items = hands.map(({ itemId, name }) => (name ? `${itemName(itemId)} (${name})` : itemName(itemId)));
    return [
        ...(items.length > 0 ? [t('story.rescue.ended.held-lost', { items: items.join(', ') })] : []),
        ...fusions.map(({ itemId, name, partner }) => t('story.rescue.ended.fusion-ended', { item: itemName(itemId), name, partner })),
    ].join(' ');
}
