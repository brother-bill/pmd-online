import type Phaser from 'phaser';
import { OverheadStack } from '../../../multiplayer/lib/chat/overhead-stack';
import { describe, expect, it, vi } from 'vitest';
import {
    CHATTER_CAST_IDS,
    DistrictChatter,
    castWithinEarshot,
    chatterLineDelay,
} from './district-chatter';
import type { ChatterHost } from './district-chatter';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUB_CAST } from '../../../../shared/config/town/hub-chatter';
import type { ChatterPlay, HubChatterService } from '../../../story/services/hub-chatter.service';

/**
 * The ambient-chatter layer, off the square (doc 20 §5, doc 32 §6 H2).
 *
 * This used to be ~120 lines inside `hub-world.scene.ts`, and only a running
 * browser could tell you whether it worked. Both town maps mount it now, so
 * the rules it enforces — one line at a time, one cooldown, silence rather
 * than a repeat, nothing while somebody else owns the screen, and no bubble
 * over an NPC who is not there — are asserted here against doubles instead.
 */

interface FakeTimer {
    ms: number;
    fire(): void;
    destroy(): void;
}

/**
 * The scene double, and the one subtlety worth stating: `ChatBubbleManager`
 * ALSO books a `delayedCall` per bubble (its expiry), so the chatter layer's
 * own next-line timer is always the LAST one booked, never `timers[0]`.
 */
function fakeScene() {
    const timers: FakeTimer[] = [];
    return {
        timers,
        /** The chatter layer's pending next-line timer. */
        nextLine: () => timers[timers.length - 1],
        time: {
            delayedCall(ms: number, cb: () => void) {
                const timer: FakeTimer = { ms, fire: cb, destroy: () => void 0 };
                timers.push(timer);
                return timer;
            },
        },
    };
}

/** A bubble double — the manager only needs setPosition/destroy. */
function fakeBubbles() {
    const made: { text: string; destroyed: boolean }[] = [];
    return {
        made,
        create: (text: string) => {
            const bubble = { text, destroyed: false };
            made.push(bubble);
            return {
                setPosition: () => void 0,
                destroy: () => {
                    bubble.destroyed = true;
                },
            };
        },
    };
}

function fakeChatter(play: ChatterPlay | null) {
    const heard: string[] = [];
    const hush = { on: false };
    return {
        hush,
        hushed: () => hush.on,
        ready: () => true,
        pick: vi.fn(() => play),
        noteHeard: (line: { text: string }) => heard.push(line.text),
        refresh: async () => true,
        heard,
    } as unknown as HubChatterService & {
        pick: ReturnType<typeof vi.fn>;
        heard: string[];
        hush: { on: boolean };
    };
}

/**
 * A clock the spec drives. Injected rather than passed to `update(now)`,
 * because the layer sets its own quiet window from a `delayedCall` too — one
 * clock for both is the contract, and a spec that supplied `now` by hand
 * would not be exercising it.
 */
function fakeClock() {
    const state = { t: 0 };
    return Object.assign(() => state.t, {
        advance(ms: number) {
            state.t += ms;
        },
        set(ms: number) {
            state.t = ms;
        },
    });
}

function host(overrides: Partial<ChatterHost> = {}): ChatterHost {
    return {
        speakerAt: () => ({ x: 0, y: 0 }),
        castInEarshot: () => new Set(['shop']),
        busy: () => false,
        alive: () => true,
        ...overrides,
    };
}

const TWO_LINE: ChatterPlay = {
    id: 'kecleon-eighty',
    lines: [
        { speaker: 'shop', text: 'Eighty Poké.' },
        { speaker: 'tmshop', text: 'It was eighty LAST year.' },
    ],
};

describe('the ambient-chatter layer (doc 20 §5)', () => {
    it('knows exactly the cast the content can name', () => {
        // The pool is keyed by cast id and the maps are keyed by station key;
        // they are the same string on purpose, which is what let doc 32 §3
        // move Chansey, Wobbuffet and Marowak north without touching a line.
        expect([...CHATTER_CAST_IDS].sort()).toEqual(HUB_CAST.map(member => member.id).sort());
    });

    it('hears only cast, only visible, only within the radius', () => {
        const at = (x: number, visible = true) => ({ sprite: { x, y: 0, visible } });
        const present = castWithinEarshot({ x: 0, y: 0 }, [
            ['shop', at(BALANCE.hubChatterRadiusPx - 1)],
            ['bank', at(BALANCE.hubChatterRadiusPx + 1)],
            ['quiz', at(0, false)],
            // A table is a station, not a voice.
            ['yard-chess', at(0)],
        ]);
        expect([...present]).toEqual(['shop']);
    });

    it('says nothing with nobody to listen to, and takes no cooldown for it', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const clock = fakeClock();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host({ castInEarshot: () => new Set() }),
            fakeBubbles().create,
            clock,
        );
        layer.update();
        // Walk up to a counter a moment later and the shopkeeper still has
        // something to say — an empty square must not cost 14 seconds.
        expect(chatter.pick).not.toHaveBeenCalled();
        clock.advance(1);
        layer.update();
        expect(chatter.pick).not.toHaveBeenCalled();
    });

    it('stages an exchange one line at a time, on a timer', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const bubbles = fakeBubbles();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host(),
            bubbles.create,
            fakeClock(),
        );

        layer.update();
        expect(bubbles.made.map(bubble => bubble.text)).toEqual(['Eighty Poké.']);
        expect(chatter.heard).toEqual(['Eighty Poké.']);
        expect(scene.nextLine().ms).toBe(chatterLineDelay('Eighty Poké.'));

        scene.nextLine().fire();
        // Only one ambient line is ever on screen: the first is torn down.
        expect(bubbles.made[0].destroyed).toBe(true);
        expect(bubbles.made.map(bubble => bubble.text)).toEqual([
            'Eighty Poké.',
            'It was eighty LAST year.',
        ]);
    });

    it('will not start a second exchange while one is mid-flight', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const clock = fakeClock();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host(),
            fakeBubbles().create,
            clock,
        );
        layer.update();
        clock.advance(BALANCE.hubChatterCooldownMs + 1);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(1);
    });

    it('holds one cooldown between exchanges', () => {
        const scene = fakeScene();
        const chatter = fakeChatter({ id: 'solo', lines: [{ speaker: 'shop', text: 'Hm.' }] });
        const clock = fakeClock();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host(),
            fakeBubbles().create,
            clock,
        );
        layer.update();
        clock.advance(BALANCE.hubChatterCooldownMs - 1);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(1);
        clock.advance(2);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(2);
    });

    it('yields the map to anything that owns the screen, and re-arms the clock', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        let busy = true;
        const clock = fakeClock();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host({ busy: () => busy }),
            fakeBubbles().create,
            clock,
        );
        layer.update();
        expect(chatter.pick).not.toHaveBeenCalled();
        busy = false;
        // The cooldown was reset by the busy tick, so the town stays quiet
        // for a beat after the dialog closes rather than talking over it.
        clock.advance(1);
        layer.update();
        expect(chatter.pick).not.toHaveBeenCalled();
        clock.advance(BALANCE.hubChatterCooldownMs);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(1);
    });

    it('drops the rest of an exchange when its speaker leaves the map', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const bubbles = fakeBubbles();
        let present = true;
        const clock = fakeClock();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host({ speakerAt: () => (present ? { x: 0, y: 0 } : null) }),
            bubbles.create,
            clock,
        );
        layer.update();
        present = false;
        scene.nextLine().fire();
        expect(bubbles.made).toHaveLength(1);
        // …and the layer is free to speak again rather than stuck speaking.
        present = true;
        clock.advance(BALANCE.hubChatterCooldownMs * 2);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(2);
    });

    it('a hush cuts the exchange in flight: its next line is never shown or logged', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const bubbles = fakeBubbles();
        const clock = fakeClock();
        const layer = new DistrictChatter(scene as never, chatter, host(), bubbles.create, clock);
        layer.update();
        chatter.hush.on = true;
        scene.nextLine().fire();
        expect(bubbles.made.map(bubble => bubble.text)).toEqual(['Eighty Poké.']);
        expect(chatter.heard).toEqual(['Eighty Poké.']);
        // …and the layer is not left stuck mid-exchange once it lifts.
        chatter.hush.on = false;
        clock.advance(BALANCE.hubChatterCooldownMs * 2);
        layer.update();
        expect(chatter.pick).toHaveBeenCalledTimes(2);
    });

    it('leaves no bubble and no pending line behind on shutdown', () => {
        const scene = fakeScene();
        const chatter = fakeChatter(TWO_LINE);
        const bubbles = fakeBubbles();
        const layer = new DistrictChatter(
            scene as never,
            chatter,
            host(),
            bubbles.create,
            fakeClock(),
        );
        layer.update();
        layer.destroy();
        expect(bubbles.made.every(bubble => bubble.destroyed)).toBe(true);
    });
});

describe('NPC chatter overhead layout', () => {
    it.each([false, true])('reserves prompt space only when near: %s', near => {
        const scene = fakeScene();
        const chatter = fakeChatter(null);
        const stack = new OverheadStack(() => ({ x: 40, y: 80 }), true);
        const prompt = {};
        stack.show(prompt, 10, near);
        const setPosition = vi.fn();
        const layer = new DistrictChatter(
            scene as unknown as Phaser.Scene,
            chatter,
            {
                speakerAt: () => ({ x: 40, y: 80 }),
                stackFor: () => stack,
                castInEarshot: () => new Set(),
                busy: () => false,
                alive: () => true,
            },
            () => ({ setPosition, destroy: () => void 0, extent: () => ({ width: 40, height: 24 }) }),
        );
        layer.play({ id: 'greeting', lines: [{ speaker: 'shop', text: 'Hello' }] });
        layer.follow();
        expect(setPosition).toHaveBeenLastCalledWith(40, near ? 68 : 80);
        layer.destroy();
        expect(stack.position(prompt).y).toBe(80);
    });
});
