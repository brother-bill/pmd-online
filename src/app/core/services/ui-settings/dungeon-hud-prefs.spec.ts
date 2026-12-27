import { TestBed } from '@angular/core/testing';
import {
    defaultDungeonHudPrefs,
    nextMinimapSize,
    parseDungeonHudPrefs,
    parseSnugHudFolds,
    resolveDungeonHudPrefs,
} from './dungeon-hud-prefs';
import { UiSettingsService } from './ui-settings.service';

const STORAGE_KEY = 'pmd:ui-settings';

/** A fresh injector reads localStorage in its constructor, like a page load. */
function freshService(): UiSettingsService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(UiSettingsService);
}

function stored(): Record<string, unknown> {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
}

describe('dungeon HUD prefs (doc 69 §3.1)', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => localStorage.removeItem(STORAGE_KEY));

    describe('pure helpers', () => {
        it('defaults to everything expanded and a small minimap', () => {
            expect(defaultDungeonHudPrefs(false)).toEqual({
                partyCards: 'expanded',
                log: 'expanded',
                requests: 'expanded',
                slimBar: 'collapsed',
                quickItems: 'expanded',
                minimap: 'small',
            });
        });

        it('folds the party cards and the log on a phone', () => {
            expect(defaultDungeonHudPrefs(true)).toEqual({
                partyCards: 'collapsed',
                log: 'collapsed',
                requests: 'expanded',
                slimBar: 'collapsed',
                quickItems: 'expanded',
                minimap: 'small',
            });
        });

        it('lays the choices over the layout default', () => {
            expect(resolveDungeonHudPrefs({ log: 'expanded' }, true).log).toBe('expanded');
            expect(resolveDungeonHudPrefs({ log: 'expanded' }, true).partyCards).toBe('collapsed');
        });

        it('cycles the minimap small, large, hidden, small', () => {
            expect(nextMinimapSize('small')).toBe('large');
            expect(nextMinimapSize('large')).toBe('hidden');
            expect(nextMinimapSize('hidden')).toBe('small');
        });

        it('keeps only known keys with known values from storage', () => {
            expect(
                parseDungeonHudPrefs({ log: 'collapsed', minimap: 'huge', requests: 3, extra: 'x' }),
            ).toEqual({ log: 'collapsed' });
            expect(parseDungeonHudPrefs(null)).toEqual({});
            expect(parseDungeonHudPrefs(['log'])).toEqual({});
            expect(parseDungeonHudPrefs('collapsed')).toEqual({});
        });
    });

    describe('a HUD short of room (#7763)', () => {
        it('starts folded, keeps the map size, and leaves the roomy HUD alone', () => {
            const service = freshService();
            service.cycleMinimapSize(false);
            expect(service.dungeonHudPrefs(false, true)).toMatchObject({
                partyCards: 'collapsed',
                log: 'collapsed',
                requests: 'collapsed',
                minimap: 'large',
            });
            expect(service.dungeonHudPrefs(false).partyCards).toBe('expanded');
        });

        it('remembers what the player opened there, apart from the roomy HUD', () => {
            const service = freshService();
            service.toggleDungeonHudFold('partyCards', false, true);
            service.toggleDungeonHudFold('log', false);
            const reloaded = freshService();
            expect(reloaded.dungeonHudPrefs(false, true)).toMatchObject({ partyCards: 'expanded', log: 'collapsed' });
            expect(reloaded.dungeonHudPrefs(false)).toMatchObject({ partyCards: 'expanded', log: 'collapsed' });
            reloaded.toggleDungeonHudFold('partyCards', false, true);
            expect(reloaded.dungeonHudPrefs(false).partyCards).toBe('expanded');
            expect(stored()['dungeonHud']).toEqual({ log: 'collapsed' });
        });

        it('keeps only known folds from storage', () => {
            expect(parseSnugHudFolds({ log: 'expanded', minimap: 'large', requests: 1 })).toEqual({ log: 'expanded' });
        });
    });

    describe('UiSettingsService', () => {
        it('stores nothing for the HUD until the player chooses', () => {
            const service = freshService();
            service.setScale(1.25);
            expect(stored()['dungeonHud']).toBeUndefined();
            expect(service.dungeonHudPrefs(false)).toEqual(defaultDungeonHudPrefs(false));
        });

        it('folds a panel and survives a reload', () => {
            freshService().toggleDungeonHudFold('requests', false);
            const reloaded = freshService();
            expect(reloaded.dungeonHudPrefs(false).requests).toBe('collapsed');
            expect(stored()['dungeonHud']).toEqual({ requests: 'collapsed' });
        });

        it('unfolds from the phone default and keeps that on a phone', () => {
            const service = freshService();
            service.toggleDungeonHudFold('log', true);
            expect(freshService().dungeonHudPrefs(true).log).toBe('expanded');
            // Untouched fields keep following the layout.
            expect(freshService().dungeonHudPrefs(true).partyCards).toBe('collapsed');
            expect(freshService().dungeonHudPrefs(false).partyCards).toBe('expanded');
        });

        it('cycles the minimap and persists each step', () => {
            const service = freshService();
            expect(service.cycleMinimapSize(false)).toBe('large');
            expect(freshService().dungeonHudPrefs(false).minimap).toBe('large');
            expect(freshService().cycleMinimapSize(false)).toBe('hidden');
            expect(freshService().cycleMinimapSize(false)).toBe('small');
        });

        it('refuses a value outside the type', () => {
            const service = freshService();
            service.setDungeonHud('minimap', 'giant' as never);
            expect(service.dungeonHudChosen()).toEqual({});
        });

        it('drops a corrupt stored HUD blob and keeps the rest of the settings', () => {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, scale: 1.5, dungeonHud: 'nope' }));
            const service = freshService();
            expect(service.scale()).toBe(1.5);
            expect(service.dungeonHudPrefs(false)).toEqual(defaultDungeonHudPrefs(false));
        });

        it('keeps defaults when storage is not JSON', () => {
            localStorage.setItem(STORAGE_KEY, '{not json');
            expect(freshService().dungeonHudPrefs(true)).toEqual(defaultDungeonHudPrefs(true));
        });

        it('exposes the choices as a signal for computed reads', () => {
            const service = freshService();
            service.setDungeonHud('partyCards', 'collapsed');
            expect(service.dungeonHudChosen()).toEqual({ partyCards: 'collapsed' });
        });
    });

    it('keeps the slim row put away until the player asks for it, and remembers that on this device (owner 2026-12-23)', () => {
        const service = freshService();
        expect(service.dungeonHudPrefs(true).slimBar).toBe('collapsed');
        service.setDungeonHud('slimBar', 'expanded');
        expect(stored()['dungeonHud']).toEqual({ slimBar: 'expanded' });
        expect(freshService().dungeonHudPrefs(true).slimBar).toBe('expanded');
    });

    it('a situation\'s default sits over the layout\'s and under the player\'s choice, and is never stored', () => {
        const service = freshService();
        service.setSituationalDungeonHud({ log: 'expanded' });
        expect(service.dungeonHudPrefs(true).log).toBe('expanded');
        expect(stored()['dungeonHud']).toBeUndefined();
        // The first press folds what is showing, not what the layout would have shown
        service.toggleDungeonHudFold('log', true);
        expect(service.dungeonHudPrefs(true).log).toBe('collapsed');
        service.setSituationalDungeonHud({});
        expect(service.dungeonHudPrefs(true).log).toBe('collapsed');
    });
});
