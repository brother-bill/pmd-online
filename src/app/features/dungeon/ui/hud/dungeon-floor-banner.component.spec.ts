import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonFloorBannerComponent } from './dungeon-floor-banner.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { BALANCE } from '../../../../shared/config/balance.config';
import { enNode } from '../../../../../testing/en-pack';

/**
 * The floor's clock, said out loud across the top of the HUD (doc 30 §1.3).
 *
 * The engine half — which turn raises which warning key, and that the store's
 * `showFloorBanner` is what it calls — is `floor-turn-limit.spec.ts`. This is
 * the half the message log cannot stand in for, and it used to be asserted
 * only by `e2e/tests/floor-turn-limit.spec.ts` against a real floor: the key
 * the store holds becomes a visible, POLITE live region in the player's
 * language. Translated through the real en pack, so "It's getting windy…" is
 * what is checked, not a key echoed back.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const LAST_WARNING = BALANCE.floorWindWarnings[BALANCE.floorWindWarnings.length - 1];

function render() {
    TestBed.configureTestingModule({
        imports: [DungeonFloorBannerComponent],
        providers: [{ provide: TranslationService, useValue: translations }],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const fixture = TestBed.createComponent(DungeonFloorBannerComponent);
    fixture.detectChanges();
    const banner = () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="status"]');
    return { store, fixture, banner };
}

describe('the floor banner (doc 30 §1.3)', () => {
    afterEach(() => vi.useRealTimers());

    it('holds nothing until the floor has something to say', () => {
        const { banner } = render();
        expect(banner()).toBeNull();
    });

    it('puts the last wind warning up as a polite status, in words', () => {
        const { store, fixture, banner } = render();
        store.showFloorBanner(LAST_WARNING.key);
        fixture.detectChanges();

        expect(banner()).not.toBeNull();
        expect(banner()!.textContent?.trim()).toBe("It's getting windy…");
        // A named countdown: the region says what it is on arrival.
        expect(banner()!.getAttribute('aria-label')).toBe('Floor warning');
    });

    it('says the eject in words too — the same key the log carries', () => {
        // `applyWindEject` raises 'story.dungeon.wind.blew-out' through the
        // one announce path (log line + banner); floor-turn-limit.spec.ts
        // pins that the engine does, this pins what the player reads.
        const { store, fixture, banner } = render();
        store.showFloorBanner('story.dungeon.wind.blew-out');
        fixture.detectChanges();
        expect(banner()!.textContent?.trim()).toBe('The wind blew you out of the dungeon!');
    });

    it('says who keeps the stairs shut, in the log\'s own words (doc 103 §7)', () => {
        const { store, fixture, banner } = render();
        store.showFloorBanner('dungeon.log.stairs.shut', { name: 'Dwebble' });
        fixture.detectChanges();
        expect(banner()!.textContent?.trim()).toBe('The stairs are shut until Dwebble is beaten.');
        expect(banner()!.getAttribute('aria-label')).toBeNull();
    });

    it('lets the line go again once its hold is up', () => {
        vi.useFakeTimers();
        const { store, fixture, banner } = render();
        store.showFloorBanner(LAST_WARNING.key);
        fixture.detectChanges();
        expect(banner()).not.toBeNull();

        vi.advanceTimersByTime(BALANCE.floorWindBannerMs);
        fixture.detectChanges();
        expect(banner()).toBeNull();
    });

    it('holds a long line for as long as it asks', () => {
        vi.useFakeTimers();
        const { store, fixture, banner } = render();
        store.showFloorBanner('story.register.run.pit-registers', { interval: 100, name: 'Nihilego', floor: 100 }, BALANCE.floorLongBannerMs);
        fixture.detectChanges();
        vi.advanceTimersByTime(BALANCE.floorLongBannerMs - 1);
        fixture.detectChanges();
        expect(banner()!.textContent).toContain('The next is Nihilego, on floor 100.');
        vi.advanceTimersByTime(1);
        fixture.detectChanges();
        expect(banner()).toBeNull();
    });

    it('closes on the next press anywhere, and never takes the press itself (owner, dec7 review)', () => {
        const { store, fixture, banner } = render();
        store.showFloorBanner('story.dungeon.specs.zoom-locked');
        fixture.detectChanges();
        expect(banner()).not.toBeNull();
        // Click-through: the banner is never the target of a tap on the field.
        expect(ruleFor(/\[_nghost-[^\]]+\]/)).toMatch(/pointer-events:\s*none/);

        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        fixture.detectChanges();
        expect(banner()).toBeNull();

        // …and a banner raised after that press shows as usual.
        store.showFloorBanner('story.dungeon.specs.zoom-locked');
        fixture.detectChanges();
        expect(banner()).not.toBeNull();
    });

    it('stops listening for presses once it is gone', () => {
        const { fixture } = render();
        const remove = vi.spyOn(document, 'removeEventListener');
        fixture.destroy();
        expect(remove).toHaveBeenCalledWith('pointerdown', expect.any(Function), { capture: true });
    });

    it('is a panel of the HUD family, in the floor plate\'s gold, never a literal colour', () => {
        const { store, fixture } = render();
        store.showFloorBanner(LAST_WARNING.key);
        fixture.detectChanges();

        const panel = ruleFor(/\.floor-banner\[[^\]]+\]/);
        // chrome.panel-frame, then the banner's own text colour over it.
        expect(panel).toMatch(/background:\s*var\(--dhud-panel-bg\)/);
        expect(panel).toMatch(/border:\s*1px solid var\(--dhud-frame-soft\)/);
        expect(panel).toMatch(/border-radius:\s*12px/);
        expect(panel).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-header-text\)/);
        expect(panel).toMatch(/font-size:\s*calc\(18px \* var\(--ui-font-scale, 1\)\)/);
        expect(panel).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
        // It wraps inside its slot rather than outgrowing it toward the rail.
        expect(panel).toMatch(/max-width:\s*min\(100%, 720px\)/);
        // The old black panel and its shadow are gone.
        expect(panel).not.toMatch(/--hud-panel-|text-shadow/);
        for (const [, property, value] of panel.matchAll(/(?:^|[;\s])(background|color|border):\s*([^;]+)/g)) {
            expect(value, property).toMatch(/var\(--dhud-[a-z-]+\)/);
        }
    });
});

/** The body of the first emitted rule whose selector matches `selector`. */
function ruleFor(selector: RegExp): string {
    const css = Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes('.floor-banner'))
        .join('\n');
    const body = new RegExp(`(?:^|[}\\s])${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    expect(body, `${selector} was emitted`).toBeDefined();
    return body!;
}
