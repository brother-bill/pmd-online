import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { DeliveryOffer } from '../../../shared/lib/dungeon/turn-system/tile-interaction-handler';
import { ITEM_CONFIGS } from '../../../shared/types/dungeon-item-types';

/**
 * "Give <item> to <client>?" — the deliver job's hand-over
 * (`TurnEngine.onDeliveryOffer`, doc 05).
 *
 * Its own file, like `allyRevivePrompt`, so a spec can open the very prompt
 * the dungeon does without booting the scene. The confirm button NAMES the
 * item ("Give Heal Seed"), because the button is what a screen reader
 * announces on focus and "Yes" says nothing about what leaves the bag.
 *
 * `defaultTo: 'cancel'`: it spends an item and opens on the step that
 * reached the client, so a press already on its way lands on the answer
 * that costs nothing (owner 2026-09-23). Declining is free — the client
 * waits, and walking off and back asks again.
 */
export function deliverPrompt(
    offer: DeliveryOffer,
    t: (key: string, params?: Record<string, unknown>) => string,
): ConfirmData {
    const params = {
        name: offer.species,
        item: ITEM_CONFIGS[offer.itemKey]?.name ?? offer.itemKey,
    };
    return {
        title: t('story.dungeon.deliver.title', params),
        body: t('story.dungeon.deliver.body', params),
        confirmLabel: t('story.dungeon.deliver.give', params),
        cancelLabel: t('story.dungeon.deliver.keep', params),
        defaultTo: 'cancel',
    };
}
