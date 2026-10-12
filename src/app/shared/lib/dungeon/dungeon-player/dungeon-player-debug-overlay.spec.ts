import { afterEach, describe, expect, it, vi } from 'vitest';
import { DungeonPlayer } from './dungeon-player';

/**
 * The O-key offset-point overlay is a `?debug` tool. Outside it, a player's
 * O press used to dim the walker to alpha 0.3 and open an empty black text
 * box in the corner. Now nothing is built and O is never captured (Phaser's
 * `addKey` captures — and so `preventDefault`s — by default), so the key does
 * nothing and stays the page's.
 */

type Call = (...args: unknown[]) => unknown;

function withUrl(search: string): void {
    window.history.replaceState(null, '', `/${search}`);
}

afterEach(() => withUrl(''));

function fakeKey() {
    const handlers = new Map<string, Call>();
    return {
        handlers,
        on: vi.fn((event: string, fn: Call) => handlers.set(event, fn)),
        off: vi.fn((event: string) => handlers.delete(event)),
    };
}

function gameObject() {
    return {
        setDepth: vi.fn().mockReturnThis(),
        setScrollFactor: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(),
        clear: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
    };
}

function player() {
    const keys = new Map<string, ReturnType<typeof fakeKey>>();
    const addKey = vi.fn((code: string) => {
        const key = fakeKey();
        keys.set(code, key);
        return key;
    });
    const graphics = vi.fn(() => gameObject());
    const text = vi.fn(() => gameObject());
    const sprite = { setAlpha: vi.fn(), off: vi.fn() };
    const shadow = { setAlpha: vi.fn() };
    const subject = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        scene: { add: { graphics, text }, input: { keyboard: { addKey } } },
        keyBindings: [],
        showOffsetPoints: false,
        sprite,
        shadow,
        destroy$: { next: vi.fn(), complete: vi.fn() },
    }) as unknown as DungeonPlayer;
    const setupDebug = () =>
        (subject as unknown as { setupDebug(): void }).setupDebug.call(subject);
    return { subject, setupDebug, addKey, graphics, text, keys, sprite, shadow };
}

describe('DungeonPlayer O overlay is ?debug only', () => {
    it('without ?debug: no graphics, no text box, O not captured', () => {
        withUrl('?seed=4');
        const p = player();
        p.setupDebug();
        expect(p.addKey).not.toHaveBeenCalled();
        expect(p.graphics).not.toHaveBeenCalled();
        expect(p.text).not.toHaveBeenCalled();
        expect(p.sprite.setAlpha).not.toHaveBeenCalled();
    });

    it('a player built without it destroys cleanly', () => {
        withUrl('');
        const p = player();
        p.setupDebug();
        expect(() => p.subject.destroy()).not.toThrow();
    });

    it('under ?debug O toggles the dimmed overlay, and detaches on destroy', () => {
        withUrl('?debug');
        const p = player();
        p.setupDebug();
        expect(p.addKey).toHaveBeenCalledExactlyOnceWith('O');
        const o = p.keys.get('O')!;
        const press = o.handlers.get('down')!;

        press();
        expect(p.sprite.setAlpha).toHaveBeenLastCalledWith(0.3);
        expect(p.shadow.setAlpha).toHaveBeenLastCalledWith(0.3);
        press();
        expect(p.sprite.setAlpha).toHaveBeenLastCalledWith(1);

        // A rebuilt player (boss floor, leader swap) shares the Key object:
        // the old player's toggle must not stay on it.
        p.subject.destroy();
        expect(o.off).toHaveBeenCalledWith('down', press);
        const built = [...p.graphics.mock.results, ...p.text.mock.results].map(
            r => r.value as ReturnType<typeof gameObject>,
        );
        expect(built).toHaveLength(3);
        for (const obj of built) expect(obj.destroy).toHaveBeenCalledOnce();
    });
});
