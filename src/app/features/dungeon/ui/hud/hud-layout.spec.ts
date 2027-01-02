import { mulberry32 } from '@singularity/pmd-contracts';
import MEASURED from '../../../../../testing/fixtures/hud-boxes.json';
import { GAME_HEIGHT, gameWidthForViewport } from '../../../../core/components/phaser-game/game-aspect';
import { BALANCE } from '../../../../shared/config/balance.config';
import { computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import { chatFooterWidth } from '../../../../shared/lib/floating-panel/panel-corner';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { composerRoom } from '../../../multiplayer/ui/chat/chat-composer-height';
import { HUD_LAYOUT_GAP, HUD_LAYOUT_ORDER, hudPlaceOf, layoutHud, type HudLayout, type HudLayoutId, type HudLayoutInput, type HudLayoutPiece } from './hud-layout';

/**
 * The rules of doc 116 §4 in every window and text size of its §2. The boxes
 * are the real HUD's, in client px, with a party of four and the panels open
 * or folded as each screen starts them (2027-01-01):
 * `PMD_PROBE_SIZES="1366x768 ..." PMD_PROBE_PREFS="1 1.5 2" node scripts/probe-hud-fit.cjs`.
 */
type Pieces = Partial<Record<HudLayoutId, HudLayoutPiece>>;
type Room = Omit<HudLayoutInput, 'pieces'> & { readonly name: string; readonly text: number; readonly pieces: Pieces };

const LEAST: Partial<Record<HudLayoutId, { width: number; height: number }>> = {
    minimap: { width: 240, height: 120 }, party: { width: 300, height: 120 }, requests: { width: 240, height: 48 }, log: { width: 240, height: 42 },
};
const GUTTER = 16;
const TILE = 24;

const ROOMS: readonly Room[] = MEASURED.map(({ width, height, text, boxes }) => {
    // The HUD's box is the picture's, which is never narrower than 16:9.
    const aspect = gameWidthForViewport(width, height, false) / GAME_HEIGHT;
    const picture = { width: Math.min(width, height * aspect), height: Math.min(height, width / aspect) };
    const scale = Number(computeUiScaleVars(picture.width, picture.height, text)['--ui-scale']);
    const [x, y] = [(width - picture.width) / 2, (height - picture.height) / 2];
    const box = { width: picture.width / scale, height: picture.height / scale };
    const reach = (1.5 * TILE * BALANCE.dungeonZoom.base * picture.height) / GAME_HEIGHT / scale;
    const pieces: Pieces = {};
    for (const id of HUD_LAYOUT_ORDER) {
        const [l, t, r, b] = boxes[id] as [number, number, number, number];
        pieces[id] = {
            usual: { left: (l - x) / scale, top: (t - y) / scale, right: (r - x) / scale, bottom: (b - y) / scale },
            least: LEAST[id], keepsShape: id === 'minimap',
        };
    }
    return {
        name: `${width}x${height}, text ${text}`, text, box, pieces,
        edges: { left: GUTTER, top: GUTTER, right: GUTTER, bottom: GUTTER },
        middle: { left: box.width / 2 - reach, right: box.width / 2 + reach, top: box.height / 2 - reach, bottom: box.height / 2 + reach },
    };
});
const room = (name: string) => ROOMS.find(each => each.name === name)!;
const DESKTOP = room('1920x1080, text 1');

const over = (a: NoticeRect, b: NoticeRect) => Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top) > 1;
const size = (box: NoticeRect) => ({ width: box.right - box.left, height: box.bottom - box.top });
const at = (left: number, top: number, like: NoticeRect): NoticeRect => ({ left, top, right: left + size(like).width, bottom: top + size(like).height });
const change = (pieces: Pieces, id: HudLayoutId, piece: Partial<HudLayoutPiece>): Pieces => ({ ...pieces, [id]: { ...pieces[id]!, ...piece } });
const without = <T extends object>(of: T, ...ids: HudLayoutId[]) => Object.fromEntries(Object.entries(of).filter(([id]) => !ids.includes(id as HudLayoutId)));

/** The player lets `id` go at `box`: the layout while it is held, and the pieces once it is saved. */
function drop(where: Room, pieces: Pieces, id: HudLayoutId, box: NoticeRect): { shown: HudLayout; pieces: Pieces } {
    const shown = layoutHud({ ...where, pieces: change(pieces, id, { place: hudPlaceOf(box, where) }), held: id });
    return { shown, pieces: shown.arranged ? change(pieces, id, { place: hudPlaceOf(shown.boxes[id]!, where) }) : pieces };
}

/** What is wrong with a layout by rules 1 to 3, in words. */
function wrong(where: Room, { boxes }: HudLayout, pieces: Pieces): string[] {
    const out: string[] = [];
    const ids = HUD_LAYOUT_ORDER.filter(id => boxes[id]);
    ids.forEach((id, i) => {
        const box = boxes[id]!;
        for (const other of ids.slice(i + 1)) if (over(box, boxes[other]!)) out.push(`${id} is over ${other}`);
        const { usual, least } = pieces[id]!;
        const asUsual = Math.abs(box.left - usual.left) < 1 && Math.abs(box.top - usual.top) < 1;
        if (box.left < -1 || box.top < -1 || box.right > where.box.width + 1 || box.bottom > where.box.height + 1) out.push(`${id} is off the screen`);
        if (id !== 'move-bar' && id !== 'toolbar' && !asUsual && over(box, where.middle)) out.push(`${id} is over the leader`);
        const [is, was] = [size(box), size(usual)];
        if (is.width < Math.min(least?.width ?? was.width, was.width) - 1 || is.height < Math.min(least?.height ?? was.height, was.height) - 1) out.push(`${id} is too small`);
        if (id === 'minimap' && Math.abs(is.width / is.height - was.width / was.height) > 0.01) out.push('the map lost its shape');
    });
    return out;
}

/** An arrangement made by hand in `where`: every piece dropped somewhere, one after the other. */
function arrange(where: Room, seed: number): Pieces {
    const next = mulberry32(seed);
    let pieces = where.pieces;
    for (const id of [...HUD_LAYOUT_ORDER].sort(() => next() - 0.5)) {
        const like = where.pieces[id]!.usual;
        pieces = drop(where, pieces, id, at(next() * (where.box.width - size(like).width), next() * (where.box.height - size(like).height), like)).pieces;
    }
    return pieces;
}

const carry = (from: Pieces, to: Room): Pieces =>
    HUD_LAYOUT_ORDER.reduce<Pieces>((pieces, id) => change(pieces, id, { place: from[id]?.place }), to.pieces);

describe.each(ROOMS)('the HUD\'s layout at $name', where => {
    const { pieces } = where;
    const usual = layoutHud(where).boxes;

    it('is today\'s with nothing chosen, whatever the content asks for', () => {
        const asks = HUD_LAYOUT_ORDER.reduce((all, id) => change(all, id, { fullHeight: 5000 }), pieces);
        const layout = layoutHud({ ...where, pieces: asks, story: [where.middle] });
        expect(layout).toEqual({ arranged: false, away: [], boxes: Object.fromEntries(HUD_LAYOUT_ORDER.map(id => [id, pieces[id]!.usual])) });
    });

    it('lands a piece dropped on another on the nearest free room, at its full size, and pushes nothing (rules 1, 2)', () => {
        for (const onto of [...HUD_LAYOUT_ORDER.filter(id => id !== 'floor').map(id => usual[id]!), where.middle]) {
            const { shown, pieces: saved } = drop(where, pieces, 'floor', onto);
            expect(shown.arranged).toBe(true);
            expect(wrong(where, shown, pieces)).toEqual([]);
            expect(size(shown.boxes.floor!).width).toBeCloseTo(size(usual.floor!).width, 1);
            expect(without(shown.boxes, 'floor')).toEqual(without(usual, 'floor'));
            // Saved, it is where the shadow showed it.
            const after = layoutHud({ ...where, pieces: saved }).boxes.floor!;
            expect([after.left, after.top]).toEqual([expect.closeTo(shown.boxes.floor!.left, 1), expect.closeTo(shown.boxes.floor!.top, 1)]);
        }
    });

    it('moves nothing else when one piece is moved (rule 5)', () => {
        const { shown, pieces: saved } = drop(where, pieces, 'minimap', at(0, where.box.height / 2, usual.minimap!));
        expect(shown.arranged).toBe(true);
        expect(without(layoutHud({ ...where, pieces: saved }).boxes, 'minimap')).toEqual(without(usual, 'minimap'));
    });

    it('a piece that grows stops at its neighbor, and nobody else moves (rule 4)', () => {
        const moved = drop(where, pieces, 'floor', usual.floor!).pieces;
        const before = layoutHud({ ...where, pieces: moved }).boxes;
        const after = layoutHud({ ...where, pieces: change(moved, 'party', { fullHeight: 5000 }) });
        expect(without(after.boxes, 'party')).toEqual(without(before, 'party'));
        expect(wrong(where, after, pieces)).toEqual([]);
        const [party, log, bar] = [after.boxes.party!, usual.log!, usual['move-bar']!];
        const below = [log, bar].filter(box => box.left < party.right && party.left < box.right).map(box => box.top);
        expect(party.top).toBeCloseTo(before.party!.top, 1);
        expect(party.bottom).toBeCloseTo(Math.min(where.box.height - GUTTER, Math.min(...below) - HUD_LAYOUT_GAP), 0);
    });

    it('takes arrangements made at 1920x1080: clear of each other or the usual layout, and never saved over (rules 1 to 3, 6, 7)', () => {
        let fell = 0;
        for (let seed = 1; seed <= 60; seed++) {
            const carried = carry(arrange(DESKTOP, seed), where);
            const saved = JSON.stringify(carried);
            const layout = layoutHud({ ...where, pieces: carried });
            expect(JSON.stringify(carried)).toBe(saved);
            expect(wrong(where, layout, pieces), `seed ${seed}`).toEqual([]);
            if (layout.arranged) continue;
            fell++;
            expect(layout.boxes).toEqual(usual);
        }
        // Only double text in a small box runs out (bigger text gets an arrangement of its own, §5).
        expect(fell).toBeLessThanOrEqual(where.box.width < 1000 ? 10 : 0);
    });
});

describe.each(ROOMS)('the chat open over pieces that keep their places (#8417), $name', where => {
    const MARGIN = BALANCE.chatComposerObstacleGapPx;
    const resting = where.pieces.log!.usual;
    const emPx = 24 * where.text;
    const least = { width: chatFooterWidth(emPx, false), height: BALANCE.chatFloat.composerTightEm * emPx };
    /** Twelve arrangements round the resting log, each with the chat opened over it. */
    const opened = () => {
        const random = mulberry32(8417);
        const out: { chat: NoticeRect; pieces: NoticeRect[] }[] = [];
        for (let tries = 0; out.length < 12 && tries < 200; tries++) {
            let pieces = change(where.pieces, 'log', { fixed: true });
            for (const id of HUD_LAYOUT_ORDER) {
                if (id === 'log' || id === 'move-bar' || random() < 0.4) continue;
                pieces = drop(where, pieces, id, at(random() * where.box.width, random() * where.box.height, pieces[id]!.usual)).pieces;
            }
            const layout = layoutHud({ ...where, pieces });
            if (!layout.arranged) continue;
            expect(layout.boxes.log).toEqual(resting);
            const others = Object.values(without(layout.boxes, 'log')) as NoticeRect[];
            out.push({
                pieces: others,
                chat: composerRoom({
                    left: resting.left, right: resting.right, foot: resting.bottom, headroom: 14, limit: where.box.height * 0.48, margin: MARGIN, least,
                    obstacles: others, leader: where.middle, bounds: { left: 0, top: 0, right: where.box.width, bottom: where.box.height },
                }),
            });
        }
        return out;
    };

    it('has its footer and a line, on the screen, and covers a piece only where there is no such room', () => {
        const all = opened();
        expect(all.length).toBeGreaterThan(0);
        let covered = 0;
        for (const { chat, pieces } of all) {
            expect(size(chat).width).toBeGreaterThanOrEqual(Math.min(least.width, size(resting).width) - 1);
            expect(size(chat).height).toBeGreaterThanOrEqual(least.height - 1);
            expect(chat.left >= 0 && chat.top >= 0 && chat.right <= where.box.width && chat.bottom <= where.box.height).toBe(true);
            if (pieces.some(piece => over(chat, piece))) covered++;
        }
        expect(covered).toBeLessThanOrEqual(where.text === 2 ? all.length / 3 : 0);
    });
});

describe('the HUD\'s layout rules', () => {
    const { pieces } = DESKTOP;
    const usual = layoutHud(DESKTOP).boxes;

    it('keeps what was put down one after the other exactly there, in the room it was made in', () => {
        for (let seed = 1; seed <= 60; seed++) {
            const made = arrange(DESKTOP, seed);
            const layout = layoutHud({ ...DESKTOP, pieces: made });
            expect(layout.arranged).toBe(true);
            for (const id of HUD_LAYOUT_ORDER) if (made[id]!.place && id !== 'move-bar') expect(hudPlaceOf(layout.boxes[id]!, DESKTOP), `${id}, seed ${seed}`).toEqual(made[id]!.place);
        }
    });

    it('keeps a place by its nearest edge, and the center line', () => {
        const wide = room('3440x1440, text 1');
        const to = { right: DESKTOP.box.width - 100 - 350, middle: (DESKTOP.box.width - 350) / 2, left: 100 };
        for (const [x, left] of Object.entries(to)) {
            const place = hudPlaceOf({ left, top: 700, right: left + 350, bottom: 900 }, DESKTOP);
            expect(place).toEqual({ x, dxEm: x === 'middle' ? 0 : expect.closeTo(84 / 36, 3), y: 'bottom', dyEm: expect.closeTo(164 / 36, 3) });
            const box = layoutHud({ ...wide, pieces: { minimap: { ...pieces.minimap!, place } } }).boxes.minimap!;
            expect(hudPlaceOf(box, wide)).toEqual(place);
        }
    });

    it('gives way in the order of rule 6: smaller where it is first, then the nearest free room', () => {
        // The requests sit in a wider window's free room, which the map has here.
        const map = { ...pieces.minimap!, place: { x: 'left', dxEm: 0, y: 'top', dyEm: 0 } } as const;
        const requests = (top: number): HudLayoutPiece => ({ ...pieces.requests!, place: { x: 'left', dxEm: 0, y: 'top', dyEm: top / 36 } });
        const layout = (top: number) => layoutHud({ ...DESKTOP, pieces: { minimap: map, requests: requests(top) } }).boxes;
        const foot = GUTTER + size(usual.minimap!).height;
        expect(layout(0).minimap).toMatchObject({ left: GUTTER, top: GUTTER });
        // Half of it is free: that half.
        expect(layout(120).requests!.top).toBeCloseTo(foot + HUD_LAYOUT_GAP, 1);
        expect(size(layout(120).requests!).height).toBeLessThan(size(usual.requests!).height);
        // None of it is: under the map, whole.
        expect(layout(0).requests!.top).toBeCloseTo(foot + HUD_LAYOUT_GAP, 1);
        expect(size(layout(0).requests!).height).toBeCloseTo(size(usual.requests!).height, 1);
    });

    it('shows the usual layout while one piece finds no room, and the player\'s again after', () => {
        const made = drop(DESKTOP, pieces, 'minimap', at(600, 200, usual.minimap!)).pieces;
        const small = { ...DESKTOP, box: { width: 1500, height: 140 }, pieces: made };
        expect(layoutHud(small)).toEqual({ arranged: false, boxes: usual, away: [] });
        expect(layoutHud({ ...small, box: DESKTOP.box }).arranged).toBe(true);
    });

    it('puts the bar at the left, middle or right of the bottom edge, with Face on it until Face is moved', () => {
        const free = without(pieces, 'log') as Pieces;
        const bar = usual['move-bar']!;
        for (const [x, left] of [['left', GUTTER], ['middle', (DESKTOP.box.width - size(bar).width) / 2], ['right', bar.left]] as const) {
            const { shown } = drop(DESKTOP, free, 'move-bar', at(left + 40 * (x === 'right' ? -1 : 1), 500, bar));
            expect(shown.boxes['move-bar']!.left).toBeCloseTo(left, 0);
            expect(shown.boxes['move-bar']!.bottom).toBeCloseTo(bar.bottom, 0);
            expect(shown.boxes['move-bar']!.right - shown.boxes.toolbar!.right).toBeCloseTo(bar.right - usual.toolbar!.right, 1);
        }
        const face = drop(DESKTOP, free, 'toolbar', at(1500, 500, usual.toolbar!)).pieces;
        expect(drop(DESKTOP, face, 'move-bar', at(0, 900, bar)).shown.boxes.toolbar!.left).toBeCloseTo(1500, 1);
        // The log in its corner is in the way, and is not pushed (rule 1).
        expect(drop(DESKTOP, pieces, 'move-bar', at(0, 900, bar)).shown.boxes['move-bar']!.left).toBeCloseTo(bar.left, 0);
    });

    it('leaves a piece something else draws where it is, and lands the others clear of it', () => {
        const log = usual.log!;
        const made = change(change(pieces, 'log', { fixed: true }), 'minimap', { place: hudPlaceOf(log, DESKTOP) });
        const layout = layoutHud({ ...DESKTOP, pieces: made });
        expect(layout.arranged).toBe(true);
        expect(layout.boxes.log).toEqual(log);
        expect(wrong(DESKTOP, layout, pieces)).toEqual([]);
        // Not fixed, it gives way to the map (rule 6).
        expect(layoutHud({ ...DESKTOP, pieces: change(made, 'log', { fixed: false }) }).boxes.log).not.toEqual(log);
    });

    it('keeps a piece\'s own gap from the others, in place and moved aside', () => {
        const at = { left: 400, top: usual.vitals!.bottom + 5, right: 700, bottom: usual.vitals!.bottom + 105 };
        const log = (gap: number): HudLayoutPiece => ({ usual: at, place: hudPlaceOf(at, DESKTOP), size: size(at), least: size(at), gap });
        const top = (gap: number) => layoutHud({ ...DESKTOP, pieces: { vitals: { ...pieces.vitals!, fixed: true }, log: log(gap) } }).boxes.log!.top;
        expect(top(0)).toBeCloseTo(at.top, 1);
        expect(top(16)).toBeCloseTo(usual.vitals!.bottom + 16, 1);
    });

    it('grows upward from the bottom edge, and keeps clear of a notch (rules 3, 4)', () => {
        const where = { ...DESKTOP, edges: { ...DESKTOP.edges, left: 60, bottom: 40 } };
        const place = { x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 } as const;
        const box = layoutHud({ ...where, pieces: { requests: { ...pieces.requests!, place, fullHeight: 400 } } }).boxes.requests!;
        expect(box).toMatchObject({ left: 60, bottom: DESKTOP.box.height - 40 });
        expect(size(box).height).toBeCloseTo(400, 1);
    });

    it('takes a size without a place, at the edge the piece stands at', () => {
        const box = layoutHud({ ...DESKTOP, pieces: change(pieces, 'requests', { size: { width: 260, height: 200 } }) }).boxes.requests!;
        expect(box.right).toBeCloseTo(usual.requests!.right, 0);
        expect(box.top).toBeCloseTo(usual.requests!.top, 0);
        expect(size(box)).toEqual({ width: expect.closeTo(260, 3), height: expect.closeTo(200, 3) });
    });

    it('folds away only what stands in a scene\'s story box (rule 8)', () => {
        const story = { left: 300, top: 720, right: 1620, bottom: 1060 };
        const made = drop(DESKTOP, pieces, 'vitals', at(700, 760, usual.vitals!)).pieces;
        const during = layoutHud({ ...DESKTOP, pieces: made, story: [story] });
        expect(during.away).toEqual(['move-bar', 'vitals', 'log']);
        expect(during.boxes).toEqual(layoutHud({ ...DESKTOP, pieces: made }).boxes);
    });
});
