import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonFloorBannerComponent } from './dungeon-floor-banner.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { BALANCE } from '../../../config/balance.config';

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

const file = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync)!;
const en = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        let value: unknown = en;
        for (const part of key.split('.')) {
            value =
                typeof value === 'object' && value !== null
                    ? (value as Record<string, unknown>)[part]
                    : undefined;
        }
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
});
