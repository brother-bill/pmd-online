import { APRON, PIT_WALL, RIM, STAND_FROM, TILE, arenaLayout } from './colosseum-layout';
import { ARENA_DARK, CHALK, centreCircleRadius, paintArena } from './colosseum-arena-paint';

describe('paintArena: the painted ground', () => {
    const layout = arenaLayout(16, 10);
    const art = paintArena(layout);
    const px = (x: number, y: number) => {
        const i = (Math.floor(y) * art.width + Math.floor(x)) * 4;
        return [art.data[i]!, art.data[i + 1]!, art.data[i + 2]!, art.data[i + 3]!];
    };
    const near = (rgb: number[], want: readonly number[], tolerance: number) =>
        rgb.slice(0, 3).every((c, i) => Math.abs(c - want[i]!) <= tolerance);
    const pitPx = { x: layout.pit.x * TILE, y: layout.pit.y * TILE, w: layout.pit.w * TILE, h: layout.pit.h * TILE };
    const centre = { x: pitPx.x + pitPx.w / 2, y: pitPx.y + pitPx.h / 2 };

    it('covers the whole grid', () => {
        expect(art.width).toBe(layout.gridW * TILE);
        expect(art.height).toBe(layout.gridH * TILE);
    });

    it('chalks the centre spot and the centre circle on packed earth', () => {
        expect(near(px(centre.x, centre.y), CHALK, 60)).toBe(true);
        const r = centreCircleRadius(layout.pit);
        // Somewhere along the circle's north arc a pixel is chalk.
        const arc = [-1, 0, 1].map(dy => px(centre.x + 6, centre.y - r + dy));
        expect(arc.some(rgb => near(rgb, CHALK, 70))).toBe(true);
        // Between the circle and the border: earth (warm, red over blue), not chalk.
        const earth = px(pitPx.x + 3 * TILE + 7, pitPx.y + 2 * TILE + 5);
        expect(earth[0]!).toBeGreaterThan(earth[2]! + 40);
        expect(near(earth, CHALK, 30)).toBe(false);
    });

    it('paints every pixel opaque, with the dark beyond the rim', () => {
        for (let i = 3; i < art.data.length; i += 4) {
            if (art.data[i] !== 255) throw new Error(`pixel ${(i - 3) / 4} is not opaque`);
        }
        expect(near(px(centre.x, 4), ARENA_DARK, 4)).toBe(true);
    });

    it('gives the north pit wall a cap and a darker coursed face toward the pit', () => {
        const top = (layout.pit.y - PIT_WALL) * TILE;
        const lum = (rgb: number[]) => rgb[0]! + rgb[1]! + rgb[2]!;
        const cap = px(centre.x + 3, top + 4);
        const face = px(centre.x + 3, top + 20);
        expect(lum(face)).toBeLessThan(lum(cap));
        // Not the earth, and not the stands: a wall sits between them.
        const front = px(centre.x + 3, (layout.pit.y - STAND_FROM) * TILE + 4);
        expect(near(cap, front, 6)).toBe(false);
        expect(px(centre.x, (layout.pit.y - APRON) * TILE + 12)[3]).toBe(255);
        expect(px(centre.x, (layout.pit.y - RIM) * TILE + 6)[3]).toBe(255);
    });

    it('fades the gate tunnels into the dark past the rim', () => {
        const ty = layout.gateRows[1]!;
        expect(near(px(2, ty * TILE + 12), ARENA_DARK, 4)).toBe(true);
        const mouth = px((layout.pit.x - PIT_WALL) * TILE + 6, ty * TILE + 6);
        expect(mouth[0]! + mouth[1]! + mouth[2]!).toBeGreaterThan(ARENA_DARK[0] + ARENA_DARK[1] + ARENA_DARK[2] + 120);
    });
});
