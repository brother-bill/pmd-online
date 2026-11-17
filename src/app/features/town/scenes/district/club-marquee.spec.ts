import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { CLUB_MARQUEE, ClubMarquee, chaseStep, clubLightStrength, marqueeLayout } from './club-marquee';
import type { MarqueeHost } from './club-marquee';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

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
    const images: (ReturnType<typeof draw> & { setDisplaySize: ReturnType<typeof vi.fn> })[] = [];
    const sign = draw();
    const image = () => {
        const object = Object.assign(draw(), { setDisplaySize: vi.fn().mockReturnThis() });
        images.push(object);
        return object;
    };
    const scene = { add: { graphics: () => { const g = draw(); graphics.push(g); return g; }, image }, cameras: {} } as unknown as MarqueeHost;
    return { scene, graphics, images, sign };
}

describe('marquee outdoor lighting', () => {
    it('grades the structure and scales only the existing rig with dusk, keeping the reduced-motion rig parked', () => {
        const f = fixture();
        let minute = 720, modulation = 1;
        const marquee = new ClubMarquee(f.scene, { x: 76, y: 512 }, {
            reducedMotion: true, addSign: () => f.sign as unknown as Phaser.GameObjects.Text,
            lighting: () => ({ ...lightingAtMinute(minute), lightModulation: modulation }),
        });
        const [facade, bulbs, lights] = f.graphics;
        // By day: the marquee's bulbs and a faintly lit doorway, and no rig.
        expect(bulbs.fillRect).toHaveBeenCalled();
        expect(lights.fillStyle).toHaveBeenCalledWith(CLUB_MARQUEE.bulbColour, CLUB_MARQUEE.doorwayDayAlpha);
        expect(lights.fillTriangle).not.toHaveBeenCalled();
        expect(lights.fillEllipse).not.toHaveBeenCalled();
        expect(facade.fillStyle).toHaveBeenCalledWith(CLUB_MARQUEE.bulbColour, 1);
        minute = 1260; marquee.update(10);
        expect(lights.alpha).toBe(1);
        expect(lights.fillTriangle).toHaveBeenCalledTimes(CLUB_MARQUEE.headOffsets.length);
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
        expect(f.graphics[2].alpha).toBe(CLUB_MARQUEE.occludedAlpha);
        expect(f.graphics[2].depth - f.graphics[0].depth).toBeLessThan(0.001);
        first.destroy();
        walker = { x: 76, y: 600 };
        const next = new ClubMarquee(f.scene, { x: 76, y: 512 }, options);
        next.update(0);
        expect(f.graphics[3].alpha).toBe(1);
        expect(f.graphics[5].alpha).toBe(1);
        expect(f.graphics[0].destroy).toHaveBeenCalledOnce();
        next.destroy();
    });

    it('opens with the dusk grade, before any window, and is the liveliest door in town', () => {
        // Windows wait for the emission threshold; the club does not.
        let opened: number | undefined, windows: number | undefined;
        for (let minute = 900; minute <= 1260; minute++) {
            const frame = lightingAtMinute(minute);
            if (opened === undefined && clubLightStrength(frame) > 0.5) opened = minute;
            if (windows === undefined && frame.emissiveStrength > 0.5) windows = minute;
        }
        expect(opened).toBeLessThan(windows!);
        expect(clubLightStrength(lightingAtMinute(720))).toBe(0);
        expect(clubLightStrength(lightingAtMinute(17.5 * 60))).toBe(1);
        expect(clubLightStrength(lightingAtMinute(23 * 60))).toBe(1);
        // Its door is lit from inside: the bulb's constant warm colour, which
        // never enters the rig's flash budget, over the near-black way in.
        const f = fixture();
        const marquee = new ClubMarquee(f.scene, { x: 76, y: 512 }, { reducedMotion: true, lighting: () => lightingAtMinute(1260) });
        const lights = f.graphics[2];
        const doorway = marqueeLayout({ x: 76, y: 512 }).doorway;
        expect(lights.fillStyle).toHaveBeenCalledWith(CLUB_MARQUEE.bulbColour, CLUB_MARQUEE.doorwayGlowAlpha);
        expect(lights.fillRect.mock.calls.some(([x, , w]) => x === doorway.x && w === doorway.w)).toBe(true);
        expect(f.images).toHaveLength(0); // no glow texture, no halos — and no crash
        marquee.destroy();
    });

    it('lays soft warm halos on the threshold and behind the board that breathe only with the town lamps', () => {
        const f = fixture();
        let minute = 720, modulation = 1;
        const marquee = new ClubMarquee(f.scene, { x: 76, y: 512 }, {
            reducedMotion: false, glowTexture: 'glow',
            lighting: () => ({ ...lightingAtMinute(minute), lightModulation: modulation }),
        });
        const [door, sign] = f.images;
        const [facade] = f.graphics;
        expect(door.depth).toBe(DISTRICT_LIGHTING_DEPTHS.groundLight);
        expect(sign.depth).toBeLessThan(facade.depth);
        expect([door.alpha, sign.alpha]).toEqual([0, 0]); // dark by day
        minute = 1260; marquee.update(0);
        const { doorGlow, signGlow } = BALANCE.lighting.club;
        expect(door.alpha).toBeCloseTo(doorGlow.alpha);
        expect(sign.alpha).toBeCloseTo(signGlow.alpha);
        // The shared breath: a few percent, the same as every window.
        modulation = 1 + BALANCE.lighting.glow.pulseAmount + BALANCE.lighting.glow.flickerAmount; marquee.update(1);
        const swing = door.alpha / doorGlow.alpha - 1;
        expect(swing).toBeGreaterThan(0);
        expect(swing).toBeLessThan(0.06);
        marquee.destroy();
        expect(door.destroy).toHaveBeenCalledOnce(); expect(sign.destroy).toHaveBeenCalledOnce();
    });

    it('keeps the marquee lit at noon (owner 2026-10-21: "doesn\'t have lights during the evening or day")', () => {
        // The chase steps well under three a second, and stands still under
        // the reduced-motion opt-out with every bulb lit.
        expect(1000 / CLUB_MARQUEE.chaseStepMs).toBeLessThan(3);
        expect([0, CLUB_MARQUEE.chaseStepMs, CLUB_MARQUEE.chaseStepMs * 2, CLUB_MARQUEE.chaseStepMs * 3]
            .map(t => chaseStep(t, false))).toEqual([0, 1, 2, 0]);
        expect(chaseStep(12_345, true)).toBe(0);
        const f = fixture();
        const marquee = new ClubMarquee(f.scene, { x: 106, y: 512 }, { reducedMotion: false, lighting: () => lightingAtMinute(720) });
        const bulbs = f.graphics[1];
        const lit = () => bulbs.fillStyle.mock.calls.filter(([colour]) => colour === CLUB_MARQUEE.bulbColour).length;
        const first = lit();
        expect(first).toBeGreaterThan(0);
        expect(bulbs.fillStyle.mock.calls.every(([, alpha]) => alpha === 1)).toBe(true);
        marquee.update(CLUB_MARQUEE.chaseStepMs);
        expect(bulbs.clear).toHaveBeenCalledTimes(2);
        marquee.update(CLUB_MARQUEE.chaseStepMs + 10); // same step: no redraw
        expect(bulbs.clear).toHaveBeenCalledTimes(2);
        marquee.destroy();
    });
});
