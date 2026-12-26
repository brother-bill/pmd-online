import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LandingScene } from './landing.scene';

/**
 * The Landing's chat layer while the pond's lake is over it (doc 108 §4):
 * the lake shows its anglers' bubbles and says their emotes, so the beach
 * underneath does neither. Driven through the real `mountChatLayer`.
 */

interface Line {
    speakerId: string;
    text: string;
    emoteId?: string;
    announce?: string;
}

function landing(lakeUp: boolean) {
    let hear: (line: Line) => void = () => undefined;
    const announce = vi.fn();
    const createBubble = vi.fn(() => ({ setPosition: vi.fn(), destroy: vi.fn() }));
    const sprite = { visible: true, x: 10, y: 10, displayWidth: 24, displayHeight: 24, originX: 0.5, originY: 0.5, scaleX: 1, scaleY: 1 };
    const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
        fishing: { lakeUp: () => lakeUp },
        scene: { isActive: () => true },
        events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
        time: { delayedCall: vi.fn() },
        exitAnnouncer: { announce },
        chatLayerTuning: () => ({ createBubble }),
        chatBody: () => ({ sprite, driver: null }),
        onBus: (_event: string, handler: typeof hear) => void (hear = handler),
        watchEmoteBells: vi.fn(),
    }) as unknown as { mountChatLayer(): void };
    scene.mountChatLayer();
    return {
        announce,
        createBubble,
        chat: () => {
            hear({ speakerId: 'ann', text: 'Hello' });
            hear({ speakerId: 'ann', text: 'Heart', emoteId: 'emoji.heart', announce: 'Ann: Heart' });
        },
    };
}

describe("the Landing's chat under the lake", () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;
    beforeEach(() => {
        balance.sharedPier = true;
    });
    afterEach(() => {
        balance.sharedPier = shipped;
    });

    it('bubbles a line and says an emote once on the beach', () => {
        const h = landing(false);
        h.chat();
        expect(h.createBubble).toHaveBeenCalledTimes(2);
        expect(h.announce).toHaveBeenCalledExactlyOnceWith('Ann: Heart', 'polite');
    });

    it('does neither while the lake is up', () => {
        const h = landing(true);
        h.chat();
        expect([h.createBubble.mock.calls.length, h.announce.mock.calls.length]).toEqual([0, 0]);
    });

    it('carries on under the lake with the shared pier switched off, when nothing else says it', () => {
        balance.sharedPier = false;
        const h = landing(true);
        h.chat();
        expect(h.announce).toHaveBeenCalledOnce();
    });
});
