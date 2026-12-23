import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
    BLANK_TEXTURE,
    IMAGE_TEXTURER_NODE,
    callerStack,
    frameIsGone,
    guardTexturerNode,
    installOrphanedFrameGuard,
    isDestroyedObject,
    installWebglDrawGuard,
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

    // Sentry PMD-ONLINE-BF and -BK: Phaser's update list keeps a destroyed
    // body in `getActive()` until the scene's next step, so a body destroyed
    // and its art freed in one call (a leader's species swap, the Colosseum
    // re-seating its stands) was reported as a live orphan.
    it('skips a body destroyed this step that the update list still returns', () => {
        const destroyed = { ...sprite(deadFrame()).object, scene: undefined, active: false };
        const setTexture = vi.spyOn(destroyed, 'setTexture');
        const layer = { ...sprite(deadFrame(), 'SpriteGPULayer').object, scene: undefined, active: false };
        const live = { ...sprite(deadFrame()).object, scene: { sys: {} } };
        const found = repairOrphanedObjects([sceneWith('ColosseumScene', 5, [live], [destroyed, layer, live])], 'colosseum-crowd-pack');
        expect(found).toEqual([{ scene: 'ColosseumScene', live: true, type: 'Sprite', texture: 'colosseum-crowd-pack' }]);
        expect(setTexture).not.toHaveBeenCalled();
    });

    // Sentry "A texture was removed under a live RenderTexture" (Restaurant,
    // Colosseum, Zone): `GameObject.destroy` sets `isDestroyed`, then runs
    // `preDestroy`, which frees the object's own texture, and only clears
    // `scene` at its end.
    it('skips an object part way through its own destroy (`isDestroyed` set, `scene` not yet cleared)', () => {
        const dying = Object.assign(sprite(deadFrame(), 'RenderTexture').object, { scene: { sys: {} }, isDestroyed: true });
        const setTexture = vi.spyOn(dying, 'setTexture');
        expect(isDestroyedObject(dying)).toBe(true);
        expect(isDestroyedObject({ scene: { sys: {} }, isDestroyed: false })).toBe(false);
        expect(repairOrphanedObjects([sceneWith('RestaurantScene', 5, [dying], [dying])], 'light-map')).toEqual([]);
        expect(setTexture).not.toHaveBeenCalled();
    });

    it("carries the object's name when it has one", () => {
        const named = Object.assign(sprite(deadFrame()).object, { name: 'stall-sign' });
        const unnamed = Object.assign(sprite(deadFrame()).object, { name: '' });
        expect(repairOrphanedObjects([sceneWith('HubWorldScene', 5, [named, unnamed])], 'atlas')).toEqual([
            { scene: 'HubWorldScene', live: true, type: 'Sprite', name: 'stall-sign', texture: 'atlas' },
            { scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'atlas' },
        ]);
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

    // What `GameObject.destroy` leaves on the update list until the next step.
    const destroyedBody = (frame: object, type: string) => Object.assign(sprite(frame, type).object, { scene: undefined, active: false });

    // Sentry PMD-ONLINE-BK: `ColosseumCrowd.seat` destroys every stand's
    // SpriteGPULayer (`clear`), then repacks `colosseum-crowd-pack` (`pack`),
    // in one call, and the layers were still in the update list's queue.
    it('reports nothing for a Colosseum re-seat: the stands were destroyed before their pack went', () => {
        const pack = liveFrame();
        const stands = [destroyedBody(pack, 'SpriteGPULayer'), destroyedBody(pack, 'SpriteGPULayer')];
        const { game: g, remove } = game([sceneWith('ColosseumScene', 5, [], stands)]);
        const reported: unknown[] = [];
        installOrphanedFrameGuard(g, orphan => reported.push(orphan));
        remove('colosseum-crowd-pack', pack);
        expect(reported).toEqual([]);
    });

    // Sentry PMD-ONLINE-BF / -BG: `HubWorldPlayer.switchPokemon` destroys the
    // old body, mounts the new one, then destroys the old manager, whose last
    // hold on its Idle sheet takes the sheet with it.
    it.each(['HubWorldScene', 'DistrictSouthScene'])('reports nothing for a leader\'s species swap in %s, and still a live body on the sheet', key => {
        const idle = liveFrame();
        const oldBody = destroyedBody(idle, 'Sprite');
        const follower = sprite(idle);
        const { game: g, remove } = game([sceneWith(key, 5, [follower.object], [oldBody, follower.object])]);
        const reported: unknown[] = [];
        installOrphanedFrameGuard(g, orphan => reported.push(orphan));
        remove('Idle_Anim_0025_0000', idle);
        expect(reported).toEqual([{ scene: key, live: true, type: 'Sprite', texture: 'Idle_Anim_0025_0000', via: 'event', stack: expect.any(String) }]);
    });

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
        expect(reported).toEqual([{ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk', via: 'event', stack: expect.any(String) }]);

        remove('pokemon-0019-idle', leavingKeeper.object.frame as Record<string, unknown>);
        expect(frameIsGone(leavingKeeper.object.frame)).toBe(false);
        expect(reported).toHaveLength(1);

        release();
        expect(listeners.size).toBe(0);
    });

    /**
     * Phaser's own classes from the vendor source: `GameObject.destroy`
     * (through `RenderTexture`), `RenderTexture.preDestroy`,
     * `Texture.destroy` and `Frame.destroy`. A game object's module pulls in
     * `CanvasFeatures`, which probes a 2D context as it loads, and jsdom has
     * none: a stand-in answers that probe for the require alone.
     */
    function vendor<T>(path: string): T {
        const require = createRequire(join(process.cwd(), 'package.json'));
        const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            fillRect: () => undefined, getImageData: () => null, putImageData: () => undefined, drawImage: () => undefined,
        } as never);
        try {
            return require(join(process.cwd(), 'node_modules/phaser/src', path)) as T;
        } finally {
            context.mockRestore();
        }
    }

    it('reports nothing when a RenderTexture destroys itself (its `preDestroy` frees its own texture), and still a live Image showing that texture, naming who freed it', () => {
        interface Proto { prototype: object }
        const RenderTexture = vendor<Proto>('gameobjects/rendertexture/RenderTexture.js');
        const Texture = vendor<Proto>('textures/Texture.js');
        const Frame = vendor<Proto>('textures/Frame.js');

        const removedKeys: string[] = [];
        const textures = {
            on: vi.fn(),
            off: vi.fn(),
            removeKey(key: string) { removedKeys.push(key); return textures; },
        };
        const frame = Object.assign(Object.create(Frame.prototype) as Record<string, unknown>, liveFrame());
        const texture = Object.assign(Object.create(Texture.prototype) as Record<string, unknown>, {
            key: 'light-map', manager: textures, source: [], dataSource: [], frames: { __BASE: frame },
        });
        frame['texture'] = texture;

        const display: unknown[] = [];
        const settings = { key: 'RestaurantScene', status: 5 };
        const sceneObject = {
            sys: {
                settings,
                displayList: {
                    list: display,
                    exists: (o: unknown) => display.includes(o),
                    remove: (o: unknown) => { display.splice(display.indexOf(o), 1); },
                    queueDepthSort: () => undefined,
                    events: { emit: () => undefined },
                },
                updateList: { getActive: () => [], remove: () => undefined },
            },
        };
        // The light map's layer: a RenderTexture as `new RenderTexture` leaves one.
        const layer = Object.assign(Object.create(RenderTexture.prototype) as Record<string, unknown>, {
            _events: {}, _eventsCount: 0, type: 'RenderTexture', name: 'light-map-layer',
            scene: sceneObject, ignoreDestroy: false, _saved: false, texture, frame,
        }) as unknown as { destroy: () => void; scene?: unknown; isDestroyed?: boolean };
        // Something else still showing the layer's texture: a real lead.
        const stamp = Object.assign(sprite(frame, 'Image').object, { name: 'light-stamp', scene: sceneObject });
        display.push(layer, stamp);

        const reported: { type: string; via?: string; stack?: string }[] = [];
        installOrphanedFrameGuard({ textures, scene: { scenes: [sceneObject] } }, orphan => reported.push(orphan));
        layer.destroy();

        expect(removedKeys).toEqual(['light-map']);
        expect(layer.isDestroyed).toBe(true);
        expect(layer.scene).toBeUndefined();
        expect(display).toEqual([stamp]);
        expect(reported).toEqual([{
            scene: 'RestaurantScene', live: true, type: 'Image', name: 'light-stamp', texture: 'light-map',
            via: 'removeKey', stack: expect.stringContaining('RenderTexture.js'),
        }]);
        expect(frameIsGone(stamp.frame)).toBe(false);
    });

    // "A texture was removed under a live Video in TitleScene", texture
    // `bootGlow` (error reports read 2026-12-23): the loop has no texture
    // until its first decoded frame, and the loading screen's art goes first.
    it('reports nothing for a Video with no picture yet when the loading screen\'s glow goes, and leaves it alone', () => {
        const Video = vendor<{ prototype: object }>('gameobjects/video/Video.js');
        const loop = Object.assign(Object.create(Video.prototype) as Record<string, unknown>, {
            type: 'Video', scene: { sys: {} }, isDestroyed: false,
        });
        expect(loop['frame']).toBeNull();
        const setTexture = vi.fn();
        loop['setTexture'] = setTexture;
        const poster = sprite(liveFrame(), 'Image');
        const { game: g, remove } = game([sceneWith('TitleScene', 5, [poster.object, loop], [loop])]);
        const reported: unknown[] = [];
        installOrphanedFrameGuard(g, orphan => reported.push(orphan));

        remove('bootGlow', liveFrame());
        expect(reported).toEqual([]);
        expect(setTexture).not.toHaveBeenCalled();

        // Once it shows a frame, losing that one is a real lead again.
        Object.assign(loop, { texture: { key: 'loop' }, frame: deadFrame() });
        remove('loop', liveFrame());
        expect(reported).toEqual([expect.objectContaining({ type: 'Video', texture: 'loop' })]);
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
        expect(reported).toEqual([{ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'rt-snapshot', via: 'removeKey', stack: expect.any(String) }]);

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

describe('installWebglDrawGuard', () => {
    /**
     * Phaser 4.2.1's `SubmitterQuad`, as far as this matters: `run` is on the
     * prototype, and its texturer reads `frame.source.resolution`, which is
     * PMD-ONLINE-M's throw (`TexturerImage.run`, #6007).
     */
    class SubmitterQuad {
        readonly drawn: unknown[] = [];
        run(_context: unknown, gameObject: { frame: { source: { resolution: number } } }): void {
            void gameObject.frame.source.resolution;
            this.drawn.push(gameObject);
        }
    }

    function webgl() {
        const submitter = new SubmitterQuad();
        const getNode = vi.fn((name: string) => (name === 'SubmitterQuad' ? submitter : null));
        return { game: { renderer: { renderNodes: { getNode } } }, submitter, getNode };
    }

    /** One submit, as an Image's WebGL renderer makes it. */
    const submit = (submitter: SubmitterQuad, object: unknown) =>
        submitter.run({}, object as never);

    function inScene<T extends { frame: unknown }>(object: T, key = 'DungeonScene', status = 5) {
        return Object.assign(object, {
            scene: { sys: { settings: { key, status } } },
            texture: { key: 'pokemon-0004-walk' },
        });
    }

    it('repairs an object drawn from a destroyed frame onto the blank texture, skips its submit and reports it once', () => {
        const { game, submitter } = webgl();
        const reported: unknown[] = [];
        installWebglDrawGuard(game, orphan => reported.push(orphan));
        const walker = sprite(deadFrame());
        inScene(walker.object);

        expect(() => submit(submitter, walker.object)).not.toThrow();
        expect(walker.calls).toEqual(['stop', `setTexture ${BLANK_TEXTURE}`]);
        expect(frameIsGone(walker.object.frame)).toBe(false);
        expect(submitter.drawn).toEqual([]);
        expect(reported).toEqual([
            { scene: 'DungeonScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' },
        ]);

        // Repaired: the next frame draws it (blank), with no second report.
        submit(submitter, walker.object);
        expect(submitter.drawn).toEqual([walker.object]);
        expect(reported).toHaveLength(1);
    });

    it('reports an object it cannot repair once, and keeps skipping it', () => {
        const { game, submitter } = webgl();
        const onCaught = vi.fn();
        installWebglDrawGuard(game, onCaught);
        const stuck = inScene({
            type: 'Image',
            frame: deadFrame(),
            setTexture: () => { throw new Error('no texture manager'); },
            setVisible: vi.fn(),
        });
        submit(submitter, stuck);
        submit(submitter, stuck);
        expect(submitter.drawn).toEqual([]);
        expect(onCaught).toHaveBeenCalledTimes(1);
        expect(stuck.setVisible).toHaveBeenCalledWith(false);
    });

    it('passes a live frame, and an object that shows no frame, through untouched', () => {
        const { game, submitter } = webgl();
        const onCaught = vi.fn();
        installWebglDrawGuard(game, onCaught);
        const walker = sprite(liveFrame());
        const frame = walker.object.frame;
        submit(submitter, walker.object);
        expect(submitter.drawn).toEqual([walker.object]);
        expect(walker.object.frame).toBe(frame);
        expect(walker.calls).toEqual([]);
        expect(onCaught).not.toHaveBeenCalled();
    });

    it('a report that throws never escapes the render', () => {
        const { game, submitter } = webgl();
        installWebglDrawGuard(game, () => { throw new Error('reporter down'); });
        expect(() => submit(submitter, inScene(sprite(deadFrame()).object))).not.toThrow();
    });

    it('the release restores the original method', () => {
        const { game, submitter } = webgl();
        const original = submitter.run;
        const release = installWebglDrawGuard(game);
        expect(submitter.run).not.toBe(original);
        release();
        expect(submitter.run).toBe(original);
        expect(Object.prototype.hasOwnProperty.call(submitter, 'run')).toBe(false);
        expect(() => submit(submitter, sprite(deadFrame()).object)).toThrow();
    });

    it('is a no-op on the Canvas renderer, which has no render nodes', () => {
        const canvasRenderer = { type: 1, batchSprite: vi.fn() };
        const before = { ...canvasRenderer };
        const release = installWebglDrawGuard({ renderer: canvasRenderer });
        expect(canvasRenderer).toEqual(before);
        expect(() => release()).not.toThrow();
        expect(() => installWebglDrawGuard({})()).not.toThrow();
    });

    it('is installed and released by installOrphanedFrameGuard, reporting through its onOrphan', () => {
        const { game, submitter, getNode } = webgl();
        const original = submitter.run;
        const reported: unknown[] = [];
        const release = installOrphanedFrameGuard({ ...game, textures: { on: vi.fn(), off: vi.fn() } }, orphan => reported.push(orphan));
        expect(getNode).toHaveBeenCalledWith('SubmitterQuad');
        submit(submitter, inScene(sprite(deadFrame()).object, 'HubWorldScene', 8));
        expect(reported).toEqual([
            { scene: 'HubWorldScene', live: false, type: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' },
        ]);
        release();
        expect(submitter.run).toBe(original);
    });

    it('waits for `ready` when installed before the renderer has built its nodes, as right after `new Phaser.Game`', () => {
        const { submitter, getNode } = webgl();
        const original = submitter.run;
        const renderer: { renderNodes: { getNode: typeof getNode } | null } = { renderNodes: null };
        let ready: (() => void) | undefined;
        const reported: unknown[] = [];
        const release = installOrphanedFrameGuard(
            {
                renderer,
                textures: { on: vi.fn(), off: vi.fn() },
                events: { once: (_event: string, fn: () => void) => { ready = fn; }, off: vi.fn() },
            },
            orphan => reported.push(orphan),
        );
        expect(submitter.run).toBe(original);

        renderer.renderNodes = { getNode };
        ready?.();
        expect(getNode).toHaveBeenCalledWith('SubmitterQuad');
        expect(() => submit(submitter, inScene(sprite(deadFrame()).object))).not.toThrow();
        expect(reported).toEqual([
            { scene: 'DungeonScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' },
        ]);
        release();
        expect(submitter.run).toBe(original);
    });
});

describe('orphanedFrameReport', () => {
    it('groups a draw-time catch apart from a removal, and tags it', () => {
        expect(orphanedFrameReport({ scene: 'DungeonScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A Sprite in DungeonScene was about to be drawn from a removed texture',
            tags: { scene: 'DungeonScene', object: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' },
            extra: {},
        });
    });

    it('groups by scene and object type, with the texture as a tag', () => {
        expect(orphanedFrameReport({ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'square-v5' })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A texture was removed under a live Sprite in HubWorldScene',
            tags: { scene: 'HubWorldScene', object: 'Sprite', texture: 'square-v5' },
            extra: {},
        });
    });

    it("tags the object's name and the removal path, and carries the freeing call's stack as an extra, the message unchanged", () => {
        expect(orphanedFrameReport({
            scene: 'HubWorldScene', live: true, type: 'Sprite', name: 'leader', texture: 'Idle_Anim_0025_0000',
            via: 'removeKey', stack: 'at unloadAllExcept (sprites.js:1:2)',
        })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A texture was removed under a live Sprite in HubWorldScene',
            tags: { scene: 'HubWorldScene', object: 'Sprite', texture: 'Idle_Anim_0025_0000', name: 'leader', via: 'removeKey' },
            extra: { stack: 'at unloadAllExcept (sprites.js:1:2)' },
        });
    });
});

describe('callerStack', () => {
    it('is the current call\'s stack without its "Error" line, and leaves the frame limit as it was', () => {
        const limit = (Error as { stackTraceLimit?: number }).stackTraceLimit;
        function freeTheAtlas(): string | undefined { return callerStack(); }
        const stack = freeTheAtlas();
        expect(stack).toContain('freeTheAtlas');
        expect(stack?.startsWith('Error')).toBe(false);
        expect((Error as { stackTraceLimit?: number }).stackTraceLimit).toBe(limit);
    });
});
