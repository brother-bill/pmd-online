/**
 * How deep a daily job points and what depth pays, for the wiki's bulletin
 * board topic. Every number is read from the generator the board and the
 * server both run (`rollDeepTargetFloor`, `rollBoardReward` in pmd-contracts).
 *
 * Language-free, as `floor-generation.ts` is: each line is a key of
 * `story.wiki.boardDepth.*` with its params, resolved by the reader in the
 * player's language and by the static site in English.
 */
import {
    BOARD_DEEP_HALF_SHARE, BOARD_REWARD_TUNING, MIN_BOARD_TARGET_FLOOR, boardMaxTargetFloor, rollBoardReward,
    type BoardDifficulty,
} from '@singularity/pmd-contracts';
import type { WikiText } from '../wiki.models';

/** The top star rating, whose dungeons are the longest. */
const TOP_STAR: BoardDifficulty = 5;

/** A floor as the board itself writes it (B40F, S40 in Spanish). */
const floorText = (floor: number): WikiText => ({ key: 'story.board.floor', params: { floor } });

/** What a job of `star` stars pays on `floor` before the random change. */
export function boardPay(star: BoardDifficulty, floor: number): { money: number; rp: number } {
    const steps = BOARD_REWARD_TUNING.jitterSteps;
    const unchanged = (steps.indexOf(0) + 0.5) / steps.length;
    const { money, rp } = rollBoardReward(() => unchanged, star, floor);
    return { money, rp };
}

/** The two floors the pay line compares: a short trip, and the bottom of the longest dungeon. */
export const BOARD_PAY_FLOORS = [5, boardMaxTargetFloor(TOP_STAR)] as const;

/** The rule in three lines: where a job points, why it follows your progress, what depth pays. */
export function boardDepthLines(): readonly WikiText[] {
    const [near, far] = BOARD_PAY_FLOORS;
    const nearPay = boardPay(TOP_STAR, near);
    const farPay = boardPay(TOP_STAR, far);
    return [
        {
            key: 'story.wiki.boardDepth.reach',
            params: { first: floorText(MIN_BOARD_TARGET_FLOOR), percent: Math.round(BOARD_DEEP_HALF_SHARE * 100) },
        },
        { key: 'story.wiki.boardDepth.unlock', params: { deepest: floorText(far) } },
        {
            key: 'story.wiki.boardDepth.pay',
            params: {
                percent: Math.round(BOARD_REWARD_TUNING.floorDepthBonus * 100),
                stars: TOP_STAR,
                near: floorText(near), nearMoney: nearPay.money, nearRp: nearPay.rp,
                far: floorText(far), farMoney: farPay.money, farRp: farPay.rp,
            },
        },
    ];
}
