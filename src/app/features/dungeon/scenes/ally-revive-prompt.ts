import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { getItemDef } from '../../../shared/config/item-registry';

/**
 * The Reviver Seed question for a fainted ALLY (`TurnEngine.onConfirmAllyRevive`).
 *
 * Its own file so the spec that pins its safe default opens the very prompt
 * the dungeon does, without booting the scene.
 *
 * `defaultTo: 'cancel'`: it opens on the beat the ally falls, mid-fight, and
 * a press that reaches it unread must land on the answer that costs nothing
 * (owner 2026-09-23 — a seed spent on a "no"). `DialogService.confirm` also
 * refuses the attack press still held when it opens (`ConfirmGrace`).
 */
export function allyRevivePrompt(
    speciesName: string,
    t: (key: string, params?: Record<string, unknown>) => string,
): ConfirmData {
    // The seed's name is a registry name (English by design for now).
    const params = { name: speciesName, item: getItemDef('reviver_seed')?.name ?? 'Reviver Seed' };
    return {
        title: t('story.dungeon.allyRevive.title', params),
        body: t('story.dungeon.allyRevive.body', params),
        confirmLabel: t('story.dungeon.allyRevive.confirm', params),
        cancelLabel: t('story.dungeon.allyRevive.cancel', params),
        defaultTo: 'cancel',
    };
}
