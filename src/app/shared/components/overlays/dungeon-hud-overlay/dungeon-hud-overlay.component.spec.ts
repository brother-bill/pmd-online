import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA, ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../config/ui-scale.config';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DungeonHudOverlayComponent } from './dungeon-hud-overlay.component';

/**
 * The dungeon HUD's shell (layout B of #3114, owner 2026-10-29): which
 * region each piece sits in, what folds on a phone, and the chrome partial
 * every panel draws from. The pieces themselves are stubbed (their own
 * specs render them); this is about where they go.
 */
describe('DungeonHudOverlayComponent', () => {
    function setup(phone = false) {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone });
        TestBed.configureTestingModule({ providers: [media.provider()] });
        const store = TestBed.inject(DungeonTurnStore);
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        const host = fixture.nativeElement as HTMLElement;
        const render = () => fixture.detectChanges();
        return { media, store, fixture, host, render };
    }

    /** The tag names directly inside `selector`, in order. */
    function piecesIn(host: HTMLElement, selector: string): string[] {
        const region = host.querySelector(selector);
        return region ? Array.from(region.children, el => el.tagName.toLowerCase()) : [];
    }

    afterEach(() => TestBed.resetTestingModule());

    it('puts each piece in its region while a floor is up', () => {
        const { store, host, render } = setup();
        store.startDungeon();
        render();

        const frame = host.querySelector('.hud-frame');
        expect(frame).not.toBeNull();
        expect(Array.from(frame!.children, el => el.classList[1])).toEqual([
            'leader-region',
            'map-slot',
            'banner-slot',
            'rail-region',
        ]);
        expect(piecesIn(host, '.leader-region')).toEqual(['app-dungeon-status-panel']);
        expect(piecesIn(host, '.map-slot')).toEqual(['app-dungeon-minimap']);
        expect(piecesIn(host, '.banner-slot')).toEqual(['app-dungeon-floor-banner']);
        expect(piecesIn(host, '.rail-region')).toEqual(['app-party-sidebar', 'app-dungeon-mission-tracker']);
        // The ground menu and the damage trace place themselves, outside the frame.
        for (const tag of ['app-dungeon-ground-menu', 'app-dungeon-damage-trace']) {
            expect(host.querySelector(tag)?.parentElement, tag).toBe(host);
        }
    });

    it('renders no region when no floor is up, only the loading title', () => {
        const { host, render } = setup();
        render();

        expect(host.querySelector('.hud-frame')).toBeNull();
        expect(host.querySelectorAll('.hud-region')).toHaveLength(0);
        for (const tag of ['app-dungeon-status-panel', 'app-dungeon-minimap', 'app-party-sidebar']) {
            expect(host.querySelector(tag), tag).toBeNull();
        }
        expect(host.querySelector('app-dungeon-floor-card')).not.toBeNull();
    });

    it('folds the leader, the map and the rail with hudFolded, never the banner', () => {
        const { store, host, render } = setup(true);
        store.startDungeon();
        render();
        const folded = () =>
            ['.leader-region', '.map-slot', '.rail-region', '.banner-slot'].map(sel =>
                host.querySelector(sel)!.classList.contains('folded'),
            );
        expect(folded()).toEqual([false, false, false, false]);

        store.setCutsceneActive(true);
        render();
        expect(folded()).toEqual([true, true, true, false]);

        store.setCutsceneActive(false);
        render();
        expect(folded()).toEqual([false, false, false, false]);
    });

    it('does not fold off a phone, scene or not', () => {
        const { store, host, render } = setup(false);
        store.startDungeon();
        store.setCutsceneActive(true);
        render();
        expect(host.querySelectorAll('.hud-region.folded')).toHaveLength(0);
    });

    it('marks the frame .phone for the children to compact on, and follows the screen', () => {
        const { media, store, host, render } = setup(true);
        store.startDungeon();
        render();
        const frame = () => host.querySelector('.hud-frame')!;
        expect(frame().classList.contains('phone')).toBe(true);

        media.set(UI_PHONE_LAYOUT_QUERY, false);
        render();
        expect(frame().classList.contains('phone')).toBe(false);
    });

    it('keeps the frame above the HUD dock and bounds the rail to it', () => {
        const { store, render } = setup();
        store.startDungeon();
        render();
        const css = sheetsContaining('.hud-frame');
        const rule = (selector: RegExp) => new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

        // The dock's reach is screen px on #game-container; over --ui-scale it is design px.
        const frame = rule(/\.hud-frame\[[^\]]+\]/);
        expect(frame).toMatch(
            /bottom:\s*calc\(16px \+ (?:calc\()?var\(--hud-dock-block-size, 0px\) \/ var\(--ui-scale, 1\)/,
        );
        const rail = rule(/\.rail-region\[[^\]]+\]/);
        expect(rail).toMatch(/max-height:\s*100%/);
        expect(rail).toMatch(/overflow:\s*hidden/);
        // Held sideways on a touch screen the dock is top-right: the rail starts under it.
        expect(css).toMatch(
            /@media \(hover: ?none\) and \(pointer: ?coarse\) and \(orientation: ?landscape\)\s*\{[^@]*\.rail-region\[[^\]]+\]\s*\{[^}]*margin-top:\s*calc\((?:calc\()?var\(--hud-dock-block-size/,
        );
    });
});

/** Every stylesheet Angular has put in the document that mentions `marker`. */
function sheetsContaining(marker: string): string {
    return Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes(marker))
        .join('\n');
}

/**
 * Every mixin in _dungeon-hud-chrome.scss, taken the way a HUD component
 * takes it: a relative @use from inline styles, through the app's own SCSS
 * pipeline. Unencapsulated so the selectors come out as written.
 */
@Component({
    selector: 'app-dhud-chrome-probe',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            .dhud-probe-panel {
                @include chrome.panel-frame;
            }

            .dhud-probe-plate {
                @include chrome.panel-frame(plate);
            }

            .dhud-probe-header {
                @include chrome.header-strip(20px, left);
            }

            .dhud-probe-track {
                @include chrome.bar-track(5px);
            }

            .dhud-probe-fill {
                @include chrome.bar-fill;
            }

            .dhud-probe-fill.warn {
                @include chrome.bar-tone(warn);
            }

            .dhud-probe-fill.low {
                @include chrome.bar-tone(low);
            }

            .dhud-probe-fill.belly {
                @include chrome.bar-tone(belly);
            }

            .dhud-probe-chip {
                @include chrome.condition-chip;
            }
        `,
    ],
})
class ChromeProbeComponent {}

describe('_dungeon-hud-chrome.scss', () => {
    afterEach(() => TestBed.resetTestingModule());

    function emitted(): (selector: string) => string {
        const fixture = TestBed.createComponent(ChromeProbeComponent);
        fixture.detectChanges();
        const css = sheetsContaining('.dhud-probe-panel');
        return selector => {
            const escaped = selector.replace(/[.]/g, '\\.');
            const body = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
            expect(body, `${selector} was emitted`).toBeDefined();
            return body!;
        };
    }

    it('frames a panel from the tokens, and the plate is the lighter fill', () => {
        const rule = emitted();
        const panel = rule('.dhud-probe-panel');
        expect(panel).toMatch(/background:\s*var\(--dhud-panel-bg\)/);
        expect(panel).toMatch(/border:\s*2px solid var\(--dhud-frame\)/);
        expect(panel).toMatch(/border-radius:\s*6px/);
        expect(panel).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-text\)/);
        expect(rule('.dhud-probe-plate')).toMatch(/background:\s*var\(--dhud-plate-bg\)/);
    });

    it('draws a header strip in the header tokens, its font on --ui-font-scale with a unitless line-height', () => {
        const header = emitted()('.dhud-probe-header');
        expect(header).toMatch(/background:\s*var\(--dhud-header-bg\)/);
        expect(header).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-header-text\)/);
        expect(header).toMatch(/font-size:\s*calc\(20px \* var\(--ui-font-scale, 1\)\)/);
        expect(header).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
        // `left`: the strip's first cell, so only its left corners round.
        expect(header).toMatch(/border-radius:\s*4px 0 0 4px/);
    });

    it('draws a track and a fill in every tone from the tokens', () => {
        const rule = emitted();
        const track = rule('.dhud-probe-track');
        expect(track).toMatch(/background:\s*var\(--dhud-track\)/);
        expect(track).toMatch(/border:\s*1px solid var\(--dhud-track-edge\)/);
        expect(track).toMatch(/height:\s*calc\(5px \* var\(--ui-font-scale, 1\)\)/);
        expect(rule('.dhud-probe-fill')).toMatch(/background:\s*var\(--dhud-hp-ok\)/);
        expect(rule('.dhud-probe-fill.warn')).toMatch(/background:\s*var\(--dhud-hp-warn\)/);
        expect(rule('.dhud-probe-fill.low')).toMatch(/background:\s*var\(--dhud-hp-low\)/);
        expect(rule('.dhud-probe-fill.belly')).toMatch(/background:\s*var\(--dhud-belly\)/);
    });

    it('draws a condition chip in the chip tokens', () => {
        const chip = emitted()('.dhud-probe-chip');
        expect(chip).toMatch(/background:\s*var\(--dhud-chip-bg\)/);
        expect(chip).toMatch(/border:\s*1px solid var\(--dhud-chip-edge\)/);
        expect(chip).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-chip-text\)/);
        expect(chip).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
    });

    it('paints no colour of its own: every fill and text colour is a token', () => {
        const rule = emitted();
        for (const selector of [
            '.dhud-probe-panel',
            '.dhud-probe-plate',
            '.dhud-probe-header',
            '.dhud-probe-track',
            '.dhud-probe-fill',
            '.dhud-probe-chip',
        ]) {
            for (const [, property, value] of rule(selector).matchAll(/(?:^|[;\s])(background|color|border):\s*([^;]+)/g)) {
                expect(value, `${selector} ${property}`).toMatch(/var\(--dhud-[a-z-]+\)/);
            }
        }
    });
});
