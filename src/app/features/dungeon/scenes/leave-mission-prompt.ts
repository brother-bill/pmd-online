import { missionVariantOf, type Mission } from '@singularity/pmd-contracts';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { itemNameText } from '../../../shared/lib/items/item-name';
import { ITEM_CONFIGS } from '../../../shared/types/dungeon-item-types';

/**
 * "Your mission here isn't done. Leave anyway?" — asked on the way off a
 * floor that still holds an unfinished objective
 * (`TurnEngine.onLeaveUnfinishedMission`, owner 2026-10-05).
 *
 * Its own file, like `deliverPrompt`, so a spec can open the very prompt the
 * dungeon does without booting the scene. The body NAMES what is left —
 * the client to rescue or deliver to, the outlaw, the item, a bodyguard
 * job's attacker, a treasure hunt's box — because "your
 * mission" alone does not say which of three accepted jobs it means.
 *
 * `defaultTo: 'cancel'`: it opens on the step that reached the stairs, and
 * the floor cannot be come back to, so a press already on its way lands on
 * the answer that keeps the job.
 */
export function leaveMissionPrompt(
    missions: readonly Mission[],
    t: (key: string, params?: Record<string, unknown>) => string,
): ConfirmData {
    const jobs = missions.map(mission => objectiveName(mission, t)).join(', ');
    return {
        title: t('story.dungeon.leaveMission.title'),
        body: t('story.dungeon.leaveMission.body', { jobs }),
        confirmLabel: t('story.dungeon.leaveMission.leave'),
        cancelLabel: t('story.dungeon.leaveMission.stay'),
        defaultTo: 'cancel',
    };
}

/** What the player is looking for on the floor: a Pokémon or an item. */
function objectiveName(mission: Mission, t: (key: string, params?: Record<string, unknown>) => string): string {
    const variant = missionVariantOf(mission);
    if (variant === 'bodyguard') return mission.target ?? mission.client;
    if (variant === 'treasure-hunt' && mission.target) return itemNameText(mission.target, t);
    switch (mission.type) {
        case 'rescue':
            return mission.target ?? mission.client;
        case 'defeat-outlaw':
            return mission.target ?? mission.client;
        case 'find-item':
            return (mission.target && ITEM_CONFIGS[mission.target]?.name) || mission.target || mission.client;
        default:
            return mission.client;
    }
}
