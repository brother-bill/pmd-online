import { layoutBars, type BarBox, type BarRequest } from './colosseum-bar-layout';

const W = 20;
const H = 7;
const TILE = 24;

/** A fighter at grid (tx, ty): a 20 x 26 px body standing on its tile, bar 2 px over its head. */
function fighter(id: string, tx: number, ty: number, tall = 26): BarRequest {
    const cx = tx * TILE + TILE / 2;
    const feet = ty * TILE + TILE - 2;
    const body: BarBox = { x0: cx - 10, x1: cx + 10, y0: feet - tall, y1: feet };
    return { id, cx, aboveTop: body.y0 - 2 - H, body };
}

function check(requests: BarRequest[]) {
    const bodies = new Map(requests.map(r => [r.id, r.body] as const));
    const spots = layoutBars(requests, bodies, W, H);
    const boxes = requests.map(r => {
        const s = spots.get(r.id)!;
        return { id: r.id, at: s.at, box: { x0: s.x, y0: s.y, x1: s.x + W, y1: s.y + H } };
    });
    const hit = (a: BarBox, b: BarBox) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);
    return { spots, boxes, hit, bodies };
}

describe('HP bar layout (owner 2026-10-26: bars over a neighbour in a packed column)', () => {
    it('keeps every bar over its own head when the field is open', () => {
        const { boxes } = check([fighter('a', 2, 2), fighter('b', 6, 2), fighter('c', 4, 6)]);
        expect(boxes.every(b => b.at === 'above')).toBe(true);
    });

    it('never puts a bar over its own body', () => {
        const reqs = [fighter('a', 3, 3), fighter('b', 3, 4), fighter('c', 4, 4), fighter('d', 3, 5)];
        const { boxes, hit } = check(reqs);
        for (const b of boxes) expect(hit(b.box, reqs.find(r => r.id === b.id)!.body)).toBe(false);
    });

    it('clears a column of fighters a tile apart (the Squirtles at the blue line)', () => {
        const reqs = [fighter('s1', 10, 2), fighter('s2', 10, 3), fighter('s3', 10, 4), fighter('s4', 11, 4)];
        const { boxes, hit, bodies } = check(reqs);
        for (const b of boxes) {
            for (const [id, body] of bodies) if (id !== b.id) expect(hit(b.box, body), `${b.id} over ${id}`).toBe(false);
            for (const o of boxes) if (o.id !== b.id) expect(hit(b.box, o.box), `${b.id} over ${o.id}'s bar`).toBe(false);
        }
        // The top of the column keeps its bar above; the ones under a neighbour move.
        expect(boxes.find(b => b.id === 's1')!.at).toBe('above');
        expect(boxes.find(b => b.id === 's2')!.at).not.toBe('above');
    });

    it('in a 30v30 formation, leaves no bar over another body or bar where the room exists, and is stable', () => {
        const reqs: BarRequest[] = [];
        // Two ranks of 15 a side, a tile apart in a checkerboard (the sim's formation spacing).
        for (let i = 0; i < 30; i++) reqs.push(fighter(`r${i}`, 3 + (i % 3) * 2 + (Math.floor(i / 3) % 2), 1 + Math.floor(i / 3)));
        for (let i = 0; i < 30; i++) reqs.push(fighter(`b${i}`, 22 - (i % 3) * 2 - (Math.floor(i / 3) % 2), 1 + Math.floor(i / 3)));
        const first = check(reqs);
        let clashes = 0;
        for (const b of first.boxes) {
            for (const [id, body] of first.bodies) if (id !== b.id && first.hit(b.box, body)) clashes++;
            for (const o of first.boxes) if (o.id !== b.id && first.hit(b.box, o.box)) clashes++;
        }
        expect(clashes).toBe(0);
        // Same formation, same spots (a still formation keeps its bars still).
        const again = check([...reqs].reverse());
        for (const [id, spot] of first.spots) expect(again.spots.get(id)).toEqual(spot);
    });

    it('keeps every bar attached to its own fighter (a pixel or two off its drawn box), in a column and a 30v30', () => {
        const gap = (a: BarBox, b: BarBox) =>
            Math.max(0, a.x0 - b.x1, b.x0 - a.x1) + Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
        const column = [fighter('s1', 10, 2), fighter('s2', 10, 3), fighter('s3', 10, 4), fighter('s4', 11, 4)];
        const army: BarRequest[] = [];
        for (let i = 0; i < 30; i++) army.push(fighter(`r${i}`, 3 + (i % 3) * 2 + (Math.floor(i / 3) % 2), 1 + Math.floor(i / 3)));
        for (let i = 0; i < 30; i++) army.push(fighter(`b${i}`, 22 - (i % 3) * 2 - (Math.floor(i / 3) % 2), 1 + Math.floor(i / 3)));
        for (const reqs of [column, army]) {
            const { boxes } = check(reqs);
            for (const b of boxes) expect(gap(b.box, reqs.find(r => r.id === b.id)!.body), b.id).toBeLessThanOrEqual(3);
        }
    });
});
