import {
    CHAT_PANEL_EDGE_MARGIN_PX,
    CHAT_PANEL_POSITION_KEY,
    clampChatPanelPosition,
    readChatPanelPosition,
    writeChatPanelPosition,
} from './chat-panel-position';

/**
 * The half of "remembers where you put it" that can go wrong without
 * anybody noticing: a spot chosen on one screen and restored onto another.
 * The panel carries the only way into the composer on a dungeon floor, so
 * an off-screen restore is not a cosmetic bug — it is chat, gone, with no
 * pointer or keyboard route back.
 */

const MARGIN = CHAT_PANEL_EDGE_MARGIN_PX;
const PANEL = { width: 400, height: 300 };
const SCREEN = { width: 1280, height: 800 };

describe('clampChatPanelPosition', () => {
    it('leaves a spot that already fits alone', () => {
        expect(clampChatPanelPosition({ x: 300, y: 200 }, PANEL, SCREEN)).toEqual({
            x: 300,
            y: 200,
        });
    });

    it('pulls a spot chosen on a bigger monitor back onto this one', () => {
        // Parked near the right edge of a 2560x1440 monitor, reopened in a
        // 1280x800 window: without the clamp the panel is entirely past the
        // right edge and the composer is unreachable.
        expect(clampChatPanelPosition({ x: 2100, y: 1300 }, PANEL, SCREEN)).toEqual({
            x: SCREEN.width - PANEL.width - MARGIN,
            y: SCREEN.height - PANEL.height - MARGIN,
        });
    });

    it('keeps a margin on the near edges too', () => {
        expect(clampChatPanelPosition({ x: -500, y: -40 }, PANEL, SCREEN)).toEqual({
            x: MARGIN,
            y: MARGIN,
        });
    });

    it('pins to the top-left when the panel is larger than the viewport', () => {
        // The max lands BELOW the margin here, and Math.max is what stops
        // the range inverting and throwing the panel off the other edge.
        const tiny = { width: 200, height: 150 };
        expect(clampChatPanelPosition({ x: 120, y: 90 }, PANEL, tiny)).toEqual({
            x: MARGIN,
            y: MARGIN,
        });
    });

    it('rounds to whole pixels so a drag cannot accumulate fractions', () => {
        expect(clampChatPanelPosition({ x: 300.4, y: 200.6 }, PANEL, SCREEN)).toEqual({
            x: 300,
            y: 201,
        });
    });
});

describe('reading and writing the stored spot', () => {
    /** A Storage-shaped object; the widget hands it the real localStorage. */
    function store(initial?: string) {
        const map = new Map<string, string>();
        if (initial !== undefined) map.set(CHAT_PANEL_POSITION_KEY, initial);
        return {
            map,
            getItem: (key: string) => map.get(key) ?? null,
            setItem: (key: string, value: string) => void map.set(key, value),
            removeItem: (key: string) => void map.delete(key),
        };
    }

    it('round-trips a position', () => {
        const storage = store();
        writeChatPanelPosition(storage, { x: 42, y: 17 });
        expect(readChatPanelPosition(storage)).toEqual({ x: 42, y: 17 });
    });

    it('forgets the spot on null, so Home really does undock it', () => {
        const storage = store();
        writeChatPanelPosition(storage, { x: 42, y: 17 });
        writeChatPanelPosition(storage, null);
        expect(storage.map.has(CHAT_PANEL_POSITION_KEY)).toBe(false);
        expect(readChatPanelPosition(storage)).toBeNull();
    });

    it('reads null — the stylesheet default — for anything it cannot trust', () => {
        // Null is a real answer here: it means "dock where the CSS says",
        // which keeps the corner anchoring and both touch media queries
        // working. A hand-edited or half-written key must land there rather
        // than throwing on a component's construction.
        for (const raw of [
            '',
            'not json',
            'null',
            '"a string"',
            '[]',
            '{}',
            '{"x":1}',
            '{"x":"1","y":2}',
            '{"x":null,"y":null}',
        ]) {
            expect(readChatPanelPosition(store(raw)), raw).toBeNull();
        }
        // NaN/Infinity survive JSON as strings or nulls, but a hand-rolled
        // writer can still land one here; a non-finite inset is a panel
        // that renders nowhere.
        expect(readChatPanelPosition(store('{"x":1e999,"y":0}'))).toBeNull();
    });

    it('survives a Storage that refuses to answer', () => {
        // Private mode, a quota, or a blocked third-party context: the
        // preference is what is lost, never the panel.
        const hostile = {
            getItem: () => {
                throw new Error('SecurityError');
            },
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
            removeItem: () => {
                throw new Error('SecurityError');
            },
        };
        expect(readChatPanelPosition(hostile)).toBeNull();
        expect(() => writeChatPanelPosition(hostile, { x: 1, y: 2 })).not.toThrow();
        expect(readChatPanelPosition(null)).toBeNull();
        expect(() => writeChatPanelPosition(null, { x: 1, y: 2 })).not.toThrow();
    });
});
