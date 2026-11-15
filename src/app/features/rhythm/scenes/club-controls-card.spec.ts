import { describe, expect, it } from 'vitest';

import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import JA from '../../../../../public/i18n/ja.json';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    CONTROLS_CARD_CHIP,
    ControlsCardClock,
    controlsCardLines,
} from './club-controls-card';

const lookup = (pack: unknown, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);

describe('the Stadium controls card (owner 2026-10-21: "takes up a lot of the screen/dance floor")', () => {
    const timing = { holdMs: 6000, fadeMs: 800 };

    it('is up on entry, holds, fades, then is gone', () => {
        const clock = new ControlsCardClock(timing);
        expect(clock.alpha(0)).toBe(0);
        clock.show(1000);
        expect(clock.alpha(1000)).toBe(1);
        expect(clock.alpha(6999)).toBe(1);
        expect(clock.alpha(7000)).toBe(1);
        expect(clock.alpha(7400)).toBeCloseTo(0.5, 5);
        expect(clock.visible(7799)).toBe(true);
        expect(clock.alpha(7800)).toBe(0);
        // Gone stays gone: no clock wrap brings it back.
        expect(clock.alpha(1e9)).toBe(0);
    });

    it('is dismissed at once, from any state', () => {
        const clock = new ControlsCardClock(timing);
        clock.show(0);
        clock.dismiss();
        expect(clock.alpha(1)).toBe(0);
        clock.show(0);
        expect(clock.alpha(6400)).toBeGreaterThan(0);
        clock.dismiss();
        expect(clock.alpha(6400)).toBe(0);
    });

    it('comes back with the help key, held in full again, and the same key puts it away', () => {
        const clock = new ControlsCardClock(timing);
        clock.show(0);
        expect(clock.alpha(10_000)).toBe(0);
        clock.toggle(10_000);
        expect(clock.alpha(10_000)).toBe(1);
        expect(clock.alpha(15_999)).toBe(1);
        clock.toggle(12_000);
        expect(clock.alpha(12_000)).toBe(0);
    });

    it('reads a help press DURING the fade as "bring it back", not a second goodbye', () => {
        const clock = new ControlsCardClock(timing);
        clock.show(0);
        expect(clock.alpha(6400)).toBeLessThan(1);
        clock.toggle(6400);
        expect(clock.alpha(6400)).toBe(1);
    });

    it('has no fade under reduced motion: it simply goes', () => {
        const clock = new ControlsCardClock({ holdMs: 6000, fadeMs: 0 });
        clock.show(0);
        expect(clock.alpha(5999)).toBe(1);
        expect(clock.alpha(6000)).toBe(0);
    });

    it('is tuned in BALANCE: a few seconds up, a short fade', () => {
        expect(BALANCE.stadiumControlsHoldMs).toBeGreaterThanOrEqual(3000);
        expect(BALANCE.stadiumControlsHoldMs).toBeLessThanOrEqual(10_000);
        expect(BALANCE.stadiumControlsFadeMs).toBeGreaterThan(0);
        expect(BALANCE.stadiumControlsFadeMs).toBeLessThanOrEqual(2000);
    });

    it('lists only what is particular to the room: dance and zoom, no walking, no doorway', () => {
        expect(controlsCardLines(false).map(line => line.key)).toEqual([
            'story.rhythm.club.controls.dance',
            'story.rhythm.club.controls.zoom',
        ]);
        expect(controlsCardLines(false)[1]?.keys).toEqual(['Z']);
        // The zoom is off under reduced motion, so its line is too.
        expect(controlsCardLines(true).map(line => line.key)).toEqual(['story.rhythm.club.controls.dance']);
        expect(CONTROLS_CARD_CHIP.keys).toEqual(['?']);
        // On a touch screen, the deck's own button names: X dances, the L/R
        // pills zoom, and the chip is its own button.
        expect(controlsCardLines(false).map(line => line.touch)).toEqual(['X', 'L/R']);
        expect(CONTROLS_CARD_CHIP.touch).toBeUndefined();
    });

    it('says it in all three packs, briefly', () => {
        const keys = [...controlsCardLines(false), CONTROLS_CARD_CHIP].map(line => line.key);
        for (const pack of [EN, ES, JA]) {
            for (const key of keys) {
                const text = lookup(pack, key);
                expect(typeof text, key).toBe('string');
                expect((text as string).length, key).toBeLessThanOrEqual(24);
            }
            const club = lookup(pack, 'story.rhythm.club') as Record<string, unknown>;
            for (const gone of ['floorHint', 'zoomHint', 'leaveHint']) expect(club[gone], gone).toBeUndefined();
        }
        expect(lookup(EN, 'story.rhythm.club.controls.zoom')).toBe('Zoom');
    });
});
