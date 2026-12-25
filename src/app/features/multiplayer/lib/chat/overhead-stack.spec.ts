import { describe, expect, it } from 'vitest';
import { OverheadStack } from './overhead-stack';
import { chatBubbleAnchor, type BubbleAnchorSprite } from './bubble-anchor';
import { BALANCE } from '../../../../shared/config/balance.config';

describe('overhead arrival order', () => {
    const prompt = {};
    const bubble = {};
    function setup(reduced = true) {
        let now = 0;
        const stack = new OverheadStack(() => ({ x: 20, y: 100 }), reduced, () => now);
        return { stack, tick: (ms: number) => { now += ms; } };
    }

    it.each([12, 36])('puts a %ipx bubble above an existing prompt', height => {
        const { stack } = setup();
        stack.show(prompt, 8);
        stack.show(bubble, height);
        expect(stack.position(bubble).y).toBe(90);
        expect(stack.position(prompt).y).toBe(100);
    });

    it.each([12, 36])('puts a later prompt above a %ipx bubble without moving it', height => {
        const { stack } = setup();
        stack.show(bubble, height);
        stack.show(prompt, 8);
        expect(stack.position(prompt).y).toBe(100 - height - BALANCE.overheadStackGapPx);
        expect(stack.position(bubble).y).toBe(100);
    });

    it('stacks up the screen over a body that stands upright under a turned view', () => {
        const stack = new OverheadStack(() => ({ x: 20, y: 100, rotation: -Math.PI / 2 }), true, () => 0);
        stack.show(prompt, 8);
        stack.show(bubble, 12);
        const at = stack.position(bubble);
        // The camera at 90°: up the screen is west on the board.
        expect(at.x).toBeCloseTo(10, 9);
        expect(at.y).toBeCloseTo(100, 9);
        expect(at.rotation).toBe(-Math.PI / 2);
    });

    it('eases down after removal and snaps with reduced motion', () => {
        for (const reduced of [false, true]) {
            const { stack, tick } = setup(reduced);
            stack.show(prompt, 18);
            stack.show(bubble, 30);
            stack.remove(prompt);
            tick(BALANCE.overheadStackSettleMs / 2);
            expect(stack.position(bubble).y).toBe(reduced ? 100 : 90);
            tick(BALANCE.overheadStackSettleMs);
            expect(stack.position(bubble).y).toBe(100);
        }
    });

    it('hidden items reserve nothing and reappear at the end', () => {
        const { stack } = setup();
        stack.show(prompt, 18, false);
        stack.show(bubble, 30);
        expect(stack.position(bubble).y).toBe(100);
        stack.show(prompt, 18);
        expect(stack.position(prompt).y).toBe(68);
        stack.show(bubble, 30, false);
        expect(stack.position(prompt).y).toBe(100);
    });

    it.each([{ species: 'Eevee', height: 32, top: 12 }, { species: 'Onix', height: 104, top: 51 }])(
        'anchors to $species drawn pixels, not frame padding',
        ({ height, top }) => {
            const texture = {
                key: 'idle', frames: { idle: { cutX: 0, cutY: 0, cutWidth: 1, cutHeight: height } },
                getSourceImage: () => null,
            };
            const sprite: BubbleAnchorSprite = { x: 20, y: 100, height, displayOriginY: height / 2, scaleY: 1, texture };
            const data = new Uint8Array(height * 4);
            data[(height / 2 - top) * 4 + 3] = 255;
            const stack = new OverheadStack(() => chatBubbleAnchor(sprite, () => ({ data, w: 1, h: height })), true);
            stack.show(bubble, 40);
            expect(stack.position(bubble).y).toBe(100 - top - BALANCE.chatBubbleHeadGapPx);
        },
    );
});
