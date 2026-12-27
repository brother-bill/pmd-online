import type { PlayerCard } from '@singularity/pmd-contracts';
import type { ChatService } from '../../../multiplayer/services/chat.service';

/**
 * Whom this player never sees in the Guild's corner or among its homes:
 * whoever they blocked, and whoever they muted. A mute goes by the name it
 * was made on, a pseudonym in Zosma and a team name in a party.
 */
export function hiddenGuildmates(
    blocks: readonly Pick<PlayerCard, 'userId'>[],
    chat: Pick<ChatService, 'isMuted'>,
): (player: PlayerCard) => boolean {
    const blocked = new Set(blocks.map(player => player.userId));
    return player => blocked.has(player.userId) || chat.isMuted(player.alias) || (!!player.teamName && chat.isMuted(player.teamName));
}
