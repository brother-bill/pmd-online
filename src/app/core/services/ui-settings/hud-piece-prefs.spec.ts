import { TestBed } from '@angular/core/testing';
import { type HudPlace, parseHudPiecePrefs } from './hud-piece-prefs';
import { UiSettingsService } from './ui-settings.service';

const KEY = 'pmd:ui-settings';
const PIECES = 'pmd:hud-pieces';
const CORNER: HudPlace = { x: 'right', dxEm: 1.5, y: 'bottom', dyEm: 0 };

/** The dungeon HUD's pieces as the player sized and placed them (owner, 2026-12-31; doc 116), kept per device by piece id. */
describe('HUD piece preferences', () => {
    afterEach(() => TestBed.resetTestingModule());

    const fresh = () => {
        TestBed.resetTestingModule();
        return TestBed.inject(UiSettingsService);
    };

    it('keeps a width across a reload, and a reset leaves nothing stored', () => {
        fresh().setHudPiece('move-bar', { widthEm: 12.5 });
        const after = fresh();
        expect(after.hudPiece('move-bar')).toEqual({ widthEm: 12.5 });
        after.resetHudPiece('move-bar');
        expect(after.hudPiece('move-bar')).toBeUndefined();
        expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty('hudPieces');
    });

    it('drops what it cannot read, and writes nothing broken', () => {
        expect(parseHudPiecePrefs('no')).toEqual({});
        for (const widthEm of ['12', 0, -3, Number.NaN, Infinity, 5000, null]) {
            expect(parseHudPiecePrefs({ 'move-bar': { widthEm } }), String(widthEm)).toEqual({});
        }
        expect(parseHudPiecePrefs({ 'move-bar': { widthEm: 9, extra: 1 }, teapot: { widthEm: 9 } })).toEqual({ 'move-bar': { widthEm: 9 } });
        const settings = fresh();
        settings.setHudPiece('move-bar', { widthEm: 9 });
        settings.setHudPiece('move-bar', { widthEm: Number.NaN });
        expect(settings.hudPiece('move-bar')).toEqual({ widthEm: 9 });
    });

    it('keeps a place and a size for every piece, and drops a place that cannot be one', () => {
        const settings = fresh();
        settings.setHudPiece('minimap', { widthEm: 12, place: CORNER });
        settings.setHudPiece('requests', { heightEm: 6 });
        const after = fresh();
        expect(after.hudPiece('minimap')).toEqual({ widthEm: 12, place: CORNER });
        expect(after.hudPiece('requests')).toEqual({ heightEm: 6 });
        for (const broken of [{ x: 'center' }, { y: 'middle' }, { dxEm: -1 }, { dyEm: '2' }, { dxEm: Number.NaN }, { dyEm: 5000 }]) {
            const place = { ...CORNER, ...broken } as HudPlace;
            expect(parseHudPiecePrefs({ minimap: { widthEm: 9, place } }), JSON.stringify(broken)).toEqual({ minimap: { widthEm: 9 } });
            after.setHudPiece('minimap', { widthEm: 3, place });
            expect(after.hudPiece('minimap'), 'the whole change is ignored').toEqual({ widthEm: 12, place: CORNER });
        }
        expect(parseHudPiecePrefs({ floor: { place: { ...CORNER, x: 'middle' } } }).floor?.place?.dxEm).toBe(0);
    });

    it('changes one thing of a piece and leaves the rest of it', () => {
        const settings = fresh();
        settings.setHudPiece('move-bar', { place: CORNER });
        settings.setHudPiece('move-bar', { widthEm: 9 });
        expect(settings.hudPiece('move-bar')).toEqual({ widthEm: 9, place: CORNER });
        settings.setHudPiece('move-bar', { widthEm: undefined });
        expect(settings.hudPiece('move-bar')).toEqual({ place: CORNER });
        settings.setHudPiece('move-bar', { place: undefined });
        expect(settings.hudPiece('move-bar')).toBeUndefined();
    });

    it('takes over the bar\'s width a build before this one stored', () => {
        localStorage.setItem(KEY, JSON.stringify({ v: 1, scale: 1, hudPieces: { 'move-bar': { widthEm: 9 } } }));
        const settings = fresh();
        expect(settings.hudPiece('move-bar')).toEqual({ widthEm: 9 });
        settings.setHudPiece('minimap', { place: CORNER });
        expect(fresh().hudPiece('move-bar')).toEqual({ widthEm: 9 });
    });

    it('keeps the places when a tab from before the update saves a setting (doc 116, trap 6)', () => {
        fresh().setHudPiece('minimap', { place: CORNER });
        // That tab writes the whole blob, with the one piece and field it knows.
        const older = JSON.stringify({ v: 1, scale: 0.75, hudPieces: { 'move-bar': { widthEm: 9 } } });
        localStorage.setItem(KEY, older);
        expect(fresh().hudPiece('minimap')).toEqual({ place: CORNER });
        // And what was reset does not come back from it.
        fresh().resetHudPiece('minimap');
        localStorage.setItem(KEY, older);
        expect(JSON.parse(localStorage.getItem(PIECES)!)).toEqual({});
        expect(fresh().hudPiece('move-bar')).toBeUndefined();
    });

    it('two tabs of this build keep each other\'s pieces', () => {
        const first = fresh();
        const second = fresh();
        first.setHudPiece('minimap', { place: CORNER });
        second.setHudPiece('requests', { widthEm: 9 });
        second.setScale(0.75);
        const after = fresh();
        expect([after.hudPiece('minimap'), after.hudPiece('requests')]).toEqual([{ place: CORNER }, { widthEm: 9 }]);
    });

    it('keeps an arrangement for larger text apart, empty at first, and one width of the moves bar for both (doc 116 §5)', () => {
        const settings = fresh();
        settings.setHudPiece('minimap', { place: CORNER });
        settings.setHudPiece('move-bar', { widthEm: 9, place: CORNER });
        settings.setScale(1.25);
        expect(settings.hudPieces()).toEqual({ 'move-bar': { widthEm: 9 } });
        settings.setHudPiece('requests', { widthEm: 8 });
        settings.setHudPiece('move-bar', { widthEm: 12, place: { ...CORNER, x: 'left' } });
        const large = { requests: { widthEm: 8 }, 'move-bar': { widthEm: 12, place: { ...CORNER, x: 'left' } } };
        expect(settings.hudPieces()).toEqual(large);

        const after = fresh();
        expect(after.hudPieces()).toEqual(large);
        after.setScale(0.75);
        expect(after.hudPieces()).toEqual({ minimap: { place: CORNER }, 'move-bar': { widthEm: 12, place: CORNER } });
        // A reset of one leaves the other, but for that width.
        after.setScale(2);
        after.setHudPieces({});
        expect(after.hudPieces()).toEqual({});
        after.setScale(1);
        expect(fresh().hudPieces()).toEqual({ minimap: { place: CORNER }, 'move-bar': { place: CORNER } });
    });

    it('puts the chat and every piece back at every text size, and takes that back (doc 116 §7)', () => {
        const chat = { x: 0.2, y: 0.4, widthEm: 12, heightEm: 9 };
        let settings = fresh();
        expect(settings.hudLayoutChosen()).toBe(false);
        settings.setHudPiece('minimap', { place: CORNER });
        settings.setScale(1.5);
        settings.setHudPiece('party', { widthEm: 9 });
        settings.setChatLayout(chat);
        settings.setScale(1);

        const was = settings.resetHudLayout();
        settings = fresh();
        expect([settings.hudLayoutChosen(), settings.hudPieces(), settings.chatLayout()]).toEqual([false, {}, undefined]);
        settings.setScale(1.5);
        expect(settings.hudPieces()).toEqual({});

        settings.restoreHudLayout(was);
        settings = fresh();
        expect([settings.hudLayoutChosen(), settings.chatLayout(), settings.hudPieces()]).toEqual([true, chat, { party: { widthEm: 9 } }]);
        settings.setScale(1);
        expect(settings.hudPieces()).toEqual({ minimap: { place: CORNER } });
    });

    it('keeps what is hidden for every text size, each by its one choice, and never HP and Belly (doc 116 §10)', () => {
        let settings = fresh();
        settings.setHudPiece('party', { place: CORNER });
        settings.setScale(1.5);
        for (const id of ['party', 'move-bar', 'minimap', 'log'] as const) settings.setHudHidden(id, true);
        settings = fresh();
        expect(settings.hudPieces()).toEqual({ party: { hidden: true }, 'move-bar': { hidden: true } });
        expect([settings.dungeonHudPrefs(false).minimap, settings.chatUi()], 'M\'s and Settings\' own').toEqual(['hidden', 'hide']);
        settings.setScale(1);
        expect(settings.hudPieces()).toEqual({ party: { place: CORNER, hidden: true }, 'move-bar': { hidden: true } });
        settings.setHudHidden('vitals', true);
        expect(settings.hudHidden('vitals')).toBe(false);

        const was = settings.resetHudLayout();
        const hidden = () => (['party', 'move-bar', 'minimap', 'log'] as const).map(id => settings.hudHidden(id));
        expect([hidden(), settings.hudLayoutChosen()]).toEqual([[false, false, false, false], false]);
        settings.restoreHudLayout(was);
        settings = fresh();
        expect([hidden(), settings.hudLayoutChosen()]).toEqual([[true, true, true, true], true]);

        // Shown at the other size, its place at this one stays.
        settings.setScale(1.5);
        settings.setHudHidden('party', false);
        settings.setScale(1);
        expect(settings.hudPieces()).toEqual({ party: { place: CORNER }, 'move-bar': { hidden: true } });
    });

    it('starts from the usual HUD when what is stored is broken', () => {
        localStorage.setItem(PIECES, '{no');
        expect(fresh().hudPiece('move-bar')).toBeUndefined();
    });
});
