import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import type { EggReceipt } from '../../services/egg.service';
import { postCreditLine, postCreditPoke } from '../../services/mission-turn-in/mission-turn-in.service';
import type { TurnInPaid } from '../../services/mission-turn-in/mission-turn-in.service';
import type { MissionTitleText } from './mission-title';

/**
 * The vault half of a first completion, as api-time mints it
 * (`PostCreditService.creditBoardMission`): `postCreditPoke`, plus one
 * item rolled server-side at a high enough difficulty. Said only when the server said it minted one. The board's
 * notice line and the square's turn-in summary both read it.
 */
export function vaultCreditLine(mission: Mission, t: MissionTitleText): string {
    const poke = postCreditPoke(mission);
    return t(
        mission.difficulty >= MARKET_CONFIG.postCreditItemDifficulty ? 'story.board.vault-credit-item' : 'story.board.vault-credit',
        { poke },
    );
}

/**
 * What a paid turn-in says of the Post Vault (doc 100 §6): what the server
 * says it paid, or why it paid nothing. A daily notice hard enough to mint an
 * item names that too. An older server says neither, so a first completion
 * reads as it always did (`vaultCreditLine`), and anything else says nothing.
 */
export function turnInCreditLine(
    paid: Pick<TurnInPaid, 'mission' | 'vaultCredited' | 'postCredit'>,
    t: MissionTitleText,
): string {
    const { mission, postCredit } = paid;
    if (!postCredit) return paid.vaultCredited ? vaultCreditLine(mission, t) : '';
    return postCredit.paid > 0 && mission.kind === 'daily' && mission.difficulty >= MARKET_CONFIG.postCreditItemDifficulty
        ? t('story.board.vault-credit-item', { poke: postCredit.paid })
        : postCreditLine(postCredit, t);
}

/**
 * A turn-in's Egg sentence (doc 91 §3.1, §3.4): in the bag, in the Eggs tab
 * because the bag was full, or none because one is already held. An Egg
 * received before, or none at all, says nothing ('').
 */
export function eggReceiptLine(receipt: EggReceipt | null, t: MissionTitleText): string {
    switch (receipt) {
        case 'bag':
            return t('story.board.egg.received');
        case 'storage':
            return t('story.board.egg.received-storage');
        case 'holding':
            return t('story.board.egg.not-received');
        default:
            return '';
    }
}
