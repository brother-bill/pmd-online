import {
    BLANK_TEXTURE,
    frameIsGone,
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
