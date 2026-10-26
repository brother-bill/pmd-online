import { BALANCE } from '../../../shared/config/balance.config';
import {
    APRON,
    PIT_WALL,
    RIM,
    STAND_FROM,
    STAND_ROWS,
    TILE,
    arenaLayout,
    crowdSlots,
    inTunnel,
    ringOf,
    type ArenaLayout,
} from './colosseum-layout';

/** Every pit the card uses (the ladder's rows). */
const PITS = BALANCE.colosseum.ladder.map(row => ({ w: row.pit[0], h: row.pit[1] }));

describe('arenaLayout: the bowl around every pit on the card', () => {
    it.each(PITS)('$w×$h: the rings are pit, apron, pit wall, six tiers, rim, then the dark', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const { pit } = layout;
        // Down the pit's middle column, north from the pit: floor, wall, tiers, rim.
        const col = pit.x + Math.floor(w / 2);
        expect(layout.cells[col]![pit.y]).toBe('floor');
        expect(layout.cells[col]![pit.y - APRON]).toBe('floor');
        expect(layout.cells[col]![pit.y - PIT_WALL]).toBe('wall');
        for (let d = STAND_FROM; d < RIM; d++) expect(layout.cells[col]![pit.y - d]).toBe('floor');
        expect(layout.cells[col]![pit.y - RIM]).toBe('wall');
        expect(STAND_ROWS).toBe(RIM - STAND_FROM);
    });

    it.each(PITS)('$w×$h: both gate tunnels run from the apron to the grid edge, mirrored', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        for (const ty of layout.gateRows) {
            for (let tx = 0; tx < layout.pit.x; tx++) {
                expect(layout.cells[tx]![ty]).toBe('floor');
                expect(layout.cells[layout.gridW - 1 - tx]![ty]).toBe('floor');
            }
        }
    });

    it.each(PITS)('$w×$h: no seat is in a tunnel, an aisle, or behind a gate banner', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const aisles = new Set(layout.aisles.map(a => `${a.tx},${a.ty}`));
        const banners = layout.props.filter(p => p.role === 'banner');
        for (const strip of layout.strips) {
            for (const t of strip.tiles) {
                expect(inTunnel(layout, t.tx, t.ty)).toBe(false);
                expect(aisles.has(`${t.tx},${t.ty}`)).toBe(false);
                expect(ringOf(layout, t.tx, t.ty)).toBe(STAND_FROM + strip.row);
                if (strip.row === 0 && (strip.stand === 'west' || strip.stand === 'east')) {
                    expect(banners.some(b => Math.abs(b.tiles.y0 - t.ty) === 0)).toBe(false);
                }
            }
        }
    });

    it.each(PITS)('$w×$h: props never share a tile, and stand on the apron or a wall', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const seen = new Set<string>();
        for (const p of layout.props) {
            const key = `${p.tiles.x0},${p.tiles.y0}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
            const d = ringOf(layout, p.tiles.x0, p.tiles.y0);
            const expected = p.role === 'flag' ? RIM : p.role === 'banner' ? PIT_WALL : APRON;
            expect(d).toBe(expected);
        }
        // The gong is on the north apron's middle, the hosts either side of it.
        const gong = layout.props.find(p => p.role === 'gong')!;
        expect(gong.tiles.y0).toBe(layout.pit.y - APRON);
        expect(layout.hosts).toHaveLength(2);
        expect(layout.hosts[0]!.x).toBeLessThan(gong.x);
        expect(layout.hosts[1]!.x).toBeGreaterThan(gong.x);
        for (const host of layout.hosts) expect(Math.floor(host.y / TILE)).toBe(layout.pit.y - APRON);
    });
});

describe('crowdSlots: the packed stands', () => {
    const layout: ArenaLayout = arenaLayout(34, 20);
    const spacing = BALANCE.colosseumPresenter.crowdSpacingPx;

    it('packs the Finale bowl with well over a thousand bodies', () => {
        const total = layout.strips.reduce((n, strip) => n + crowdSlots(strip, spacing).length, 0);
        expect(total).toBeGreaterThan(1200);
    });

    it('keeps every body on its own tier, sorted back to front', () => {
        for (const strip of layout.strips) {
            const slots = crowdSlots(strip, spacing);
            for (let i = 1; i < slots.length; i++) expect(slots[i]!.y).toBeGreaterThanOrEqual(slots[i - 1]!.y);
            for (const slot of slots) {
                const tile = { tx: Math.floor(slot.x / TILE), ty: Math.floor(slot.y / TILE) };
                expect(strip.tiles.some(t => t.tx === tile.tx && t.ty === tile.ty)).toBe(true);
            }
        }
    });

    it('seats the same crowd every build', () => {
        const strip = layout.strips[0]!;
        expect(crowdSlots(strip, spacing)).toEqual(crowdSlots(strip, spacing));
    });
});
