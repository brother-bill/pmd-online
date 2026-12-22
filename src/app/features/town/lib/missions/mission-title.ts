import { missionVariantOf, type Mission, type MissionVariant } from '@singularity/pmd-contracts';
import { getItemDef } from '../../../../shared/config/item-registry';
import { localizeMissionClient } from '../../../dungeon/lib/rescue-code/rescue-code-client';

/** A translation lookup: the key's text with `params` filled in. */
export type MissionTitleText = (key: string, params?: Record<string, string | number>) => string;

/** Each special job's title (#7152), in place of its base type's. */
const VARIANT_TITLE_KEYS: Readonly<Record<MissionVariant, string>> = {
    'bodyguard': 'story.board.mission-title.bodyguard',
    'treasure-hunt': 'story.board.mission-title.treasure-hunt',
    'thief': 'story.board.mission-title.thief',
    'monster-house': 'story.board.mission-title.monster-house',
    'impostor': 'story.board.mission-title.impostor',
};

/** A mission's client as the player reads it (rescue codes store English). */
export function missionClientName(mission: Mission, t: MissionTitleText): string {
    return localizeMissionClient(mission.client, t);
}

/**
 * A board job's title as the bulletin board shows it ("Help Pichu find an
 * Oran Berry"), and as the square's turn-in summary names the job
 * (doc 82 §8). Item names come from the registry (English, by design).
 */
export function missionTitle(mission: Mission, t: MissionTitleText): string {
    const variant = missionVariantOf(mission);
    if (variant) {
        return t(VARIANT_TITLE_KEYS[variant], { client: missionClientName(mission, t), target: mission.target ?? '' });
    }
    const item = (itemId?: string): string => (itemId && getItemDef(itemId)?.name) || itemId || '';
    switch (mission.type) {
        case 'rescue':
            return t('story.board.mission-title.rescue', { client: missionClientName(mission, t), target: mission.target ?? '' });
        case 'defeat-outlaw':
            return t('story.board.mission-title.defeat-outlaw', { target: mission.target ?? '' });
        case 'find-item':
            return t('story.board.mission-title.find-item', { client: missionClientName(mission, t), item: item(mission.target) });
        case 'deliver-item':
            return t('story.board.mission-title.deliver-item', { client: missionClientName(mission, t), item: item(mission.target) });
        case 'escort':
            return t('story.board.mission-title.escort', { client: missionClientName(mission, t) });
    }
}
