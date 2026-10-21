import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { lightingAtMinute } from '../../../shared/lib/lighting/lighting-clock';
import type { FacadeHost } from './restaurant-facade';
import NORTH_OBSTACLES from '../../../../testing/fixtures/north-obstacles.json';
import MAP from '../../../../../public/maps/north.json';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { WALKER_FEET_DY } from './district-plumbing';
import {
    RestaurantFacade,
    RESTAURANT_FACADE,
    RESTAURANT_FACADE_TEXTURE,
    facadeLayout,
    picnicBaskets,
    smokePuffs,
    standsBehindFacade,
    stillWisp,
} from './restaurant-facade';

/**
 * Spinda's Café from outside (doc 45 §5.2): the front is where the
 * placement said it would be — a 120×80 painting standing on Spinda's post,
 * clear of every townsfolk and prop the map places, with the text, spiral,
 * doorways and smoke over the places the painting drew them — and the
 * moving parts (the smoke, the walk-behind fade) behave.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const marker = (name: string) => {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json has no '${name}' point`);
    return { x: point.x, y: point.y };
};
const ANCHOR = marker('restaurant');
const LAYOUT = facadeLayout(ANCHOR);

interface MapObject {
    name?: string;
    x: number;
    y: number;
}
const layer = (name: string): MapObject[] =>
    ((MAP as { layers: { name: string; objects?: MapObject[] }[] }).layers.find(l => l.name === name)
        ?.objects ?? []);

describe('Spinda’s Café facade (doc 45 §5.2)', () => {
    it('letters the name on the board right of the spiral, never past its edge (R18)', () => {
        const half = RESTAURANT_FACADE.signTextMaxWidth / 2;
        const { sign, signText, spiral } = LAYOUT;
        expect(signText.x - half).toBeGreaterThanOrEqual(spiral.x + RESTAURANT_FACADE.spiralRadius);
        expect(signText.x + half).toBeLessThanOrEqual(sign.x + sign.w);
    });

    describe('the name over the painting hangs on its own plate (owner 2026-10-21: "hard to read")', () => {
        const def = RESTAURANT_FACADE;
        const { namePlate, namePlateSpiral, namePlateText, namePlateTextMaxWidth, sign } = LAYOUT;

        it('covers the painted board, centred on it, and stops short of the awning', () => {
            expect(namePlate.x).toBeLessThanOrEqual(sign.x);
            expect(namePlate.x + namePlate.w).toBeGreaterThanOrEqual(sign.x + sign.w);
            expect(namePlate.y).toBeLessThanOrEqual(sign.y);
            expect(namePlate.y + namePlate.h).toBeGreaterThanOrEqual(sign.y + sign.h);
            expect(namePlate.x + namePlate.w / 2).toBe(ANCHOR.x);
            expect(namePlate.y + namePlate.h / 2).toBe(sign.y + sign.h / 2);
            // Inside the painting's eaves.
            expect(namePlate.x).toBeGreaterThan(LAYOUT.roof.eavesLeft);
            expect(namePlate.x + namePlate.w).toBeLessThan(LAYOUT.roof.eavesRight);
            expect(namePlate.y + namePlate.h).toBeLessThanOrEqual(LAYOUT.baseY - 40);
        });

        it('letters bigger than the painted board could hold, with more room than it had', () => {
            expect(def.namePlateSizeWorldPx).toBeGreaterThan(def.signSizeWorldPx);
            expect(def.namePlateSizeWorldPx).toBeLessThanOrEqual(namePlate.h - 4);
            expect(namePlateTextMaxWidth).toBeGreaterThan(def.signTextMaxWidth);
            // The name right of the spiral, inside the plate.
            expect(namePlateText.x - namePlateTextMaxWidth / 2)
                .toBeGreaterThanOrEqual(namePlateSpiral.x + def.spiralRadius);
            expect(namePlateText.x + namePlateTextMaxWidth / 2).toBeLessThanOrEqual(namePlate.x + namePlate.w);
            expect(namePlateSpiral.x - def.spiralRadius).toBeGreaterThanOrEqual(namePlate.x);
        });

        it('wears the style: its board colour on the plate, its cream on the lettering', () => {
            const f = facadeFixture(true);
            const facade = new RestaurantFacade(f.host, ANCHOR, { open: true, reducedMotion: true,
                name: 'Café', special: 'Soup', addText: f.addText });
            const plate = f.graphics.find(g => g.fillRect.mock.calls.some(([x, y, w, h]) =>
                x === namePlate.x && y === namePlate.y && w === namePlate.w && h === namePlate.h))!;
            expect(plate).toBeDefined();
            expect(plate.fillStyle).toHaveBeenCalledWith(def.signColour, 1);
            expect(f.texts[0].colour).toBe(def.signTextColour);
            facade.restyle({ awning: [0, 0], sign: [0x2f3b33, 0xf2f2e8] });
            expect(plate.fillStyle).toHaveBeenLastCalledWith(0x2f3b33, 1);
            expect(f.texts[0].colour).toBe('#f2f2e8');
            facade.destroy();
            expect(plate.destroy).toHaveBeenCalledOnce();
        });
    });

    it('sits the painting’s own features where the painting drew them (facade-v1, #873)', () => {
        const x = (p: { x: number }) => p.x - ANCHOR.x;
        const dy = (p: { y: number }) => p.y - LAYOUT.baseY;
        // The painting (origin 0.5, 1 at anchor.x, baseY) covers exactly the eaves and the chimney's cap.
        expect(LAYOUT.roof.eavesLeft).toBe(ANCHOR.x - RESTAURANT_FACADE_TEXTURE.width / 2);
        expect(LAYOUT.roof.eavesRight).toBe(ANCHOR.x + RESTAURANT_FACADE_TEXTURE.width / 2);
        expect(dy(LAYOUT.chimney)).toBe(-RESTAURANT_FACADE_TEXTURE.height);
        // The name on the blank board, the special on the chalkboard, smoke out of the stone chimney.
        expect(dy(LAYOUT.signText)).toBe(-50);
        expect({ x: x(LAYOUT.chalkText), y: dy(LAYOUT.chalkText) }).toEqual({ x: -20, y: -20 });
        expect(RESTAURANT_FACADE.chalkTextMaxWidth).toBe(20);
        expect({ x: x(LAYOUT.flue), y: dy(LAYOUT.flue) }).toEqual({ x: 42, y: -80 });
        expect(LAYOUT.chimney.w).toBe(10);
        // The two painted doorways sit inside the double door's two leaves.
        const [first, second] = LAYOUT.doorways;
        expect(first.x).toBeGreaterThanOrEqual(LAYOUT.door.x);
        expect(first.x + first.w).toBeLessThanOrEqual(LAYOUT.door.x + LAYOUT.door.w);
        expect(second.x).toBeGreaterThanOrEqual(LAYOUT.secondDoor.x);
        expect(second.x + second.w).toBeLessThanOrEqual(LAYOUT.secondDoor.x + LAYOUT.secondDoor.w);
        expect(first.y + first.h).toBeLessThan(LAYOUT.baseY);
    });

    it('is a double-doored front standing on Spinda’s post, the second leaf to the right', () => {
        const width = LAYOUT.roof.eavesRight - LAYOUT.roof.eavesLeft;
        const height = LAYOUT.baseY - LAYOUT.roof.ridgeY;
        expect(width).toBeGreaterThanOrEqual(96);
        expect(width).toBeLessThanOrEqual(128);
        expect(height).toBeGreaterThanOrEqual(56);
        expect(height).toBeLessThanOrEqual(80);
        expect(LAYOUT.door.x + LAYOUT.door.w / 2).toBe(ANCHOR.x);
        expect(LAYOUT.door.y + LAYOUT.door.h).toBe(LAYOUT.baseY);
        expect(LAYOUT.secondDoor.x).toBeGreaterThan(LAYOUT.door.x + LAYOUT.door.w);
        expect(LAYOUT.secondDoor.y + LAYOUT.secondDoor.h).toBe(LAYOUT.baseY);
    });

    it('stands on nobody: no townsfolk, decoration or other marker inside the building', () => {
        const inside = (p: MapObject) =>
            p.x > LAYOUT.roof.eavesLeft - 4 &&
            p.x < LAYOUT.roof.eavesRight + 4 &&
            p.y > LAYOUT.roof.ridgeY &&
            p.y < LAYOUT.baseY + 8;
        const others = [
            ...layer('NPCs'),
            ...layer('Decorations'),
            ...layer('Stations').filter(p => p.name !== 'restaurant'),
        ];
        expect(others.filter(inside).map(p => `${p.name}@${p.x},${p.y}`)).toEqual([]);
    });

    it('lands a player leaving the café in front of it, so they draw over it', () => {
        const back = marker('restaurant-door');
        expect(standsBehindFacade(back, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(back.y + WALKER_FEET_DY).toBeGreaterThan(LAYOUT.baseY);
    });

    it('fades for a walker behind the building and not for one beside or in front of it', () => {
        expect(standsBehindFacade({ x: ANCHOR.x, y: LAYOUT.baseY - 40 }, LAYOUT, WALKER_FEET_DY)).toBe(true);
        expect(standsBehindFacade({ x: ANCHOR.x, y: LAYOUT.baseY + 4 }, LAYOUT, WALKER_FEET_DY)).toBe(false);
        expect(
            standsBehindFacade({ x: LAYOUT.roof.eavesLeft - 10, y: LAYOUT.baseY - 40 }, LAYOUT, WALKER_FEET_DY),
        ).toBe(false);
        expect(standsBehindFacade(null, LAYOUT, WALKER_FEET_DY)).toBe(false);
    });

    it('puffs smoke that rises and fades out from the flue, one puff per period', () => {
        const at0 = smokePuffs(LAYOUT.flue, 0);
        expect(at0).toHaveLength(RESTAURANT_FACADE.smokePuffs);
        for (const puff of at0) {
            expect(puff.y).toBeLessThan(LAYOUT.flue.y);
            expect(puff.alpha).toBeGreaterThan(0);
            expect(puff.alpha).toBeLessThanOrEqual(RESTAURANT_FACADE.smokeAlpha);
        }
        // Periodic: the sky a period later is the sky now.
        expect(smokePuffs(LAYOUT.flue, RESTAURANT_FACADE.smokePeriodMs)).toEqual(at0);
        // Everything stays inside the bounds the cull tests.
        const b = LAYOUT.bounds;
        for (let t = 0; t < RESTAURANT_FACADE.smokePeriodMs; t += 100) {
            for (const puff of smokePuffs(LAYOUT.flue, t)) {
                expect(puff.y - puff.r).toBeGreaterThanOrEqual(b.y);
                expect(puff.x + puff.r).toBeLessThanOrEqual(b.x + b.w);
            }
        }
    });

    it('parks the chimney under reduced motion: one still wisp, the same every frame', () => {
        expect(stillWisp(LAYOUT.flue)).toEqual(stillWisp(LAYOUT.flue));
        expect(stillWisp(LAYOUT.flue).length).toBeGreaterThan(0);
    });

    it('puts a berry basket on each of the picnic ground’s two stump tables', () => {
        const tables = (FIXTURE.stations ?? []).filter(s => s.name === 'stump_table');
        expect(tables).toHaveLength(2);
        const baskets = picnicBaskets(tables);
        expect(baskets.map(b => b.name)).toEqual(['Berry_Basket_Red', 'Berry_Basket_Blue']);
        baskets.forEach((basket, i) => {
            expect(Math.hypot(basket.x - tables[i].x, basket.y - tables[i].y)).toBeLessThan(12);
        });
    });
});


vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

function facadeFixture(painted: boolean) {
    const graphics: ReturnType<typeof drawObject>[] = [];
    const images: ReturnType<typeof drawObject>[] = [];
    const texts: ReturnType<typeof drawObject>[] = [];
    function drawObject() {
        const obj = {
            alpha: 1, depth: 0, visible: true, scaleX: 1, displayWidth: 10, text: '', colour: '',
            setAlpha: vi.fn((a: number) => { obj.alpha = a; return obj; }),
            setDepth: vi.fn((d: number) => { obj.depth = d; return obj; }),
            setVisible: vi.fn((v: boolean) => { obj.visible = v; return obj; }),
            setText: vi.fn((v: string) => { obj.text = v; return obj; }),
            setColor: vi.fn((v: string) => { obj.colour = v; return obj; }),
            setScale: vi.fn().mockReturnThis(), setOrigin: vi.fn().mockReturnThis(), setCrop: vi.fn().mockReturnThis(),
            fillStyle: vi.fn().mockReturnThis(), fillRect: vi.fn().mockReturnThis(),
            fillEllipse: vi.fn().mockReturnThis(), fillCircle: vi.fn().mockReturnThis(),
            fillPoints: vi.fn().mockReturnThis(), lineStyle: vi.fn().mockReturnThis(),
            lineBetween: vi.fn().mockReturnThis(), strokeCircle: vi.fn().mockReturnThis(),
            fillRoundedRect: vi.fn().mockReturnThis(), strokeRoundedRect: vi.fn().mockReturnThis(),
            strokeRect: vi.fn().mockReturnThis(), clear: vi.fn().mockReturnThis(), destroy: vi.fn(),
        };
        return obj;
    }
    const host = {
        add: { graphics: () => { const g = drawObject(); graphics.push(g); return g; },
            image: () => { const g = drawObject(); images.push(g); return g; } },
        textures: { exists: () => painted }, cameras: {},
    } as unknown as FacadeHost;
    const addText = (_at: unknown, value: string, _size: number, colour: string) => {
        const t = drawObject(); t.text = value; t.colour = colour; texts.push(t);
        return t as unknown as Phaser.GameObjects.Text;
    };
    return { host, addText, graphics, images, texts };
}

describe('café business lighting', () => {
    it.each([true, false])('keeps forgotten/open/busy states authoritative by day and night (painting=%s)', painted => {
        const f = facadeFixture(painted);
        let open = false, inside = 2, minute = 720, modulation = 1;
        const opening = { update: vi.fn(), destroy: vi.fn() };
        const register = vi.fn(() => ({ setBaseTint: vi.fn(), destroy: vi.fn() }));
        const facade = new RestaurantFacade(f.host, ANCHOR, {
            open, isOpen: () => open, inside: () => inside, reducedMotion: true,
            name: 'Café', special: 'Soup', addText: f.addText,
            lighting: () => ({ ...lightingAtMinute(minute), lightModulation: modulation }), registerArt: register, lightOpenings: () => opening,
        });
        const spill = f.graphics[0], smoke = f.graphics.at(-1)!;
        for (minute of [720, 1260]) {
            facade.update(0);
            expect(spill.fillEllipse).not.toHaveBeenCalled();
            expect(f.texts[1].visible).toBe(false);
            expect(f.texts[2].visible).toBe(false);
            expect(smoke.fillCircle).not.toHaveBeenCalled();
            if (painted) expect(opening.update).toHaveBeenLastCalledWith(0);
        }
        open = true;
        for (minute of [720, 1260]) {
            facade.update(100);
            expect(f.texts[1].visible).toBe(true);
            expect(f.texts[2].visible).toBe(true);
            expect(spill.fillStyle).toHaveBeenLastCalledWith(RESTAURANT_FACADE.doorwayLitColour,
                RESTAURANT_FACADE.poolAlpha * lightingAtMinute(minute).emissiveStrength);
            if (painted) expect(opening.update).toHaveBeenLastCalledWith(
                RESTAURANT_FACADE.poolAlpha + (1 - RESTAURANT_FACADE.poolAlpha) * lightingAtMinute(minute).emissiveStrength);
        }
        const smokeDraws = smoke.fillCircle.mock.calls.length;
        modulation = 0.5; facade.update(10000);
        modulation = 1.5; facade.update(20000);
        if (painted) expect(opening.update).toHaveBeenLastCalledWith(1);
        expect(smoke.fillCircle).toHaveBeenCalledTimes(smokeDraws);
        expect(smokeDraws).toBe(stillWisp(LAYOUT.flue).length);
        expect(f.texts.map(t => t.colour)).toEqual([
            RESTAURANT_FACADE.signTextColour, RESTAURANT_FACADE.boardTextColour, RESTAURANT_FACADE.busyTextColour,
        ]);
        expect(register).toHaveBeenCalledTimes(painted ? 1 : 0);
        if (painted) {
            // The painting and the chalkboard's ungraded crop; the name has its own plate.
            expect(f.images).toHaveLength(2);
            expect(register).toHaveBeenCalledWith(f.images[0]);
            expect(f.images[1].setCrop).toHaveBeenCalledWith(30, 57, 20, 6);
        }
        inside = 0; facade.update(21000); expect(f.texts[2].visible).toBe(false);
        open = false; facade.update(22000);
        expect(f.texts[1].visible).toBe(false);
        if (painted) expect(opening.update).toHaveBeenLastCalledWith(0);
        facade.destroy(); facade.destroy();
        for (const obj of [...f.graphics, ...f.images, ...f.texts]) expect(obj.destroy).toHaveBeenCalledOnce();
        if (painted) expect(opening.destroy).toHaveBeenCalledOnce();
    });

    it('fades the artwork and existing spill behind the facade without grading its text', () => {
        const f = facadeFixture(true);
        let walker = { x: ANCHOR.x, y: LAYOUT.baseY - 40 };
        const facade = new RestaurantFacade(f.host, ANCHOR, { open: true, reducedMotion: true,
            name: 'Café', special: 'Soup', addText: f.addText, walkerAt: () => walker,
            lighting: () => lightingAtMinute(1260) });
        facade.update(0);
        expect(f.images[0].alpha).toBe(RESTAURANT_FACADE.occludedAlpha);
        expect(f.graphics[0].alpha).toBe(RESTAURANT_FACADE.occludedAlpha);
        expect(f.texts[0].colour).toBe(RESTAURANT_FACADE.signTextColour);
        walker = { x: ANCHOR.x, y: LAYOUT.baseY + 10 }; facade.update(1);
        expect(f.images[0].alpha).toBe(1);
        expect(f.images[0].depth).toBeLessThan(f.texts[0].depth);
        facade.destroy();
    });
});
