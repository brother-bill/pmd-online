import { signal } from '@angular/core';
import type { HudPieceId, HudPiecePrefs, HudPlace } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { HUD_OBSTACLES_MOVED } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { measureHudCovers, measureHudTopBand } from '../../lib/cutscene/scene-covers';
import type { LogPiece } from '../../services/phone-layout/phone-layout.service';
import { HudArranger, type HudArrangerFacts } from './hud-arranger';

/**
 * The HUD's pieces stood by the rules (doc 116 §8, step 2), over a frame whose
 * boxes are the real HUD's at 1920x1080. jsdom lays nothing out, so an
 * element's box here is its usual one until the arranger writes a place on it.
 * What the browser makes of the styles is `scripts/probe-hud-fit.cjs`
 * (`PMD_PROBE_PIECES`).
 */
const SCREEN = { width: 1920, height: 1080 };
const USUAL: Readonly<Record<string, readonly [number, number, number, number]>> = {
    '.hud-frame': [16, 16, 1904, 1064], '.party-region': [16, 16, 381, 721], '.side-wrap': [16, 16, 381, 715], '.pill-slot': [573, 16, 1064, 113],
    'app-dungeon-vitals': [573, 16, 847, 113], 'app-dungeon-floor-pill': [857, 33, 1064, 96], '.banner-slot': [391, 121, 1544, 121],
    '.map-slot': [1554, 16, 1904, 224], '.minimap-plate': [1554, 16, 1904, 222], '.minimap-canvas': [1562, 24, 1896, 214],
    '.side-body': [16, 16, 356, 715], '.requests-slot': [1584, 232, 1904, 396], '.tracker': [1584, 232, 1904, 396], '.bar-slot': [477, 843, 1904, 1064],
    '.toolbar': [1722, 843, 1904, 902], '.bottom-bar': [477, 908, 1904, 1064], '.chat-panel': [16, 732, 318, 1064],
};
const HTML = `
    <div class="hud-frame">
        <div class="party-region"><div class="side-wrap"><div class="side-body"><div class="side-panel"><div class="team-scroll"></div></div></div></div></div>
        <div class="pill-slot"><app-dungeon-vitals></app-dungeon-vitals><app-dungeon-floor-pill></app-dungeon-floor-pill></div>
        <div class="banner-slot"></div>
        <div class="map-slot"><app-dungeon-minimap><div class="minimap-plate"><canvas class="minimap-canvas"></canvas></div></app-dungeon-minimap></div>
        <div class="requests-slot"><div class="tracker"><div class="body"></div></div></div>
        <div class="bar-slot"><div class="toolbar"></div><div class="bottom-bar"></div></div>
    </div>`;
const FACTS: HudArrangerFacts = { partyWants: 699, partyFolded: false, smallMap: true, scene: false, moves: null };
const LOW: HudPlace = { x: 'middle', dxEm: 0, y: 'bottom', dyEm: 7 };

describe('HudArranger', () => {
    let host: HTMLElement;
    const prefs = signal<Partial<Record<HudPieceId, HudPiecePrefs>>>({});
    const allowed = signal(true);
    const arranging = signal(false);
    const logPiece = signal<LogPiece | null>(null);
    const el = (selector: string) => document.querySelector<HTMLElement>(selector)!;

    function box(target: Element, [left, top, right, bottom]: readonly [number, number, number, number]): void {
        const size = { width: right - left, height: bottom - top };
        target.getBoundingClientRect = () => DOMRect.fromRect({ x: left, y: top, ...size });
        for (const [name, value] of [['offsetWidth', size.width], ['offsetHeight', size.height], ['clientWidth', size.width]] as const) {
            Object.defineProperty(target, name, { configurable: true, value });
        }
    }

    function arranger(): HudArranger {
        return new HudArranger({ host, settings: { hudPiece: id => prefs()[id] }, allowed, arranging, log: logPiece });
    }

    /** One measure, as the overlay makes it. */
    function measure(on: HudArranger, facts: Partial<HudArrangerFacts> = {}): boolean {
        on.strip();
        return on.draw({ ...FACTS, ...facts });
    }

    /** Where an element was stood, from the screen's corner. */
    function stood(selector: string): { left: number; top: number } {
        const { style } = el(selector);
        expect(style.position, selector).toBe('absolute');
        return { left: Number.parseFloat(style.left) + 16, top: Number.parseFloat(style.top) + 16 };
    }

    /** Every style and mark in the HUD. */
    const written = () =>
        [host, ...Array.from(host.querySelectorAll('*'))].filter(each => each.getAttribute('style') || each.hasAttribute('data-hud-edge') || each.hasAttribute('data-hud-away'));

    beforeEach(() => {
        host = document.createElement('div');
        host.innerHTML = HTML;
        const log = document.createElement('div');
        log.className = 'chat-panel';
        document.body.append(host, log);
        box(host, [0, 0, SCREEN.width, SCREEN.height]);
        for (const [selector, at] of Object.entries(USUAL)) box(el(selector), at);
        prefs.set({});
        allowed.set(true);
        arranging.set(false);
        logPiece.set(null);
    });
    afterEach(() => document.body.replaceChildren());

    it('touches nothing with nothing chosen, nor for a bar made narrow', () => {
        const on = arranger();
        for (const chosen of [{}, { 'move-bar': { widthEm: 20 } }]) {
            prefs.set(chosen);
            expect(on.chosen()).toBe(false);
            expect(measure(on)).toBe(false);
            expect(written()).toEqual([]);
            expect(on.watched()).toEqual([]);
        }
    });

    it('keeps the usual layout on a screen that does not take the player\'s, and has theirs back after', () => {
        prefs.set({ vitals: { place: LOW } });
        allowed.set(false);
        const on = arranger();
        expect(measure(on)).toBe(false);
        expect(written()).toEqual([]);
        allowed.set(true);
        expect(measure(on)).toBe(true);
        allowed.set(false);
        expect(measure(on)).toBe(false);
        expect(written()).toEqual([]);
    });

    it('moves one piece, and holds every other where it was though the grid lost one (trap 3)', () => {
        prefs.set({ minimap: { place: { x: 'left', dxEm: 10.5, y: 'top', dyEm: 6 } } });
        const on = arranger();
        expect(measure(on)).toBe(true);
        expect(stood('.map-slot')).toEqual({ left: 16 + 378, top: 16 + 216 });
        for (const selector of ['app-dungeon-vitals', 'app-dungeon-floor-pill', '.requests-slot', '.party-region']) {
            expect(stood(selector), selector).toEqual({ left: USUAL[selector][0], top: USUAL[selector][1] });
        }
        // The bar was never in anybody's way, and Face rides on it.
        expect(el('.bar-slot').getAttribute('style')).toBeFalsy();
        expect(el('.toolbar').getAttribute('style')).toBeFalsy();
    });

    it('covers the top only with what stands there (trap 1)', () => {
        const on = arranger();
        prefs.set({ floor: { place: { x: 'right', dxEm: 0, y: 'bottom', dyEm: 7 } } });
        measure(on);
        expect(on.topFoot()).toBe(113);
        prefs.set({ vitals: { place: LOW } });
        measure(on);
        // The floor counter alone is over the arena.
        expect(on.topFoot()).toBe(96);
        prefs.set({ vitals: { place: LOW }, floor: { place: { ...LOW, dyEm: 10 } } });
        measure(on);
        expect(on.topFoot()).toBe(0);
    });

    it('leaves a boss\'s cast the top row once the floor counter is low (trap 2)', () => {
        const canvas = { left: 0, width: 1920 };
        expect(measureHudTopBand(canvas)).toHaveLength(1);
        prefs.set({ floor: { place: LOW } });
        measure(arranger());
        expect(measureHudTopBand(canvas)).toEqual([]);
        const pill = { left: 857, top: 33, width: 207, height: 63 };
        expect(measureHudCovers(document)).not.toContainEqual(pill);
        expect(measureHudCovers(document, 'bottom')).toEqual([pill]);
    });

    it('turns what hangs on the party panel round when it stands on the right (trap 4)', () => {
        const on = arranger();
        prefs.set({ floor: { place: { x: 'left', dxEm: 12, y: 'top', dyEm: 6 } } });
        measure(on);
        expect(on.partyRight()).toBe(false);
        expect(host.style.getPropertyValue('--dhud-side-edge')).toBe('393px');
        expect(host.style.getPropertyValue('--dhud-leader-top')).toBe('90px');
        prefs.set({ party: { place: { x: 'right', dxEm: 0, y: 'bottom', dyEm: 7 } } });
        measure(on);
        expect(on.partyRight()).toBe(true);
        expect(host.style.getPropertyValue('--dhud-side-edge')).toBe(`${stood('.party-region').left - 12}px`);
        expect(host.style.getPropertyValue('--dhud-levelup-shift')).toBe('-100%');
        expect(on.footOverLog()).toBe(0);
    });

    it('lets the log grow up to what stands over it, at the height that asks for (trap 4)', () => {
        const on = arranger();
        prefs.set({ floor: { place: { x: 'right', dxEm: 0, y: 'bottom', dyEm: 7 } } });
        measure(on, { partyWants: 900 });
        expect(on.footOverLog()).toBe(916);
        expect(Number.parseFloat(el('.party-region').style.height)).toBeLessThan(732);
    });

    it('stands the party panel by the height it asks for, not by the small cards it fell back to', () => {
        prefs.set({ party: { place: { x: 'right', dxEm: 0, y: 'top', dyEm: 0 } }, minimap: { place: { x: 'left', dxEm: 0, y: 'top', dyEm: 0 } } });
        const on = arranger();
        box(el('.side-wrap'), [16, 16, 381, 544]);
        measure(on);
        expect(Number.parseFloat(el('.party-region').style.height)).toBeCloseTo(699, 0);
        expect(stood('.requests-slot').left).not.toBe(1584);
    });

    it('draws the map at the player\'s width wherever it is, and only the small one (trap 5)', () => {
        const on = arranger();
        prefs.set({ minimap: { widthEm: 500 / 36, place: { x: 'middle', dxEm: 0, y: 'top', dyEm: 5 } } });
        measure(on);
        const canvas = el('.minimap-canvas').style;
        expect(Number.parseFloat(canvas.width)).toBeCloseTo(500 - 16, 0);
        expect(canvas.maxWidth).toBe('none');
        measure(on, { smallMap: false });
        expect(Number.parseFloat(canvas.width)).toBeCloseTo(334, 0);
        // Held to its least and its most.
        for (const [asked, drawn] of [[40, 240], [1000, 600]]) {
            prefs.set({ minimap: { widthEm: asked / 36 } });
            measure(on);
            expect(Number.parseFloat(canvas.width), `${asked}`).toBeCloseTo(drawn - 16, 0);
        }
    });

    it('sizes the requests, and the party panel only while it is open', () => {
        const on = arranger();
        prefs.set({ requests: { widthEm: 260 / 36, heightEm: 100 / 36 }, party: { widthEm: 450 / 36 } });
        measure(on);
        expect(el('.requests-slot').style.width).toBe('260px');
        expect(el('.requests-slot').style.maxHeight).toBe('100px');
        expect(Number.parseFloat(el('.side-body').style.width)).toBeGreaterThan(0);
        measure(on, { partyFolded: true });
        expect(el('.side-body').style.width).toBe('');
        // HP and Belly in the way: no wider than up to there, whatever was chosen.
        box(el('app-dungeon-vitals'), [440, 16, 714, 113]);
        measure(on);
        expect(Number.parseFloat(el('.side-body').style.width)).toBeCloseTo(440 - 10 - 16 - 25, 0);
    });

    it('folds away only what stands in a scene\'s story box, and brings it back', () => {
        Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: SCREEN.width });
        Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: SCREEN.height });
        try {
            prefs.set({ vitals: { place: { x: 'middle', dxEm: 0, y: 'bottom', dyEm: 3 } } });
            const on = arranger();
            box(el('.bottom-bar'), [477, 980, 1904, 1064]);
            measure(on, { scene: true });
            expect(el('app-dungeon-vitals').hasAttribute('data-hud-away')).toBe(true);
            expect(el('app-dungeon-floor-pill').hasAttribute('data-hud-away')).toBe(false);
            // A piece nobody moved stays up, wherever the box reaches.
            box(el('.side-wrap'), [660, 300, 1025, 1000]);
            measure(on, { scene: true });
            expect(el('.party-region').hasAttribute('data-hud-away')).toBe(false);
            box(el('.side-wrap'), USUAL['.side-wrap']);
            expect(measureHudCovers(document, 'bottom')).toEqual([]);
            measure(on);
            expect(el('app-dungeon-vitals').hasAttribute('data-hud-away')).toBe(false);
        } finally {
            Reflect.deleteProperty(document.documentElement, 'clientWidth');
            Reflect.deleteProperty(document.documentElement, 'clientHeight');
        }
    });

    it('takes the bar along the bottom edge with Face on it, once the log is out of the corner', () => {
        const on = arranger();
        prefs.set({ 'move-bar': { place: { x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 } } });
        measure(on);
        expect(on.barShift()).toBe(0);
        el('.chat-panel').remove();
        measure(on);
        expect(on.barShift()).toBe(16 - 477);
        expect(el('.bar-slot').style.translate).toBe('-461px 0');
        expect(el('.toolbar').getAttribute('style')).toBeFalsy();
    });

    it('stands a floor warning under what was put in its place, and never over the leader', () => {
        const on = arranger();
        prefs.set({ requests: { place: { x: 'middle', dxEm: 0, y: 'top', dyEm: 110 / 36 } } });
        measure(on);
        const foot = stood('.requests-slot').top + Number.parseFloat(el('.requests-slot').style.maxHeight);
        expect(stood('.banner-slot').top).toBeCloseTo(foot + 10 <= 276 - 64 ? foot + 10 : 121, 0);
    });

    it('measures for the arrange mode with nothing chosen, and still touches nothing', () => {
        const on = arranger();
        measure(on);
        expect(on.view()).toBeNull();
        arranging.set(true);
        expect(measure(on)).toBe(false);
        expect(written()).toEqual([]);
        expect(on.view()).toMatchObject({ arranged: false, requestsWant: 164, realPx: 1, boxes: { minimap: { left: 1554, top: 16, right: 1904, bottom: 224 } } });
        expect(on.view()!.mapRise).toBeCloseTo(190 / 334, 3);
        expect(on.watched()).toContain(el('.tracker'));
        prefs.set({ minimap: { place: LOW } });
        measure(on);
        expect(on.view()).toMatchObject({ arranged: true });
        allowed.set(false);
        measure(on);
        expect(on.view()).toBeNull();
    });

    it('carries a piece in the hand through a measure, and takes the style off when it is let go', () => {
        const on = arranger();
        arranging.set(true);
        measure(on);
        on.carry('minimap', { dx: -30, dy: 12 });
        expect(el('.map-slot').style.transform).toBe('translate(-30px, 12px)');
        on.strip();
        expect(el('.map-slot').style.transform).toBe('');
        on.draw(FACTS);
        expect(el('.map-slot').style.transform).toBe('translate(-30px, 12px)');
        on.carry('minimap', null);
        expect(el('.map-slot').getAttribute('style')).toBeFalsy();
    });

    const FRAME = { viewport: SCREEN, insets: { left: 0, top: 0, right: 0, bottom: 0 }, emPx: 36, minSize: { width: 162, height: 162 } };
    const wants = (left: number, top: number, right: number, bottom: number): LogPiece => ({
        frame: () => FRAME, wants: () => ({ left, top, right, bottom }), folded: () => false, composing: () => false, opensTo: () => null, onBar: () => null,
    });

    it('stands a log with a place of its own by the rules, after the party and before the requests (rule 6)', () => {
        const on = arranger();
        logPiece.set(wants(700, 620, 1000, 890));
        measure(on);
        expect(on.logStand, 'alone it finds its own room').toBeNull();
        prefs.set({ vitals: { place: { x: 'left', dxEm: 20, y: 'bottom', dyEm: 6 } } });
        measure(on);
        // HP and Belly are first there, so it gives way, and says for which place.
        expect(on.logStand!.wants).toEqual({ left: 700, top: 620, right: 1000, bottom: 890 });
        const { rect } = on.logStand!;
        const vitals = stood('app-dungeon-vitals');
        expect(Math.max(rect.left - vitals.left - 274, vitals.left - rect.right, vitals.top - rect.bottom, rect.top - vitals.top - 97)).toBeGreaterThanOrEqual(9);
        // Clear of every piece, it stands exactly where it was put.
        prefs.set({ vitals: { place: { x: 'right', dxEm: 0, y: 'bottom', dyEm: 10 } } });
        measure(on);
        expect(on.logStand!.rect).toEqual(on.logStand!.wants);
        prefs.set({});
        measure(on);
        expect(on.logStand).toBeNull();
    });

    /** The log in its dock, resting at `rest` and with its chat open at `open`, client px. */
    describe.each([
        ['normal', [16, 710, 318, 1064], [16, 400, 318, 1064]],
        ['1.5 times', [24, 771, 934, 834], [24, 474, 934, 834]],
        ['2 times', [32, 668, 942, 752], [32, 284, 942, 752]],
    ] as const)('opening the chat over the log in its dock, at %s text', (_, rest, open) => {
        const composing = signal(false);
        const column = () => el('.party-region').style;
        const boxes = () => Array.from(host.querySelectorAll<HTMLElement>('[style]'), each => [each.className || each.tagName, each.getAttribute('style')]);
        const chat = (on: boolean) => {
            composing.set(on);
            box(el('.chat-panel'), on ? open : rest);
        };

        beforeEach(() => {
            box(el('.bar-slot'), [16, rest[3] + 10, 1904, 1064]);
            box(el('.bottom-bar'), [16, rest[3] + 10, 1904, 1064]);
            box(el('.toolbar'), [1722, rest[3] - 50, 1904, rest[3]]);
            logPiece.set({ frame: () => FRAME, wants: () => null, folded: () => true, composing, opensTo: () => null, onBar: () => null });
            // Right over the resting log, where the open chat will be.
            prefs.set({ floor: { place: { x: 'left', dxEm: 0, y: 'bottom', dyEm: (1064 - rest[1] + 12) / 36 } } });
            chat(false);
        });

        it('moves no piece, and has every style as it was once it closes', () => {
            const on = arranger();
            expect(measure(on)).toBe(true);
            const before = [stood('app-dungeon-floor-pill'), stood('.requests-slot'), stood('.map-slot'), stood('.party-region'), column().height];
            const styles = boxes();
            chat(true);
            expect(measure(on)).toBe(true);
            expect([stood('app-dungeon-floor-pill'), stood('.requests-slot'), stood('.map-slot'), stood('.party-region'), column().height]).toEqual(before);
            chat(false);
            measure(on);
            expect(boxes()).toEqual(styles);
        });

        it('measures the party panel\'s column as over the resting log', () => {
            const on = arranger();
            measure(on);
            chat(true);
            on.strip();
            expect(column().getPropertyValue('--hud-dock-start-block-size')).toBe(`${1080 - rest[1]}px`);
            on.draw(FACTS);
            chat(false);
            on.strip();
            expect(column().getPropertyValue('--hud-dock-start-block-size')).toBe('');
        });

        it('leaves the usual layout to the open chat, as it always was', () => {
            const on = arranger();
            measure(on);
            chat(true);
            prefs.set({});
            expect(measure(on)).toBe(false);
            expect(written()).toEqual([]);
            expect(on.middle).toBeNull();
        });
    });

    it('never seen at rest, the log under an open chat counts as its two lines', () => {
        const on = arranger();
        arranging.set(true);
        logPiece.set({ frame: () => FRAME, wants: () => null, folded: () => false, composing: () => true, opensTo: () => null, onBar: () => null });
        prefs.set({ vitals: { place: LOW } });
        measure(on);
        expect(on.view()!.boxes.log).toEqual({ left: 16, top: 1064 - 140, right: 318, bottom: 1064 });
    });

    it('measures the log in its corner where it is drawn, with the buttons over its top edge', () => {
        const head = document.createElement('div');
        head.className = 'log-head';
        head.append(document.createElement('button'));
        el('.chat-panel').append(head);
        box(head.firstElementChild!, [288, 718, 317, 746]);
        arranging.set(true);
        logPiece.set({ frame: () => FRAME, wants: () => null, folded: () => false, composing: () => false, opensTo: () => null, onBar: () => null });
        const on = arranger();
        measure(on);
        expect(on.view()!.boxes.log).toEqual({ left: 16, top: 718, right: 318, bottom: 1064 });
        expect(on.view()!.log).toMatchObject({ head: 14, scale: 1, usual: { width: 302, height: 346 }, line: false });
        // Not over the party panel, which ends in reach of them.
        box(el('.side-wrap'), [16, 16, 381, 725]);
        measure(on);
        expect(on.view()!.boxes.log!.top).toBe(725);
        on.carry('log', { dx: 10, dy: -20 });
        expect(el('.chat-panel').style.transform).toBe('translate(10px, -20px)');
        on.carry('log', null);
        expect(el('.chat-panel').getAttribute('style')).toBeFalsy();
    });

    it('measures a log sized on the bar against its usual size there, with what stands out past its end', () => {
        const head = document.createElement('div');
        head.className = 'log-head';
        head.append(document.createElement('button'));
        el('.chat-panel').append(head);
        box(head.firstElementChild!, [330, 740, 370, 780]);
        arranging.set(true);
        const piece = { frame: () => FRAME, wants: () => null, folded: () => false, composing: () => false, opensTo: () => null };
        logPiece.set({ ...piece, onBar: () => ({ least: 200, usual: { width: 604, height: 400 } }) });
        const on = arranger();
        measure(on);
        expect(on.view()!.log).toMatchObject({ onBar: { least: 200, past: 52 }, usual: { width: 604, height: 400 } });
        logPiece.set({ ...piece, onBar: () => null });
        measure(on);
        expect(on.view()!.log!.onBar).toBeNull();
    });

    it('tells the floating panels when a piece moved, once, and keeps what was scrolled', () => {
        let heard = 0;
        const listen = () => heard++;
        window.addEventListener(HUD_OBSTACLES_MOVED, listen);
        try {
            const on = arranger();
            measure(on);
            expect(heard).toBe(0);
            prefs.set({ vitals: { place: LOW } });
            measure(on);
            measure(on);
            expect(heard).toBe(1);
            const list = el('.team-scroll');
            list.scrollTop = 40;
            on.strip();
            list.scrollTop = 0;
            on.draw(FACTS);
            expect(list.scrollTop).toBe(40);
            prefs.set({});
            measure(on);
            expect(heard).toBe(2);
            expect(written()).toEqual([]);
        } finally {
            window.removeEventListener(HUD_OBSTACLES_MOVED, listen);
        }
    });
});
