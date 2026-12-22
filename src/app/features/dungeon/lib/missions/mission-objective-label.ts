import { missionVariantOf, type Mission } from '@singularity/pmd-contracts';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';

/** A translation lookup: the key's text with `params` filled in. */
type ObjectiveText = (key: string, params?: Record<string, string | number>) => string;

/**
 * A job's line in the HUD tracker ("Rescue Caterpie on B3F"). `floor` is the
 * floor it is staged on (`DungeonScene.missionFloor`), not its raw
 * `targetFloor`.
 *
 * Species and item names are params; the floor code is the pack's ("B3F",
 * "S3"). A special job (#7152) says what it asks for in place of its base
 * type's line.
 */
export function missionObjectiveLabel(mission: Mission, floor: number, t: ObjectiveText): string {
    const target = mission.target ?? '';
    switch (missionVariantOf(mission)) {
        case 'bodyguard':
            return t('dungeon.hud.tracker.objective.bodyguard', { name: mission.client, target, floor });
        case 'treasure-hunt':
            return t('dungeon.hud.tracker.objective.treasure-hunt', { item: itemNameText(target, t), floor });
        case 'thief':
            return t('dungeon.hud.tracker.objective.thief', { name: target, floor });
        case 'monster-house':
            return t('dungeon.hud.tracker.objective.monster-house', { name: target, floor });
        case 'impostor':
            return t('dungeon.hud.tracker.objective.impostor', { name: target, floor });
        case undefined:
            return baseObjectiveLabel(mission, floor, t);
    }
}

/** The line of a job with no variant, by its type. */
function baseObjectiveLabel(mission: Mission, floor: number, t: ObjectiveText): string {
    const itemName = (key?: string): string =>
        (key && ITEM_CONFIGS[key]?.name) || key || t('dungeon.hud.tracker.objective.item-unknown');
    switch (mission.type) {
        case 'rescue':
            return t('dungeon.hud.tracker.objective.rescue', { name: mission.target ?? mission.client, floor });
        case 'defeat-outlaw':
            return t('dungeon.hud.tracker.objective.defeat-outlaw', { name: mission.target ?? '', floor });
        case 'deliver-item':
            return t('dungeon.hud.tracker.objective.deliver-item', {
                item: itemName(mission.target),
                name: mission.client,
                floor,
            });
        case 'find-item':
            return t('dungeon.hud.tracker.objective.find-item', { item: itemName(mission.target), floor });
        case 'escort':
            return t('dungeon.hud.tracker.objective.escort', { name: mission.client, floor });
        default:
            return t('dungeon.hud.tracker.objective.other', { floor });
    }
}
