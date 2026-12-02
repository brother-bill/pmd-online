import { SpriteCrowdLayer, animatedValue, loopFrame, type SpriteCrowdScene } from './colosseum-crowd-sprites';

/** A scene with just what the stand builds: a container and images that record what they show. */
function stubScene() {
    const images: { frame: string | number | undefined; x: number; y: number; sx: number; sy: number; tint?: number }[] = [];
    const container = {
        depth: 0,
        visible: true,
        children: [] as unknown[],
        destroyed: false,
        add(child: unknown) {
            container.children.push(child);
            return container;
        },
        setDepth(depth: number) {
            container.depth = depth;
            return container;
        },
        setVisible(visible: boolean) {
            container.visible = visible;
            return container;
        },
        destroy() {
            container.destroyed = true;
        },
    };
    const time = { paused: false };
    const scene = {
        time,
        add: { container: () => container },
        make: {
            image: () => {
                const record = { frame: undefined as string | number | undefined, x: 0, y: 0, sx: 1, sy: 1 };
                images.push(record);
                const image = {
                    setFrame(frame: string | number) {
                        record.frame = frame;
                        return image;
                    },
                    setPosition(x: number, y: number) {
                        record.x = x;
                        record.y = y;
                        return image;
                    },
                    setScale(sx: number, sy: number) {
                        record.sx = sx;
                        record.sy = sy;
                        return image;
                    },
                    setTint(tint: number) {
                        Object.assign(record, { tint });
                        return image;
                    },
                };
                return image;
            },
        },
    };
    return { scene: scene as unknown as SpriteCrowdScene, images, container, time };
}

describe('animatedValue: the SpriteGPULayer shader on the CPU', () => {
    it('a number is itself, nothing is the fallback', () => {
        expect(animatedValue(12, 500)).toBe(12);
        expect(animatedValue(undefined, 500, 0, 1)).toBe(1);
    });

    it('a curve with no amplitude or duration is its base', () => {
        expect(animatedValue({ base: 40 }, 123)).toBe(40);
        expect(animatedValue({ base: 40, amplitude: -3 }, 123)).toBe(40);
    });

    it('a hop (Quad.easeOut, yoyo) rises over one duration and falls over the next', () => {
        const hop = { base: 100, amplitude: -4, duration: 200, ease: 'Quad.easeOut', yoyo: true };
        expect(animatedValue(hop, 0)).toBe(100);
        expect(animatedValue(hop, 100)).toBeCloseTo(100 - 4 * 0.75);
        expect(animatedValue(hop, 199.999)).toBeCloseTo(96, 3);
        // The way back runs the same curve backward.
        expect(animatedValue(hop, 300)).toBeCloseTo(animatedValue(hop, 100));
        expect(animatedValue(hop, 400)).toBeCloseTo(100);
    });

    it("runs from the member's own creation time, so a cheer starts at rest", () => {
        const hop = { base: 0, amplitude: 10, duration: 100, ease: 'Sine.easeInOut', yoyo: true };
        expect(animatedValue(hop, 5_000, 5_000)).toBeCloseTo(0);
        expect(animatedValue(hop, 5_050, 5_000)).toBeCloseTo(5);
        expect(animatedValue(hop, 5_100, 5_000)).toBeCloseTo(10);
    });

    it('a negative creation time (a seeded phase) lands mid-cycle', () => {
        const bob = { base: 0, amplitude: 2, duration: 100, ease: 'Linear', yoyo: false };
        expect(animatedValue(bob, 0, -50)).toBeCloseTo(1);
    });
});

describe('loopFrame', () => {
    it('steps the frames evenly over the loop and wraps', () => {
        const frames = ['a', 'b', 'c', 'd'];
        expect(loopFrame(frames, 400, 0)).toBe('a');
        expect(loopFrame(frames, 400, 150)).toBe('b');
        expect(loopFrame(frames, 400, 399)).toBe('d');
        expect(loopFrame(frames, 400, 400)).toBe('a');
        expect(loopFrame(frames, 400, 1_000, 800)).toBe('c');
    });

    it('a one-frame loop, or none, holds', () => {
        expect(loopFrame(['a'], 400, 999)).toBe('a');
        expect(loopFrame([], 400, 999)).toBeUndefined();
    });
});

describe('SpriteCrowdLayer: a stand on plain sprites (the Canvas crowd)', () => {
    it('adds a sprite per member, in order, at its seat, frame and scale', () => {
        const { scene, images, container } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack').setDepth(7);
        layer.addMember({ x: 10, y: 20, scaleX: 0.9, scaleY: 0.8, frame: 'pikachu|0' });
        layer.addMember({ x: 30, y: 21, scaleX: 1, frame: 'eevee|0' });
        expect(container.depth).toBe(7);
        expect(container.children).toHaveLength(2);
        expect(layer.memberCount).toBe(2);
        expect(images[0]).toEqual({ frame: 'pikachu|0', x: 10, y: 20, sx: 0.9, sy: 0.8 });
        expect(images[1]).toEqual({ frame: 'eevee|0', x: 30, y: 21, sx: 1, sy: 1 });
    });

    it("carries the row shade as the sprite's tint (drawn on Canvas by canvas-tint.ts), set only when it changes", () => {
        const { scene, images } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack');
        layer.addMember({ x: 0, y: 0, frame: 'f', tintTopLeft: 0xd0c8be });
        layer.addMember({ x: 0, y: 0, frame: 'f' });
        expect(images[0]!.tint).toBe(0xd0c8be);
        expect(images[1]!.tint, 'a front-row white is never set').toBeUndefined();
    });

    it('moves a bobbing member on its clock, and holds while the scene clock is frozen (the pause)', () => {
        const { scene, images, time } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack');
        layer.addMember({ x: 0, y: { base: 50, amplitude: -10, duration: 100, ease: 'Linear', yoyo: true }, creationTime: 0, frame: 'f' });
        layer.tick(1_000);
        expect(images[0]!.y).toBe(50);
        layer.tick(1_050);
        expect(layer.timeElapsed).toBe(50);
        expect(images[0]!.y).toBe(45);
        time.paused = true;
        layer.tick(1_500);
        expect(layer.timeElapsed).toBe(50);
        expect(images[0]!.y).toBe(45);
        time.paused = false;
        layer.tick(1_550);
        expect(layer.timeElapsed).toBe(100);
        expect(images[0]!.y).toBe(40);
    });

    it('plays a named loop at its own speed, and an edit (a cue) restarts it at the clock', () => {
        const { scene, images } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack');
        layer.setAnimations([{ name: 'idle@0', frames: ['i0', 'i1'], duration: 1000 }]);
        layer.addMember({ x: 0, y: 0, animation: { base: 'idle@0', duration: 200 }, creationTime: 0 });
        expect(images[0]!.frame).toBe('i0');
        layer.tick(0);
        layer.tick(100);
        expect(images[0]!.frame).toBe('i1');
        // A cue's member, as the crowd writes it: held frame, and its own creation time.
        layer.editMember(0, { x: 0, y: { base: 0, amplitude: -6, duration: 50, ease: 'Quad.easeOut', yoyo: true }, frame: 'held', creationTime: layer.timeElapsed });
        expect(images[0]!.frame).toBe('held');
        expect(images[0]!.y).toBe(0);
        // Half a lap in: Quad.easeOut at 0.5 is 0.75 of the rise.
        layer.tick(125);
        expect(images[0]!.y).toBe(Math.round(-6 * 0.75));
        layer.tick(150);
        expect(images[0]!.y).toBe(-6);
    });

    it('an unknown loop, or an edit past the last member, changes nothing', () => {
        const { scene, images } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack');
        layer.addMember({ x: 1, y: 1, animation: 'missing', frame: 'still' });
        expect(images[0]!.frame).toBe('still');
        layer.editMember(5, { x: 99 });
        expect(images).toHaveLength(1);
        expect(images[0]!.x).toBe(1);
    });

    it('shows, hides and destroys as one object', () => {
        const { scene, container } = stubScene();
        const layer = new SpriteCrowdLayer(scene, 'pack');
        layer.setVisible(false);
        expect(container.visible).toBe(false);
        layer.destroy();
        expect(container.destroyed).toBe(true);
        expect(layer.memberCount).toBe(0);
    });
});
