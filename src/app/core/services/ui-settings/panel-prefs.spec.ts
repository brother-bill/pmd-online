import { TestBed } from '@angular/core/testing';
import { parsePanelPrefs } from './panel-prefs';
import { UiSettingsService } from './ui-settings.service';

const KEY = 'pmd:ui-settings';
const LAYOUT = { x: 0.25, y: 0.5, widthEm: 20, heightEm: 8 };

/** The café's order slips' place, size and fold (owner, 2026-12-25), kept per device and per place. */
describe('floating panel preferences', () => {
    beforeEach(() => localStorage.removeItem(KEY));
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(KEY);
    });

    const fresh = () => {
        TestBed.resetTestingModule();
        return TestBed.inject(UiSettingsService);
    };

    it('keeps each place on its own across a reload', () => {
        const settings = fresh();
        settings.setPanelLayout('cafe-upright', LAYOUT);
        settings.setPanelFolded('cafe-sideways', true);
        const after = fresh();
        expect(after.panel('cafe-upright')).toEqual({ layout: LAYOUT });
        expect(after.panel('cafe-sideways')).toEqual({ folded: true });
        expect(after.panel('cafe-rail')).toEqual({});
        expect(after.panelsChosen()).toBe(true);
    });

    it('a fold keeps the layout, and unfolding or a reset leaves nothing stored', () => {
        const settings = fresh();
        settings.setPanelLayout('cafe-rail', LAYOUT);
        settings.setPanelFolded('cafe-rail', true);
        expect(settings.panel('cafe-rail')).toEqual({ layout: LAYOUT, folded: true });
        settings.setPanelFolded('cafe-rail', false);
        expect(settings.panel('cafe-rail')).toEqual({ layout: LAYOUT });
        settings.resetPanels();
        expect(settings.panelsChosen()).toBe(false);
        expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty('panels');
    });

    it('drops what it cannot read', () => {
        expect(parsePanelPrefs('no')).toEqual({});
        expect(
            parsePanelPrefs({
                'cafe-rail': { layout: { x: 'left' }, folded: 'yes' },
                'cafe-upright': { layout: LAYOUT, folded: true, extra: 1 },
                'some-other-panel': { folded: true },
            }),
        ).toEqual({ 'cafe-upright': { layout: LAYOUT, folded: true } });
    });
});
