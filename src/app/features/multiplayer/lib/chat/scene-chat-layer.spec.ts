import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { mountSceneChat, SceneChatLayer } from './scene-chat-layer';
import type { SceneChatBody, SceneChatLine } from './scene-chat-layer';

/**
 * The one chat layer every walking room mounts (owner 2026-10-21: bubbles at
 * home, north and south, from every player). The Phaser drawing is
 * speech-bubble.ts's; this pins the routing — whose head a line goes over,
 * that a speaker who is not here gets none, and that a visit cleans up.
 */

type Handler = (...args: unknown[]) => void;

function stubScene() {
    const timers: { ms: number; cb: () => void }[] = [];
    const listeners = new Map<string, Set<Handler>>();
    const once = new Map<string, Set<Handler>>();
    const scene = {
        time: { delayedCall: (ms: number, cb: () => void) => void timers.push({ ms, cb }) },
        cameras: { main: { zoom: 3, worldView: { x: 0, y: 0, width: 640, height: 360 } } },
        events: {
            on: (event: string, fn: Handler) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            off: (event: string, fn: Handler) => void listeners.get(event)?.delete(fn),
            once: (event: string, fn: Handler) => {
                if (!once.has(event)) once.set(event, new Set());
                once.get(event)!.add(fn);
            },
        },
    };
    const emit = (event: string) => {
        for (const fn of [...(listeners.get(event) ?? [])]) fn();
        const fired = [...(once.get(event) ?? [])];
        once.delete(event);
        for (const fn of fired) fn();
    };
    return { scene: scene as unknown as Phaser.Scene, timers, listeners, emit };
}

function sprite(x: number, y: number, visible = true) {
    return { x, y, height: 40, displayOriginY: 20, scaleY: 1, visible, texture: null };
}

function harness(bodies: Record<string, SceneChatBody>) {
    const stub = stubScene();
    const created: { text: string; at: { x: number; y: number }[]; destroy: ReturnType<typeof vi.fn> }[] = [];
    const layer = new SceneChatLayer({
        scene: stub.scene,
        body: key => bodies[key] ?? null,
        createBubble: text => {
            const entry = { text, at: [] as { x: number; y: number }[], destroy: vi.fn() };
            created.push(entry);
            return {
                setPosition: (x: number, y: number) => void entry.at.push({ x, y }),
                destroy: entry.destroy,
            };
        },
    });
    return { ...stub, layer, created };
}

describe('SceneChatLayer — a bubble over whoever said it, in any room', () => {
    it("hangs the local player's line over the walker", () => {
        const { layer, created } = harness({ self: { sprite: sprite(100, 200) } });
        expect(layer.receive({ speakerId: 'self', text: 'hello home' })).toBe(true);
        expect(layer.describe().map(b => b.speakerId)).toEqual(['self']);
        expect(created[0].at.at(-1)?.x).toBe(100);
        expect(created[0].at.at(-1)!.y).toBeLessThan(200);
    });

    it("hangs a remote player's line over THEIR ghost, not ours", () => {
        const { layer, created } = harness({
            self: { sprite: sprite(100, 200) },
            'peer-a': { sprite: sprite(300, 150) },
        });
        layer.receive({ speakerId: 'peer-a', text: 'hi from the Landing' });
        expect(layer.describe()).toEqual([
            { speakerId: 'peer-a', text: 'hi from the Landing', metrics: null },
        ]);
        expect(created[0].at.at(-1)?.x).toBe(300);
    });

    it('a speaker with no body here gets no bubble (the log line is the whole of it)', () => {
        const { layer } = harness({
            self: { sprite: sprite(100, 200) },
            hidden: { sprite: sprite(5, 5, false) },
        });
        expect(layer.receive({ speakerId: 'peer-elsewhere', text: 'hey' })).toBe(false);
        expect(layer.receive({ speakerId: 'hidden', text: 'hey' })).toBe(false);
        expect(layer.count()).toBe(0);
    });

    it('a newer line from the same speaker replaces the old one', () => {
        const { layer, created } = harness({ 'peer-a': { sprite: sprite(1, 1) } });
        layer.receive({ speakerId: 'peer-a', text: 'one' });
        layer.receive({ speakerId: 'peer-a', text: 'two' });
        expect(layer.count()).toBe(1);
        expect(created[0].destroy).toHaveBeenCalledTimes(1);
        expect(layer.describe()[0].text).toBe('two');
    });

    it('follows a walking speaker and drops the bubble when they leave the room', () => {
        const ghost = sprite(10, 10);
        const bodies: Record<string, SceneChatBody> = { 'peer-a': { sprite: ghost } };
        const { layer, created } = harness(bodies);
        layer.receive({ speakerId: 'peer-a', text: 'walking' });
        ghost.x = 50;
        layer.follow();
        expect(created[0].at.at(-1)?.x).toBe(50);
        delete bodies['peer-a'];
        layer.follow();
        expect(layer.count()).toBe(0);
        expect(created[0].destroy).toHaveBeenCalled();
    });

    it('survives a body lookup that throws mid-teardown', () => {
        const { layer } = harness({});
        const throwing = new SceneChatLayer({
            scene: stubScene().scene,
            body: () => {
                throw new Error('destroyed sprite');
            },
            createBubble: () => ({ setPosition: vi.fn(), destroy: vi.fn() }),
        });
        expect(throwing.receive({ speakerId: 'x', text: 'y' })).toBe(false);
        expect(() => layer.follow()).not.toThrow();
    });
});

describe('mountSceneChat — one visit of one room', () => {
    function mount(active = true) {
        const stub = stubScene();
        let handler: ((line: SceneChatLine) => void) | undefined;
        const destroyed = vi.fn();
        const layer = mountSceneChat({
            scene: stub.scene,
            body: key => (key === 'self' ? { sprite: sprite(0, 0) } : null),
            createBubble: () => ({ setPosition: vi.fn(), destroy: destroyed }),
            listen: fn => void (handler = fn),
            isActive: () => active,
        });
        return { ...stub, layer, send: (line: SceneChatLine) => handler?.(line), destroyed };
    }

    it('shows what the bus says, glues on postupdate, and leaves nothing behind on shutdown', () => {
        const { layer, send, listeners, emit, destroyed } = mount();
        send({ speakerId: 'self', text: 'hello' });
        expect(layer.count()).toBe(1);
        expect(listeners.get('postupdate')?.size).toBe(1);
        emit('shutdown');
        expect(layer.count()).toBe(0);
        expect(destroyed).toHaveBeenCalled();
        // Scene instances are reused across visits: the glue must not stack.
        expect(listeners.get('postupdate')?.size).toBe(0);
    });

    it('ignores a line that lands after the room closed', () => {
        const { layer, send } = mount(false);
        send({ speakerId: 'self', text: 'late' });
        expect(layer.count()).toBe(0);
    });
});

describe('SceneChatLayer — an emote particle reported for a second renderer (gap 5 of the 2026-11-18 parity audit)', () => {
    it('tells onParticle the speaker, the sheet and where it played beside their head', async () => {
        const { EMOTE_REGISTRY } = await import('../../../../shared/config/emotes/emote-registry');
        const withSheet = EMOTE_REGISTRY.find(def => def.kind === 'emoji' && def.sheet)!;
        const stub = stubScene();
        const onParticle = vi.fn();
        const playOnceAt = vi.fn(async () => undefined);
        const layer = new SceneChatLayer({
            scene: stub.scene,
            body: key => (key === 'self' ? { sprite: sprite(100, 200) } : null),
            createBubble: () => ({ setPosition: () => undefined, destroy: vi.fn() }),
            particles: { playOnceAt },
            onParticle,
        });
        layer.receive({ speakerId: 'self', text: withSheet.glyph, emoteId: withSheet.id });
        expect(playOnceAt).toHaveBeenCalledOnce();
        const [, key, x, y] = playOnceAt.mock.calls[0] as unknown as [unknown, string, number, number];
        expect(onParticle).toHaveBeenCalledWith('self', key, { x, y }, expect.objectContaining({ x: 100 }));
        expect(key).toBe(withSheet.sheet);
    });
});

/**
 * An emote is no chat line (owner 2026-12-03), so the room that performs it
 * is what tells a screen reader: the local player's own, and whoever else
 * is standing here. Nobody here, nothing said; a plain line is the chat
 * panel's to announce, never the room's.
 */
describe('SceneChatLayer — an emote\'s accent sound (doc 71 §15 item 15)', () => {
    it('plays what the room names for the speaker, once per emote, and never for a chat line', () => {
        const stub = stubScene();
        const played: string[] = [];
        const layer = new SceneChatLayer({
            scene: stub.scene,
            body: key => ({ self: { sprite: sprite(1, 1) }, 'peer-a': { sprite: sprite(9, 9) } })[key] ?? null,
            createBubble: () => ({ setPosition: () => undefined, destroy: vi.fn() }),
            accentSfx: speakerId => (speakerId === 'self' ? 'EVT_Bell' : null),
            playSfx: key => void played.push(key),
        });
        layer.receive({ speakerId: 'self', text: 'Happy', emoteId: 'emoji.happy' });
        layer.receive({ speakerId: 'peer-a', text: 'Happy', emoteId: 'emoji.happy' });
        layer.receive({ speakerId: 'self', text: 'hello' });
        expect(played).toEqual(['EVT_Bell']);
    });
});

describe('SceneChatLayer — an emote performed here is announced', () => {
    function announcing(bodies: Record<string, SceneChatBody>) {
        const stub = stubScene();
        const announce = vi.fn();
        const layer = new SceneChatLayer({
            scene: stub.scene,
            body: key => bodies[key] ?? null,
            createBubble: () => ({ setPosition: () => undefined, destroy: vi.fn() }),
            announce,
        });
        return { layer, announce };
    }

    it('announces our own emote and a peer standing here, in the old line\'s words', () => {
        const { layer, announce } = announcing({ self: { sprite: sprite(1, 1) }, 'peer-a': { sprite: sprite(9, 9) } });
        layer.receive({ speakerId: 'self', text: 'Nap', emoteId: 'anim.nap', announce: 'Team Me: Nap' });
        layer.receive({ speakerId: 'peer-a', text: 'Happy', emoteId: 'portrait.happy', announce: 'Team Rascal: Happy' });
        expect(announce.mock.calls).toEqual([['Team Me: Nap'], ['Team Rascal: Happy']]);
    });

    it('says nothing for a peer who is not in this room', () => {
        const { layer, announce } = announcing({ self: { sprite: sprite(1, 1) } });
        expect(layer.receive({ speakerId: 'peer-far', text: 'Nap', emoteId: 'anim.nap', announce: 'Team Far: Nap' })).toBe(false);
        expect(announce).not.toHaveBeenCalled();
    });

    it('leaves a chat line to the chat panel', () => {
        const { layer, announce } = announcing({ self: { sprite: sprite(1, 1) } });
        layer.receive({ speakerId: 'self', text: 'hello' });
        expect(announce).not.toHaveBeenCalled();
    });
});
