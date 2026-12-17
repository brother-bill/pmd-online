import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import type { EggReceipt } from '../../services/egg.service';
import type { MissionTitleText } from './mission-title';

/**
 * The vault half of a first completion, as api-time mints it
 * (`PostCreditService.creditBoardMission`): the reward's money times
 * `postCreditRate`, plus one item rolled server-side at a high enough
 * difficulty. Said only when the server said it minted one. The board's
 * notice line and the square's turn-in summary both read it.
 */
export function vaultCreditLine(mission: Mission, t: MissionTitleText): string {
    const poke = Math.floor(mission.reward.money * MARKET_CONFIG.postCreditRate);
    return t(
        mission.difficulty >= MARKET_CONFIG.postCreditItemDifficulty ? 'story.board.vault-credit-item' : 'story.board.vault-credit',
        { poke },
    );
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
