import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * What every boss of the Pit shouts as the party arrives (owner 2026-12-25,
 * doc 103 §2.4): a mini boss and a trial's guardian alike, once, in a shaking
 * speech bubble and in the log. The words are the pack's; the bubble is the
 * dungeon's own chat bubble (`ChatBubbleManager`), and nobody waits for it.
 */
export const PIT_BOSS_SHOUT_KEY = 'story.dungeon.boss.pit-shout';

/**
 * Where the shaking bubble is `elapsedMs` in, off its place in world px: a jolt
 * to the other side each step, and up or down on every other pair, easing off
 * to still by `shakeMs`.
 */
export function shoutShake(elapsedMs: number, tuning = BALANCE.pitBossShout): { x: number; y: number } {
    const left = 1 - elapsedMs / tuning.shakeMs;
    if (!(left > 0) || elapsedMs < 0) return { x: 0, y: 0 };
    const step = Math.floor(elapsedMs / tuning.shakeStepMs);
    const size = tuning.shakePx * left;
    return { x: step % 2 === 0 ? size : -size, y: (step % 4 < 2 ? size : -size) / 2 };
}
