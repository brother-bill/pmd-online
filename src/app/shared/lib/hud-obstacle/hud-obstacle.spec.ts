import { HUD_OBSTACLE_ATTR, WHEEL_AVOID_ATTR, readHudObstacles } from './hud-obstacle';

/**
 * jsdom lays nothing out, so each element's box is stubbed: `getBoundingClientRect`
 * is what the reader asks, and `getComputedStyle` reads the inline styles set here.
 */
function el(parent: Element, box: { left: number; top: number; width: number; height: number } | null, attrs: Record<string, string> = {}, style = ''): HTMLElement {
    const node = document.createElement('div');
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    if (style) node.setAttribute('style', style);
    const rect = box ?? { left: 0, top: 0, width: 0, height: 0 };
    node.getBoundingClientRect = () =>
        ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON: () => rect }) as DOMRect;
    parent.appendChild(node);
    return node;
}

const MARK = { [HUD_OBSTACLE_ATTR]: '' };

describe('readHudObstacles', () => {
    let root: HTMLElement;

    beforeEach(() => {
        root = document.createElement('div');
        document.body.appendChild(root);
    });

    afterEach(() => root.remove());

    it('reads the box of every marked element, and nothing unmarked', () => {
        el(root, { left: 1580, top: 16, width: 324, height: 240 }, MARK);
        el(root, { left: 560, top: 900, width: 1344, height: 164 });
        expect(readHudObstacles(root)).toEqual([{ left: 1580, top: 16, right: 1904, bottom: 256 }]);
    });

    it('reads the attributes the caller names, each element once', () => {
        el(root, { left: 0, top: 0, width: 10, height: 10 }, { ...MARK, [WHEEL_AVOID_ATTR]: '' });
        el(root, { left: 20, top: 0, width: 10, height: 10 }, { [WHEEL_AVOID_ATTR]: '' });
        expect(readHudObstacles(root)).toHaveLength(1);
        expect(readHudObstacles(root, null, [HUD_OBSTACLE_ATTR, WHEEL_AVOID_ATTR])).toHaveLength(2);
    });

    it('skips zero-size, display: none and visibility: hidden elements', () => {
        el(root, null, MARK);
        el(root, { left: 0, top: 0, width: 100, height: 0 }, MARK);
        el(root, { left: 0, top: 0, width: 100, height: 100 }, MARK, 'display: none');
        el(root, { left: 0, top: 0, width: 100, height: 100 }, MARK, 'visibility: hidden');
        expect(readHudObstacles(root)).toEqual([]);
    });

    it('a hidden region hides the marked piece inside it (the overlay folds its regions with visibility)', () => {
        const folded = el(root, { left: 0, top: 0, width: 400, height: 400 }, {}, 'visibility: hidden');
        el(folded, { left: 10, top: 10, width: 300, height: 200 }, MARK);
        expect(readHudObstacles(root)).toEqual([]);
    });

    it('a display: contents element counts by its children\'s boxes, as the HUD dock\'s items do', () => {
        const item = el(root, { left: 0, top: 0, width: 0, height: 0 }, { ...MARK, class: 'hud-dock-item' }, 'display: contents');
        el(item, { left: 1700, top: 1000, width: 120, height: 48 });
        el(item, { left: 1830, top: 1000, width: 60, height: 48 });
        el(item, { left: 1830, top: 1000, width: 60, height: 48 }, {}, 'display: none');
        // A nested display: contents is read through as well.
        const nested = el(item, null, {}, 'display: contents');
        el(nested, { left: 1600, top: 1000, width: 90, height: 48 });
        expect(readHudObstacles(root)).toEqual([
            { left: 1700, top: 1000, right: 1820, bottom: 1048 },
            { left: 1830, top: 1000, right: 1890, bottom: 1048 },
            { left: 1600, top: 1000, right: 1690, bottom: 1048 },
        ]);
    });

    it('never counts the panel being placed: not itself, nothing inside it, nothing that holds it', () => {
        const dockItem = el(root, null, MARK, 'display: contents');
        const chat = el(dockItem, { left: 12, top: 600, width: 520, height: 468 }, MARK);
        el(chat, { left: 400, top: 600, width: 30, height: 30 }, MARK);
        el(root, { left: 1580, top: 16, width: 324, height: 240 }, MARK);
        expect(readHudObstacles(root, chat)).toEqual([{ left: 1580, top: 16, right: 1904, bottom: 256 }]);
    });

    it('reads the root itself when it is marked, and takes a document as the root', () => {
        const marked = el(root, { left: 5, top: 5, width: 10, height: 10 }, MARK);
        expect(readHudObstacles(marked)).toEqual([{ left: 5, top: 5, right: 15, bottom: 15 }]);
        expect(readHudObstacles(document)).toEqual([{ left: 5, top: 5, right: 15, bottom: 15 }]);
    });
});
