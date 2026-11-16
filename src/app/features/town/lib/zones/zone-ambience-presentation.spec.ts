import { clipZoneAmbienceSprite, identityZoneAmbiencePresentation, nativeCoverZoneAmbiencePresentation,
    projectZoneAmbiencePoint } from './zone-ambience-presentation';

describe('zone ambience presentation', () => {
    it('defaults to identity without clipping district overflow or assigning depth', () => {
        const point = { x: -12.5, y: 300 };
        const sprite = { ...point, width: 20, height: 10 };
        expect(projectZoneAmbiencePoint(point)).toEqual(point);
        expect(projectZoneAmbiencePoint(point, identityZoneAmbiencePresentation())).toEqual(point);
        expect(clipZoneAmbienceSprite(sprite)).toEqual({ visible: true,
            crop: { x: 0, y: 0, width: 20, height: 10 } });
        expect(clipZoneAmbienceSprite(sprite, identityZoneAmbiencePresentation(), 2).crop)
            .toEqual({ x: 0, y: 0, width: 10, height: 5 });
        expect(identityZoneAmbiencePresentation()).not.toHaveProperty('depth');
        expect(identityZoneAmbiencePresentation(0).depth).toBe(0);
    });

    it('uses s1 for a smaller room, floor rounding both nonzero crop origins', () => {
        const presentation = nativeCoverZoneAmbiencePresentation({ width: 101, height: 81 },
            { x: 120, y: -40, width: 50, height: 30 }, -1);
        expect(presentation).toEqual({ scale: 1, origin: { x: 120, y: -40 },
            crop: { x: 25, y: 25, width: 50, height: 30 }, depth: -1 });
        expect(projectZoneAmbiencePoint({ x: 25, y: 25 }, presentation)).toEqual({ x: 120, y: -40 });
        expect(projectZoneAmbiencePoint({ x: 75, y: 55 }, presentation)).toEqual({ x: 170, y: -10 });
    });

    it('covers at s2 with fractional native extents, without rounding away room coverage', () => {
        const presentation = nativeCoverZoneAmbiencePresentation({ width: 100, height: 80 },
            { x: 40, y: 70, width: 151, height: 101 });
        expect(presentation).toEqual({ scale: 2, origin: { x: 40, y: 70 },
            crop: { x: 12, y: 14, width: 75.5, height: 50.5 } });
        expect(projectZoneAmbiencePoint({ x: 12, y: 14 }, presentation)).toEqual({ x: 40, y: 70 });
        expect(projectZoneAmbiencePoint({ x: 87.5, y: 64.5 }, presentation)).toEqual({ x: 191, y: 171 });
        expect(projectZoneAmbiencePoint({ x: 0, y: 0 }, presentation)).toEqual({ x: 16, y: 42 });
    });

    it('uses the larger axis ratio and never downscales', () => {
        expect(nativeCoverZoneAmbiencePresentation({ width: 100, height: 20 },
            { x: 0, y: 0, width: 50, height: 41 }).scale).toBe(3);
        expect(nativeCoverZoneAmbiencePresentation({ width: 100, height: 100 },
            { x: 0, y: 0, width: 100, height: 100 }).crop).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    });

    it('freezes runtime configuration and copies caller-owned geometry', () => {
        const native = { width: 100, height: 100 }, room = { x: 10, y: 20, width: 60, height: 40 };
        const presentation = nativeCoverZoneAmbiencePresentation(native, room, 0);
        native.width = 1; room.x = 999;
        expect(presentation.origin.x).toBe(10);
        expect(presentation.crop?.x).toBe(20);
        expect(presentation.depth).toBe(0);
        for (const value of [presentation, presentation.origin, presentation.crop,
            identityZoneAmbiencePresentation(), identityZoneAmbiencePresentation().origin]) {
            expect(Object.isFrozen(value)).toBe(true);
        }
    });

    const presentation = nativeCoverZoneAmbiencePresentation({ width: 100, height: 100 },
        { x: 400, y: 500, width: 60, height: 40 }); // native crop [20,80] × [30,70]

    it.each([
        [{ x: 15, y: 40, width: 10, height: 10 }, { x: 5, y: 0, width: 5, height: 10 }],
        [{ x: 75, y: 40, width: 10, height: 10 }, { x: 0, y: 0, width: 5, height: 10 }],
        [{ x: 40, y: 25, width: 10, height: 10 }, { x: 0, y: 5, width: 10, height: 5 }],
        [{ x: 40, y: 65, width: 10, height: 10 }, { x: 0, y: 0, width: 10, height: 5 }],
        [{ x: 10, y: 20, width: 100, height: 100 }, { x: 10, y: 10, width: 60, height: 40 }],
        [{ x: 20, y: 30, width: 60, height: 40 }, { x: 0, y: 0, width: 60, height: 40 }],
    ])('clips partial boundaries and containing sprites %#', (sprite, crop) => {
        expect(clipZoneAmbienceSprite(sprite, presentation)).toEqual({ visible: true, crop });
    });

    it.each([{ x: 0, y: 40 }, { x: 90, y: 40 }, { x: 40, y: 0 }, { x: 40, y: 80 },
        { x: 10, y: 40 }, { x: 80, y: 40 }, { x: 40, y: 20 }, { x: 40, y: 70 }])
    ('hides wholly outside and edge-touching sprites %#', position => {
        expect(clipZoneAmbienceSprite({ ...position, width: 10, height: 10 }, presentation))
            .toEqual({ visible: false, crop: { x: 0, y: 0, width: 0, height: 0 } });
    });

    it('converts left/top offsets and extents to scaled source-frame pixels independently of cover scale', () => {
        const cover = nativeCoverZoneAmbiencePresentation({ width: 100, height: 80 },
            { x: 40, y: 70, width: 151, height: 101 });
        expect(clipZoneAmbienceSprite({ x: 10, y: 10, width: 80, height: 60 }, cover, 2))
            .toEqual({ visible: true, crop: { x: 1, y: 2, width: 37.75, height: 25.25 } });
        expect(projectZoneAmbiencePoint({ x: 10, y: 10 }, cover)).toEqual({ x: 36, y: 62 });
        expect(clipZoneAmbienceSprite({ x: 19, y: 29, width: 2, height: 2 }, presentation, 0.5))
            .toEqual({ visible: true, crop: { x: 2, y: 2, width: 2, height: 2 } });
    });
});
