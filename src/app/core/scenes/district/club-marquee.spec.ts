import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { CLUB_MARQUEE, ClubMarquee } from './club-marquee';
import type { MarqueeHost } from './club-marquee';
import { lightingAtMinute } from '../../../shared/lib/lighting/lighting-clock';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

function fixture() {
    function draw() {
        const object = {
            alpha: 1, depth: 0,
            setAlpha: vi.fn((value: number) => { object.alpha = value; return object; }),
            setDepth: vi.fn((value: number) => { object.depth = value; return object; }),
            setBlendMode: vi.fn().mockReturnThis(), clear: vi.fn().mockReturnThis(),
            fillStyle: vi.fn().mockReturnThis(), fillRect: vi.fn().mockReturnThis(),
            fillCircle: vi.fn().mockReturnThis(), fillTriangle: vi.fn().mockReturnThis(),
            fillEllipse: vi.fn().mockReturnThis(), destroy: vi.fn(),
        };
        return object;
    }
    const graphics: ReturnType<typeof draw>[] = [];
    const sign = draw();
    const scene = { add: { graphics: () => { const g = draw(); graphics.push(g); return g; } }, cameras: {} } as unknown as MarqueeHost;
    return { scene, graphics, sign };
}

describe('marquee outdoor lighting', () => {
    it('grades the structure and scales only the existing rig with dusk, keeping the reduced-motion rig parked', () => {
        const f = fixture();
        let minute = 720, modulation = 1;
        const marquee = new ClubMarquee(f.scene, { x: 76, y: 512 }, {
            reducedMotion: true, addSign: () => f.sign as unknown as Phaser.GameObjects.Text,
            lighting: () => ({ ...lightingAtMinute(minute), lightModulation: modulation }),
        });
        const [facade, lights] = f.graphics;
        expect(lights.alpha).toBe(0);
        expect(facade.fillStyle).toHaveBeenCalledWith(CLUB_MARQUEE.bulbColour, 1);
        minute = 1260; marquee.update(10);
        expect(lights.alpha).toBe(1);
        expect(facade.clear).toHaveBeenCalledOnce();
        expect(facade.fillStyle).toHaveBeenCalledWith(CLUB_MARQUEE.bulbColour, 1);
        const calls = lights.fillStyle.mock.calls.slice();
        modulation = 0.5; marquee.update(1000);
        modulation = 1.5; marquee.update(99999);
        expect(lights.alpha).toBe(1);
        expect(lights.fillStyle.mock.calls).toEqual(calls);
        expect(lights.fillEllipse).toHaveBeenCalledTimes(2); // the existing lawn + threshold only
        expect(f.sign.fillStyle).not.toHaveBeenCalled();
        expect(f.sign.depth).toBeGreaterThan(facade.depth);
        marquee.destroy(); marquee.destroy();
        for (const obj of [...f.graphics, f.sign]) expect(obj.destroy).toHaveBeenCalledOnce();
    });

    it('keeps lights in the facade y-band and follows its walk-behind fade, including after re-entry', () => {
        const f = fixture();
        let walker = { x: 76, y: 470 };
        const options = { reducedMotion: true, walkerAt: () => walker, lighting: () => lightingAtMinute(1260) };
        const first = new ClubMarquee(f.scene, { x: 76, y: 512 }, options);
        first.update(0);
        expect(f.graphics[0].alpha).toBe(CLUB_MARQUEE.occludedAlpha);
        expect(f.graphics[1].alpha).toBe(CLUB_MARQUEE.occludedAlpha);
        expect(f.graphics[1].depth - f.graphics[0].depth).toBeLessThan(0.001);
        first.destroy();
        walker = { x: 76, y: 600 };
        const next = new ClubMarquee(f.scene, { x: 76, y: 512 }, options);
        next.update(0);
        expect(f.graphics[3].alpha).toBe(1);
        expect(f.graphics[0].destroy).toHaveBeenCalledOnce();
        next.destroy();
    });
});
