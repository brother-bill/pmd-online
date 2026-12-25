import { describe, expect, it } from 'vitest';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PIT_BOSS_SHOUT_KEY, shoutShake } from './pit-boss-shout';

/** What every boss of the Pit shouts (doc 103 §2.4). */
describe('the Pit bosses\' line', () => {
    it('is the owner\'s, word for word, and has one in every pack', () => {
        expect(PIT_BOSS_SHOUT_KEY).toBe('story.dungeon.boss.pit-shout');
        expect(en.story.dungeon.boss['pit-shout']).toBe('YOU SHALL NOT PASS!');
        for (const pack of [es, ja]) expect(pack.story.dungeon.boss['pit-shout'].length).toBeGreaterThan(0);
    });

    it('shakes from side to side, easing off to still well before the bubble goes', () => {
        const { shakeMs, shakePx, shakeStepMs, holdMs } = BALANCE.pitBossShout;
        const [first, second] = [shoutShake(0), shoutShake(shakeStepMs)];
        expect(first.x).toBeGreaterThan(0);
        expect(second.x).toBeLessThan(0);
        for (let at = 0; at < holdMs; at += shakeStepMs) {
            const { x, y } = shoutShake(at);
            expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(shakePx * Math.max(0, 1 - at / shakeMs));
        }
        expect(shoutShake(shakeMs)).toEqual({ x: 0, y: 0 });
        expect(shakeMs).toBeLessThan(holdMs);
        // WCAG 2.2.2: nothing moves by itself for more than five seconds
        expect(shakeMs).toBeLessThan(5000);
    });
});
