import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
    BLANK_TEXTURE,
    IMAGE_TEXTURER_NODE,
    frameIsGone,
    guardTexturerNode,
    installOrphanedFrameGuard,
    orphanedFrameReport,
    repairOrphanedObject,
    repairOrphanedObjects,
} from './orphaned-frames';

/**
 * A texture removed under a live object (Sentry PMD-ONLINE-M, -N, -31; the
 * dec7 "frozen in town" reports): the object is moved onto a blank texture
 * in the same call, so nothing in Phaser's step reads a dead frame.
 */

/** A frame as Phaser's `Frame.destroy` leaves it, or a live one. */
const liveFrame = () => ({ source: { resolution: 1 }, data: { sourceSize: { w: 32, h: 32 } }, texture: { key: 'atlas' } });
const deadFrame = () => ({ source: null, data: null, texture: null });

/** A Sprite double: `setTexture` gives it a live frame of the named texture. */
function sprite(frame: object | null, type = 'Sprite') {
    const calls: string[] = [];
    const object = {
        type,
        frame,
        anims: { stop: () => { calls.push('stop'); } },
        setTexture(key: string) {
            calls.push(`setTexture ${key}`);
            object.frame = { ...liveFrame(), texture: { key } };
            return object;
        },
        setVisible(visible: boolean) { calls.push(`visible ${visible}`); return object; },
    };
    return { object, calls };
}

function sceneWith(key: string, status: number, display: unknown[], stepped: unknown[] = []): { sys: { settings: { key: string; status: number }; displayList: { list: unknown[] }; updateList: { getActive: () => unknown[] } } } {
    return {
        sys: {
            settings: { key, status },
            displayList: { list: display },
            updateList: { getActive: () => stepped },
        },
    };
}

describe('frameIsGone', () => {
    it('tells a destroyed frame (any of source, data, texture nulled) from a live one', () => {
        expect(frameIsGone(liveFrame())).toBe(false);
        expect(frameIsGone(deadFrame())).toBe(true);
        expect(frameIsGone({ ...liveFrame(), source: null })).toBe(true);
        expect(frameIsGone({ ...liveFrame(), data: null })).toBe(true);
        expect(frameIsGone(null)).toBe(true);
    });
});

describe('repairOrphanedObject', () => {
    it('stops the animation, then puts the object on the blank texture', () => {
        const { object, calls } = sprite(deadFrame());
        expect(repairOrphanedObject(object)).toBe(true);
        expect(calls).toEqual(['stop', `setTexture ${BLANK_TEXTURE}`]);
        expect(frameIsGone(object.frame)).toBe(false);
    });

    it('leaves a live object, and anything that shows no frame (a container, a graphics), alone', () => {
        const { object, calls } = sprite(liveFrame());
        expect(repairOrphanedObject(object)).toBe(false);
        expect(repairOrphanedObject({ type: 'Container', list: [] })).toBe(false);
        expect(repairOrphanedObject({ type: 'Graphics' })).toBe(false);
        expect(calls).toEqual([]);
    });

    it('hides an object it cannot re-texture, and never throws', () => {
        const object = {
            type: 'Sprite',
            frame: deadFrame(),
            anims: { stop: () => { throw new Error('anims gone'); } },
            setTexture: () => { throw new Error('no texture manager'); },
            setVisible: vi.fn(),
        };
        expect(() => repairOrphanedObject(object)).not.toThrow();
        expect(object.setVisible).toHaveBeenCalledWith(false);
    });
});

describe('repairOrphanedObjects', () => {
    it('reaches into containers and the update list, and says which scene and whether it is the live one', () => {
        const inContainer = sprite(deadFrame());
        const steppedOnly = sprite(deadFrame());
        const fine = sprite(liveFrame());
        const leaving = sprite(deadFrame(), 'Image');
        const found = repairOrphanedObjects([
            sceneWith('HubWorldScene', 5, [{ type: 'Container', list: [inContainer.object, fine.object] }], [steppedOnly.object]),
            sceneWith('DungeonScene', 8, [leaving.object]),
        ], 'pokemon-0004-walk');
        expect(found).toEqual([
            { scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk' },
            { scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk' },
            { scene: 'DungeonScene', live: false, type: 'Image', texture: 'pokemon-0004-walk' },
        ]);
        expect(fine.calls).toEqual([]);
    });

    it('repairs an object once even when it is on both lists', () => {
        const both = sprite(deadFrame());
        expect(repairOrphanedObjects([sceneWith('S', 5, [both.object], [both.object])])).toHaveLength(1);
        expect(both.calls.filter(call => call === 'stop')).toHaveLength(1);
    });
});

describe('installOrphanedFrameGuard', () => {
    /** A texture manager that destroys the frame, then emits, as Phaser's `remove` does. */
    function game(scenes: ReturnType<typeof sceneWith>[]) {
        const listeners = new Map<string, (key: unknown) => void>();
        const textures = {
            on: (event: string, fn: (key: unknown) => void) => { listeners.set(event, fn); },
            off: (event: string) => { listeners.delete(event); },
        };
        const remove = (key: string, frame: Record<string, unknown>) => {
            Object.assign(frame, deadFrame());
            listeners.get('removetexture')?.(key);
        };
        return { game: { textures, scene: { scenes } }, remove, listeners };
    }

    it('repairs in the removing call, before anything can draw, and reports only a running scene\'s objects', () => {
        const walker = sprite(liveFrame());
        const leavingKeeper = sprite(liveFrame());
        const { game: g, remove, listeners } = game([
            sceneWith('HubWorldScene', 5, [walker.object]),
            sceneWith('DungeonScene', 8, [leavingKeeper.object]),
        ]);
        const reported: unknown[] = [];
        const release = installOrphanedFrameGuard(g, orphan => reported.push(orphan));
        remove('pokemon-0004-walk', walker.object.frame as Record<string, unknown>);
        expect(frameIsGone(walker.object.frame)).toBe(false);
        expect(reported).toEqual([{ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk' }]);

        remove('pokemon-0019-idle', leavingKeeper.object.frame as Record<string, unknown>);
        expect(frameIsGone(leavingKeeper.object.frame)).toBe(false);
        expect(reported).toHaveLength(1);

        release();
        expect(listeners.size).toBe(0);
    });

    it('a game with no texture manager yet is left alone', () => {
        expect(() => installOrphanedFrameGuard({})()).not.toThrow();
    });

    it('repairs when a texture is destroyed on its own (`Texture.destroy` only calls `removeKey`), and sweeps once for a `remove`', () => {
        const walker = sprite(liveFrame());
        const scenes = [sceneWith('HubWorldScene', 5, [walker.object])];
        const removedKeys: string[] = [];
        const listeners = new Map<string, (key: unknown) => void>();
        const textures = {
            on: (event: string, fn: (key: unknown) => void) => { listeners.set(event, fn); },
            off: (event: string) => { listeners.delete(event); },
            removeKey(key: string) { removedKeys.push(key); return textures; },
        };
        const originalRemoveKey = textures.removeKey;
        const reported: unknown[] = [];
        const release = installOrphanedFrameGuard({ textures, scene: { scenes } }, orphan => reported.push(orphan));

        // A RenderTexture going: its frames die, then `removeKey`, no event.
        Object.assign(walker.object.frame as object, deadFrame());
        textures.removeKey('rt-snapshot');
        expect(removedKeys).toEqual(['rt-snapshot']);
        expect(frameIsGone(walker.object.frame)).toBe(false);
        expect(reported).toEqual([{ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'rt-snapshot' }]);

        // `remove`: destroy (→ removeKey) then the event, swept once.
        Object.assign(walker.object.frame as object, deadFrame());
        textures.removeKey('pokemon-0004-walk');
        listeners.get('removetexture')?.('pokemon-0004-walk');
        expect(reported).toHaveLength(2);

        release();
        expect(textures.removeKey).toBe(originalRemoveKey);
        expect(listeners.size).toBe(0);
    });

    it('guards the WebGL image texturer once the renderer has built its nodes (`ready`), never before', () => {
        const node = { run: vi.fn() };
        const originalRun = node.run;
        let ready: (() => void) | undefined;
        const renderer: { renderNodes: { getNode: (name: string) => unknown } | null } = { renderNodes: null };
        const g = {
            textures: { getFrame: () => liveFrame() },
            renderer,
            events: { once: (_event: string, fn: () => void) => { ready = fn; }, off: vi.fn() },
        };
        const release = installOrphanedFrameGuard(g);
        expect(node.run).toBe(originalRun);
        renderer.renderNodes = { getNode: name => (name === IMAGE_TEXTURER_NODE ? node : null) };
        ready?.();
        expect(node.run).not.toBe(originalRun);
        release();
        expect(node.run).toBe(originalRun);
    });

    it('the Canvas renderer, which has no render nodes, is swept only', () => {
        const g = { renderer: {}, events: { once: vi.fn(), off: vi.fn() } };
        expect(() => installOrphanedFrameGuard(g)()).not.toThrow();
    });
});

describe('guardTexturerNode (PMD-ONLINE-M: "Cannot read properties of null (reading \'resolution\') at initialize.run")', () => {
    /** Phaser's own `TexturerImage` (minified `initialize.run`), from the vendor source. */
    function vendorTexturer(): { run: (ctx: unknown, gameObject: unknown) => void; frameWidth: number } {
        const require = createRequire(join(process.cwd(), 'package.json'));
        const Ctor = require(
            join(process.cwd(), 'node_modules/phaser/src/renderer/webgl/renderNodes/texturer/TexturerImage.js'),
        ) as new (manager: unknown) => { run: (ctx: unknown, gameObject: unknown) => void; frameWidth: number };
        return new Ctor({});
    }

    /** A frame as `Frame.destroy` leaves it: the numbers kept, `source`, `data` and `texture` nulled. */
    const destroyedFrame = () => ({ cutWidth: 32, cutHeight: 32, source: null, data: null, texture: null, customData: null });

    it("is the crash: Phaser's texturer throws on a destroyed frame", () => {
        const texturer = vendorTexturer();
        expect(() => texturer.run({}, { type: 'Sprite', frame: destroyedFrame() })).toThrow(/resolution/);
    });

    it('repairs the object onto the blank texture before the texturer reads it, and reports it', () => {
        const texturer = vendorTexturer();
        const walker = sprite(destroyedFrame());
        (walker.object as Record<string, unknown>)['texture'] = { key: 'pokemon-0004-walk' };
        (walker.object as Record<string, unknown>)['scene'] = { sys: { settings: { key: 'HubWorldScene', status: 5 } } };
        walker.object.setTexture = (key: string) => {
            walker.calls.push(`setTexture ${key}`);
            walker.object.frame = { ...liveFrame(), cutWidth: 32, cutHeight: 32, texture: { key } };
            return walker.object;
        };
        const reported: unknown[] = [];
        guardTexturerNode(texturer, orphan => reported.push(orphan));
        expect(() => texturer.run({}, walker.object)).not.toThrow();
        expect(walker.calls).toEqual(['stop', `setTexture ${BLANK_TEXTURE}`]);
        expect(texturer.frameWidth).toBe(32);
        expect(reported).toEqual([{ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk' }]);
    });

    it('draws one it cannot re-texture from the blank frame this once, rather than throw', () => {
        const texturer = vendorTexturer();
        const object = {
            type: 'Image',
            frame: destroyedFrame() as object,
            setTexture: () => { throw new Error('scene gone'); },
            setVisible: vi.fn(),
        };
        guardTexturerNode(texturer, () => undefined, () => ({ ...liveFrame(), cutWidth: 1, cutHeight: 1 }));
        expect(() => texturer.run({}, object)).not.toThrow();
        expect(frameIsGone(object.frame as never)).toBe(false);
        expect(object.setVisible).toHaveBeenCalledWith(false);
    });

    it('leaves a live object to the texturer untouched, and a report that throws never stops the draw', () => {
        const texturer = vendorTexturer();
        const fine = sprite({ ...liveFrame(), cutWidth: 16, cutHeight: 8 });
        guardTexturerNode(texturer, () => { throw new Error('report'); });
        texturer.run({}, fine.object);
        expect(fine.calls).toEqual([]);
        expect(texturer.frameWidth).toBe(16);
        const dead = sprite(destroyedFrame());
        expect(() => texturer.run({}, dead.object)).not.toThrow();
    });

    it('the release puts the node back', () => {
        const node = { run: vi.fn() };
        const original = node.run;
        guardTexturerNode(node, () => undefined)();
        expect(node.run).toBe(original);
    });
});

describe('orphanedFrameReport', () => {
    it('groups by scene and object type, with the texture as a tag', () => {
        expect(orphanedFrameReport({ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'square-v5' })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A texture was removed under a live Sprite in HubWorldScene',
            tags: { scene: 'HubWorldScene', object: 'Sprite', texture: 'square-v5' },
        });
    });
});
