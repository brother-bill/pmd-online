import { TestBed } from '@angular/core/testing';
import { parseHudPiecePrefs } from './hud-piece-prefs';
import { UiSettingsService } from './ui-settings.service';

const KEY = 'pmd:ui-settings';

/** The dungeon's move bar's width (owner, 2026-12-31), kept per device by piece id. */
describe('HUD piece preferences', () => {
    beforeEach(() => localStorage.removeItem(KEY));
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(KEY);
    });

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
        expect(parseHudPiecePrefs({ 'move-bar': { widthEm: 9, extra: 1 }, minimap: { widthEm: 9 } })).toEqual({ 'move-bar': { widthEm: 9 } });
        const settings = fresh();
        settings.setHudPiece('move-bar', { widthEm: 9 });
        settings.setHudPiece('move-bar', { widthEm: Number.NaN });
        expect(settings.hudPiece('move-bar')).toEqual({ widthEm: 9 });
    });
});
