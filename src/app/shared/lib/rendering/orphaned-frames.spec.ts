import {
    BLANK_TEXTURE,
    frameIsGone,
    installOrphanedFrameGuard,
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
});

describe('orphanedFrameReport', () => {
    it('groups a draw-time catch apart from a removal, and tags it', () => {
        expect(orphanedFrameReport({ scene: 'DungeonScene', live: true, type: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A Sprite in DungeonScene was about to be drawn from a removed texture',
            tags: { scene: 'DungeonScene', object: 'Sprite', texture: 'pokemon-0004-walk', caught: 'draw' },
        });
    });

    it('groups by scene and object type, with the texture as a tag', () => {
        expect(orphanedFrameReport({ scene: 'HubWorldScene', live: true, type: 'Sprite', texture: 'square-v5' })).toEqual({
            where: 'rendering/orphaned-frame',
            message: 'A texture was removed under a live Sprite in HubWorldScene',
            tags: { scene: 'HubWorldScene', object: 'Sprite', texture: 'square-v5' },
        });
    });
});
