import { EventEmitter } from 'node:events';
import { ACCESSORY_FIT_REACH, ACCESSORY_FIT_RULES } from '@singularity/pmd-contracts';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import { vi } from 'vitest';
import { ACCESSORIES } from '../../config/accessories.config';
import { DISTRICT_DEPTHS, districtActorDepth, districtPropDepth } from '../../../core/scenes/district-kit/district-plumbing';
import { dungeonActorDepth, dungeonPropDepth } from './dungeon-depth';
import { PokemonAccessoryRig, accessoryDepth, normalizeAccessoryFit, sameAccessoryFit, wornAccessoryFit } from './pokemon-accessory-rig';
import type { AccessoryCell, CosmeticBodyFit, OffsetData } from '../sprites/accessory-pose';
import { PMDAnimationDriver } from './pmd-animation-driver';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';

function rigScene() {
    const events = new EventEmitter();
    const images: ReturnType<typeof makeImage>[] = [];
    const context = { fillStyle: '', fillRect: vi.fn() };
    const texture = { add: vi.fn(), refresh: vi.fn(), getContext: () => context };
    let generated = false;
    const scene = {
        events,
        textures: {
            exists: vi.fn(() => generated),
            createCanvas: vi.fn(() => { generated = true; return texture; }),
        },
        add: {
            image: vi.fn((_x: number, _y: number, _key: string, frame: string) => { const image = makeImage(frame); images.push(image); return image; }),
            sprite: vi.fn(() => body),
        },
        cache: { json: { get: vi.fn() } },
    };
    const body = Object.assign(new EventEmitter(), {
        x: 100, y: 200, width: 32, height: 40, displayOriginX: 16, displayOriginY: 20,
        scaleX: 2, scaleY: 2, rotation: 0, depth: 10, alpha: 1, visible: true, active: true,
        flipX: false, flipY: false, scrollFactorX: 1, scrollFactorY: 1, cameraFilter: 0,
        parentContainer: null,
        frame: { name: 'Walk-Anim_000_000.png' }, texture: { key: 'Walk_Anim_0025_0000' },
        scene, setDepth: vi.fn().mockReturnThis(),
    });
    let offsets: OffsetData | undefined = walkOffsets;
    const readOffsets = vi.fn(() => offsets);
    let fit: CosmeticBodyFit | undefined;
    const readFit = vi.fn(() => fit);
    let cell: AccessoryCell | undefined;
    const readCell = vi.fn(() => cell);
    const mount = (defs = [ACCESSORIES[0]], nudge?: AccessoryFit) => new PokemonAccessoryRig(
        scene as unknown as Phaser.Scene, body as unknown as Phaser.GameObjects.Sprite, defs, readOffsets, readFit, nudge, readCell,
    );
    return {
        scene, body, events, images, mount, readOffsets, readFit, readCell,
        setCell: (value: AccessoryCell | undefined) => { cell = value; },
        setOffsets: (value: OffsetData | undefined) => { offsets = value; },
        setFit: (value: CosmeticBodyFit | undefined) => { fit = value; },
    };
}

function makeImage(frameName = '') {
    return {
        frame: { name: frameName },
        setFrame: vi.fn(function (this: { frame: { name: string } }, name: string) { this.frame = { name }; return this; }),
        setName: vi.fn().mockReturnThis(), setOrigin: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(), setPosition: vi.fn().mockReturnThis(),
        setScale: vi.fn().mockReturnThis(), setFlip: vi.fn().mockReturnThis(),
        setRotation: vi.fn().mockReturnThis(),
        depth: 0,
        setDepth: vi.fn(function (this: { depth: number }, depth: number) { this.depth = depth; return this; }),
        setAlpha: vi.fn().mockReturnThis(), setScrollFactor: vi.fn().mockReturnThis(),
        cameraFilter: 0, destroy: vi.fn(),
    };
}

describe('PokemonAccessoryRig', () => {
    it('tracks tween movement between animation frames, body origin/scale/flip/rotation and relative depth', () => {
        const f = rigScene();
        f.mount();
        const image = f.images[0];
        // Head (15,14), hat offset (0,-5), untrimmed origin (16,20), scale 2.
        expect(image.setPosition).toHaveBeenLastCalledWith(98, 178);
        expect(image.setDepth).toHaveBeenLastCalledWith(accessoryDepth(10, 'front'));
        f.body.x = 120;
        f.body.flipX = true;
        f.body.displayOriginX = 8;
        f.body.rotation = Math.PI / 2;
        f.body.alpha = 0.4;
        f.body.depth = 400;
        f.body.cameraFilter = 2;
        f.events.emit('postupdate');
        expect(image.setPosition).toHaveBeenLastCalledWith(142, 218);
        expect(image.setFlip).toHaveBeenLastCalledWith(true, false);
        expect(image.setRotation).toHaveBeenLastCalledWith(Math.PI / 2);
        expect(image.setAlpha).toHaveBeenLastCalledWith(0.4);
        expect(image.setDepth).toHaveBeenLastCalledWith(accessoryDepth(400, 'front'));
        expect(image.cameraFilter).toBe(2);
    });

    it('uses the displayed frame on direction changes and holds stopped frames', () => {
        const f = rigScene();
        f.mount();
        f.body.frame = { name: 'Walk-Anim_004_001.png' };
        f.events.emit('postupdate');
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(98, 174);
        // A hat sits over the head facing away too (the placement audit, 2026-12-02).
        expect(f.images[0].setDepth).toHaveBeenLastCalledWith(accessoryDepth(10, 'front'));
        f.body.y = 210;
        f.events.emit('postupdate');
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(98, 184);
        expect(f.readOffsets).toHaveBeenLastCalledWith('Walk', 'Walk_Anim_0025_0000');
    });

    it('re-seats a worn piece the frame the body\'s measured seats arrive, and reads them by texture', () => {
        const f = rigScene();
        f.mount();
        // Default seat: head (15,14), straw hat (0,-5) → (98, 178) as above.
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(98, 178);
        // The table lands: the hat's slot seat facing down is 10px over the dot, 1px right.
        const hat = Array.from({ length: 8 }, () => ({ x: 1, y: -10 }));
        f.setFit({ hat });
        f.events.emit('postupdate');
        // Its own offset is kept: -5 is 2 under the default seat's -7, so it lands at -10 + 2 = -8.
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(100, 172);
        expect(f.readFit).toHaveBeenLastCalledWith('Walk_Anim_0025_0000');
    });

    it('hides missing data, recovers when it arrives, and respects visibility', () => {
        const f = rigScene();
        f.setOffsets(undefined);
        f.mount();
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(false);
        f.setOffsets(walkOffsets);
        f.events.emit('postupdate');
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(true);
        f.body.visible = false;
        f.events.emit('postupdate');
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(false);
        f.body.visible = true;
        f.body.frame = { name: 'Sleep-Anim_000_000.png' };
        f.events.emit('postupdate');
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(false);
    });

    it('goes with a body that was destroyed without telling it, instead of throwing every frame', () => {
        const f = rigScene();
        f.mount();
        f.body.removeAllListeners();
        (f.body as { scene: unknown }).scene = undefined;
        (f.body as { texture: unknown }).texture = null;
        expect(() => f.events.emit('postupdate')).not.toThrow();
        expect(f.images[0].destroy).toHaveBeenCalledTimes(1);
        expect(f.events.listenerCount('postupdate')).toBe(0);
    });

    it('hides for a frame while its live body has no texture, and comes back with it', () => {
        const f = rigScene();
        f.mount();
        const texture = f.body.texture;
        (f.body as { texture: unknown }).texture = null;
        expect(() => f.events.emit('postupdate')).not.toThrow();
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(false);
        expect(f.images[0].destroy).not.toHaveBeenCalled();
        f.body.texture = texture;
        f.events.emit('postupdate');
        expect(f.images[0].setVisible).toHaveBeenLastCalledWith(true);
    });

    it('mirrors a bottom-edge pivot along with vertical flips so the hat stays attached', () => {
        const f = rigScene();
        f.body.flipY = true;
        f.mount();
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(98, 222);
        expect(f.images[0].setOrigin).toHaveBeenLastCalledWith(0.5, 1 - 6 / 7);
        f.body.frame = { name: 'Walk-Anim_002_000.png' };
        f.events.emit('postupdate');
        expect(f.images[0].setRotation).toHaveBeenLastCalledWith(-12 * Math.PI / 180);
    });

    it('swaps a pair of glasses to the lens cut its facing shows, and back', () => {
        const f = rigScene();
        const sunglasses = ACCESSORIES.find(def => def.id === 'sunglasses')!;
        f.mount([sunglasses]);
        const image = f.images[0];
        // Straight on: the drawing as authored, its own 5.5 pivot over 11 columns.
        expect(image.frame.name).toBe('sunglasses');
        expect(image.setOrigin).toHaveBeenLastCalledWith(5.5 / 11, 1 / 3);
        const cases = [
            [2, 'sunglasses#profile-left', 5.5 / 8],
            // A diagonal draws the pair as authored (owner review 2026-12-03, `fitted-facings.ts`).
            [1, 'sunglasses', 5.5 / 11],
            [6, 'sunglasses#profile-right', 2.5 / 8],
            [7, 'sunglasses', 5.5 / 11],
            [0, 'sunglasses', 5.5 / 11],
        ] as const;
        for (const [direction, frame, originX] of cases) {
            f.body.frame = { name: `Walk-Anim_${String(direction).padStart(3, '0')}_000.png` };
            f.events.emit('postupdate');
            expect(image.frame.name).toBe(frame);
            expect(image.setOrigin).toHaveBeenLastCalledWith(originX, 1 / 3);
        }
        // Every cut is a frame of the one shared atlas.
        const added = (f.scene.textures.createCanvas.mock.results[0].value as { add: { mock: { calls: unknown[][] } } }).add.mock.calls.map(call => call[0]);
        expect(added).toEqual(expect.arrayContaining(['sunglasses', 'sunglasses#profile-left', 'sunglasses#quarter-away-right']));
    });

    it('shares one atlas and creates only one Image per equipped item, without extra sprite animations', () => {
        const f = rigScene();
        const first = f.mount([ACCESSORIES[0], ACCESSORIES[2]]);
        const second = f.mount();
        for (let i = 0; i < 20; i++) f.events.emit('postupdate');
        expect(f.scene.textures.createCanvas).toHaveBeenCalledTimes(1);
        expect(f.scene.add.image).toHaveBeenCalledTimes(3);
        expect(f.scene.add.sprite).not.toHaveBeenCalled();
        expect(f.images.every(image => image.setDepth.mock.calls.length === 1)).toBe(true);
        first.destroy();
        second.destroy();
    });

    it.each(['destroy', 'shutdown', 'unequip'])('cleans images and both emitters on %s, idempotently', event => {
        const f = rigScene();
        const rig = f.mount();
        if (event === 'destroy') f.body.emit(event);
        else if (event === 'shutdown') f.events.emit(event);
        else rig.destroy();
        rig.destroy();
        expect(f.images[0].destroy).toHaveBeenCalledTimes(1);
        expect(f.events.listenerCount('postupdate')).toBe(0);
        expect(f.events.listenerCount('shutdown')).toBe(0);
        expect(f.body.listenerCount('destroy')).toBe(0);
    });

    it('adds no work to unequipped drivers and replaces/removes equipped slots', () => {
        const f = rigScene();
        const scene = f.scene as unknown as Phaser.Scene;
        const manager = new PokemonSpriteManager(scene, '0025');
        const driver = new PMDAnimationDriver(scene, manager);
        driver.initSprites(0, 0);
        expect(f.events.listenerCount('postupdate')).toBe(0);
        expect(f.scene.add.image).not.toHaveBeenCalled();
        expect(driver.setAccessories(['straw-hat', 'gold-pendant'])).toEqual(['straw-hat', 'gold-pendant']);
        // Presence may repeat every frame: unchanged ids must allocate nothing.
        driver.setAccessories(['gold-pendant', 'straw-hat']);
        expect(f.images).toHaveLength(2);
        expect(f.images.every(image => image.destroy.mock.calls.length === 0)).toBe(true);
        expect(driver.getAccessories()).toEqual(['straw-hat', 'gold-pendant']);
        driver.setAccessories(['ribbon-hat']);
        expect(f.images.slice(0, 2).every(image => image.destroy.mock.calls.length === 1)).toBe(true);
        expect(f.events.listenerCount('postupdate')).toBe(1);
        driver.setAccessories([]);
        expect(f.events.listenerCount('postupdate')).toBe(0);
        expect(f.images[2].destroy).toHaveBeenCalledTimes(1);
    });

    it('sorts on the depth next to its body, and hands its images over to be mirrored', () => {
        const f = rigScene();
        const rig = f.mount();
        expect(f.images[0].setDepth).toHaveBeenLastCalledWith(accessoryDepth(10, 'front'));
        expect(f.images[0].depth).toBeGreaterThan(10);
        // The club's polished floor needs the images themselves to mirror —
        // a reflection of the body alone is a bare head.
        expect(rig.images).toEqual([f.images[0]]);
        rig.destroy();
    });

    it('leaves no depth between a body and what it wears, so whatever covers the body covers the hat', () => {
        // Owner 2026-10-28: a body hidden behind a tree in the square, its hat
        // floating over the trunk. A town spends 0.01 of depth per 16px row
        // and the bracket was 0.1, ten rows. Real bodies and occluders from
        // every model that wears accessories: the towns' y-sort, the
        // dungeon's, the dungeon's flat 10, and depths either side of zero.
        const bodies = [
            ...[0, 7, 100, 333.3, 704, 1_500].map(y => districtActorDepth(y)),
            ...[0, 48.5, 1_000].map(y => dungeonActorDepth(y)),
            10, 0, -0, -3.25, 1e-300, 9000,
        ];
        const occluders = [
            ...[0, 7, 100, 103.2, 333.3, 336.5, 704, 710, 1_500].map(y => districtPropDepth(y)),
            ...[0, 3, 30].map(row => dungeonPropDepth(row)),
            DISTRICT_DEPTHS.above, 9.5, 10.5, 10, 0, -3.25, 9000,
        ];
        for (const body of bodies) {
            const front = accessoryDepth(body, 'front');
            const behind = accessoryDepth(body, 'behind');
            expect(behind, `${body}`).toBeLessThan(body);
            expect(front, `${body}`).toBeGreaterThan(body);
            for (const occluder of [...occluders, front, behind]) {
                const between = (occluder > body && occluder < front) || (occluder < body && occluder > behind);
                expect(between, `occluder ${occluder} between body ${body} and its accessory`).toBe(false);
                // Body behind scenery ⇒ both accessories behind it; in front ⇒ in front.
                if (occluder > body) expect(front).toBeLessThanOrEqual(occluder);
                if (occluder < body) expect(behind).toBeGreaterThanOrEqual(occluder);
            }
        }
        // The square's tree from the report: its trunk stands 3px south of
        // the wearer's feet, which the old 0.1 bracket put the hat over.
        const wearer = districtActorDepth(600);
        const tree = districtPropDepth(603.5);
        expect(wearer).toBeLessThan(tree);
        expect(accessoryDepth(wearer, 'front')).toBeLessThan(tree);
        expect(wearer + 0.1).toBeGreaterThan(tree);
    });

    it('reads offsets for the displayed variant instead of whichever variant just finished loading', () => {
        const f = rigScene();
        const manager = new PokemonSpriteManager(f.scene as unknown as Phaser.Scene, '0025');
        manager.getFrameOffsetData('Walk', 'Walk_Anim_0025_0001');
        expect(f.scene.cache.json.get).toHaveBeenLastCalledWith('Walk_Offsets_0025_0001');
        expect(manager.getFrameOffsetData('Walk', 'Walk_Anim_0001_0000')).toBeUndefined();
        expect(f.scene.cache.json.get).toHaveBeenCalledTimes(1);
    });
});

describe('PokemonAccessoryRig with a player nudge (parent #7316)', () => {
    it('draws the nudge from its constructor, and re-seats every piece the moment it changes', () => {
        const f = rigScene();
        // Head (15,14), hat (0,-5), origin (16,20), scale 2 → (98, 178) with no nudge.
        const rig = f.mount([ACCESSORIES[0]], { hat: { x: 2, y: -1, rotation: 0, layer: 'auto' } });
        const image = f.images[0];
        expect(image.setPosition).toHaveBeenLastCalledWith(102, 176);
        // The same frame, a new nudge: re-resolved at once, not on the next frame change.
        rig.setFit({ hat: { x: -1, y: 0, rotation: 15, layer: 'behind' } });
        expect(image.setPosition).toHaveBeenLastCalledWith(96, 178);
        expect(image.setRotation).toHaveBeenLastCalledWith(15 * Math.PI / 180);
        expect(image.setDepth).toHaveBeenLastCalledWith(accessoryDepth(10, 'behind'));
        expect(rig.fit).toEqual({ hat: { x: -1, y: 0, rotation: 15, layer: 'behind' } });
        // Facing up, x is mirrored: one px the other way.
        f.body.frame = { name: 'Walk-Anim_004_001.png' };
        f.events.emit('postupdate');
        expect(image.setPosition).toHaveBeenLastCalledWith(100, 174);
        // No nudge again: back where the piece sits with none.
        rig.setFit(undefined);
        expect(image.setPosition).toHaveBeenLastCalledWith(98, 174);
        expect(rig.fit).toEqual({});
    });

    it('holds a nudge to the contract\'s rules, and does nothing for the same nudge again', () => {
        const f = rigScene();
        const rig = f.mount([ACCESSORIES[0]], { hat: { x: 999, y: -0.4, rotation: 7, layer: 'sideways' as 'auto' } });
        const held = { hat: { x: ACCESSORY_FIT_REACH.x.max, y: 0, rotation: 5, layer: 'auto' as const } };
        expect(rig.fit).toEqual(held);
        const calls = f.images[0].setPosition.mock.calls.length;
        rig.setFit(held);
        expect(f.images[0].setPosition.mock.calls.length).toBe(calls);
    });

    it('draws a far nudge inside the body\'s frame, within ±6 until that is loaded, and keeps the nudge itself', () => {
        const f = rigScene();
        const far: AccessoryFit = { hat: { x: 200, y: 200, rotation: 0, layer: 'auto' } };
        const rig = f.mount([ACCESSORIES[0]], far);
        // Seated at (98, 178) with body scale 2: 6 and 8 px on.
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(98 + 2 * ACCESSORY_FIT_RULES.x.max, 178 + 2 * ACCESSORY_FIT_RULES.y.max);
        expect(rig.reaches).toEqual({});
        f.setCell({ width: 32, height: 40, offsets: walkOffsets });
        f.events.emit('postupdate');
        // The far corner of the 32x40 cell, whose middle (16, 20) is at (100, 200).
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(132, 240);
        expect(rig.fit).toEqual(far);
        // The hat's seat facing down is (15, 9) in the cell.
        expect(rig.reaches.hat).toMatchObject({ x: { min: -15, max: 17 }, y: { min: -9, max: 31 } });
        // The next facing has its own.
        f.body.frame = { name: 'Walk-Anim_002_000.png' };
        f.events.emit('postupdate');
        expect(f.images[0].setPosition).toHaveBeenLastCalledWith(132, 240);
    });

    it('never asks for the frame of a body with no nudge', () => {
        const f = rigScene();
        f.mount();
        f.events.emit('postupdate');
        expect(f.readCell).not.toHaveBeenCalled();
    });

    it('keeps the rig when only the nudge changes, and hands the nudge to the next driver\'s pieces', () => {
        const f = rigScene();
        const scene = f.scene as unknown as Phaser.Scene;
        const manager = new PokemonSpriteManager(scene, '0025');
        const driver = new PMDAnimationDriver(scene, manager);
        driver.initSprites(0, 0);
        driver.setAccessories(['straw-hat', 'gold-pendant'], {
            hat: { x: 1, y: 0, rotation: 0, layer: 'auto' },
            // Nothing is worn in the face slot: its nudge is dropped.
            face: { x: 3, y: 0, rotation: 0, layer: 'auto' },
        });
        expect(driver.getAccessoryFit()).toEqual({ hat: { x: 1, y: 0, rotation: 0, layer: 'auto' } });
        expect(f.images).toHaveLength(2);
        driver.setAccessories(['straw-hat', 'gold-pendant'], { neck: { x: 0, y: 2, rotation: 0, layer: 'front' } });
        expect(f.images).toHaveLength(2);
        expect(f.images.every(image => image.destroy.mock.calls.length === 0)).toBe(true);
        expect(driver.getAccessoryFit()).toEqual({ neck: { x: 0, y: 2, rotation: 0, layer: 'front' } });
        // Ids only: the look is drawn with no nudge.
        driver.setAccessories(['straw-hat', 'gold-pendant']);
        expect(driver.getAccessoryFit()).toEqual({});
        // The copy is the driver's to keep.
        driver.setAccessories(['straw-hat'], { hat: { x: 2, y: 0, rotation: 0, layer: 'auto' } });
        const copy = driver.getAccessoryFit();
        delete copy.hat;
        expect(driver.getAccessoryFit()).toEqual({ hat: { x: 2, y: 0, rotation: 0, layer: 'auto' } });
    });
});

describe('PokemonAccessoryRig with a nudge of a facing\'s own (owner 2026-12-23)', () => {
    const own = (y: number, x = 0) => ({ x, y, rotation: 0, layer: 'auto' as const });
    const hatFit = (facings: NonNullable<AccessoryFit['hat']>['facings']): AccessoryFit =>
        ({ hat: { x: 0, y: 0, rotation: 0, layer: 'auto', facings } });

    it('redraws the hat on the frame the body turns, each facing at its own height', () => {
        const plain = rigScene();
        plain.mount();
        const f = rigScene();
        f.mount([ACCESSORIES[0]], hatFit({ down: own(2), 'down-right': own(-4), right: own(-2), left: own(0, 3) }));
        // Body scale 2: a frame pixel is two on screen. Row 6 is left, its x as stored; row 4 has none.
        for (const [row, dx, dy] of [[0, 0, 4], [1, 0, -8], [2, 0, -4], [6, 6, 0], [4, 0, 0], [0, 0, 4]]) {
            for (const turned of [plain, f]) {
                turned.body.frame = { name: `Walk-Anim_00${row}_000.png` };
                turned.events.emit('postupdate');
            }
            const [x, y] = plain.images[0].setPosition.mock.lastCall as [number, number];
            expect(f.images[0].setPosition, `row ${row}`).toHaveBeenLastCalledWith(x + dx, y + dy);
        }
    });

    it('redraws at once when only the facing on screen changes, and not for the same nudge again', () => {
        const f = rigScene();
        const rig = f.mount([ACCESSORIES[0]], hatFit({ down: own(1) }));
        const image = f.images[0];
        expect(image.setPosition).toHaveBeenLastCalledWith(98, 180);
        rig.setFit(hatFit({ down: own(-3) }));
        expect(image.setPosition).toHaveBeenLastCalledWith(98, 172);
        const calls = image.setPosition.mock.calls.length;
        rig.setFit(hatFit({ down: own(-3) }));
        expect(image.setPosition.mock.calls.length).toBe(calls);
        // The facing's own taken off: back on the "all directions" nudge.
        rig.setFit(hatFit(undefined));
        expect(image.setPosition).toHaveBeenLastCalledWith(98, 178);
    });

    it('keeps the facings through the normalizers, held to the rules, for worn slots only', () => {
        const wild = { x: 999, y: -999, rotation: 7, layer: 'sideways' as 'auto' };
        const held = { hat: { x: 0, y: 0, rotation: 0, layer: 'auto', facings: {
            left: { x: ACCESSORY_FIT_REACH.x.max, y: ACCESSORY_FIT_REACH.y.min, rotation: 5, layer: 'auto' },
        } } };
        expect(normalizeAccessoryFit(hatFit({ left: wild }))).toEqual(held);
        expect(wornAccessoryFit([ACCESSORIES[0]], { ...hatFit({ left: wild }), neck: { ...own(1), facings: { up: own(2) } } })).toEqual(held);
    });

    it('compares every facing, and each part of its nudge', () => {
        const base = hatFit({ left: own(2, 1) });
        expect(sameAccessoryFit(base, hatFit({ left: own(2, 1) }))).toBe(true);
        for (const other of [
            hatFit(undefined),
            hatFit({ right: own(2, 1) }),
            hatFit({ left: own(2, 1), down: own(0) }),
            hatFit({ left: own(3, 1) }),
            hatFit({ left: own(2, 2) }),
            hatFit({ left: { ...own(2, 1), rotation: 5 } }),
            hatFit({ left: { ...own(2, 1), layer: 'behind' } }),
        ]) {
            expect(sameAccessoryFit(base, other)).toBe(false);
            expect(sameAccessoryFit(other, base)).toBe(false);
        }
    });

    it('an edit to one facing reaches the rig through the driver', () => {
        const f = rigScene();
        const scene = f.scene as unknown as Phaser.Scene;
        const driver = new PMDAnimationDriver(scene, new PokemonSpriteManager(scene, '0025'));
        driver.initSprites(0, 0);
        driver.setAccessories(['straw-hat'], hatFit({ down: own(1) }));
        driver.setAccessories(['straw-hat'], hatFit({ down: own(1), 'up-left': own(-4) }));
        expect(driver.getAccessoryFit()).toEqual(hatFit({ down: own(1), 'up-left': own(-4) }));
        expect(f.images).toHaveLength(1);
    });
});
