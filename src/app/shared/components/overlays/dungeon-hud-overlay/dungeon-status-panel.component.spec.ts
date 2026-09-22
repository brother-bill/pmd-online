import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';

/**
 * The HUD's status chips (doc 30 §3.1; was the HUD half of
 * `e2e/tests/status.spec.ts` and `status-badges.spec.ts`). A status on the
 * leader's store snapshot — which `status-engine.spec.ts` proves the engine
 * publishes — becomes a chip that NAMES the status in text, with frame 0 of
 * the same `icon/` strip the over-the-head badge plays beside it as pure
 * decoration (`alt=""`: WCAG 1.4.1 / 4.1.2, never icon-only).
 */

function render(statuses: { type: string; turnsLeft: number }[]) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonStatusPanelComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    floorNumber: signal(1),
                    playerEntity: signal({
                        id: 'player',
                        speciesName: 'Charmander',
                        isPlayer: true,
                        statuses,
                        stats: { hp: 20, maxHp: 20, level: 5 },
                    }),
                    allyEntities: signal([]),
                    currentWeather: signal(null),
                    belly: signal(100),
                    maxBelly: signal(100),
                    bellyPercent: signal(100),
                },
            },
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonStatusPanelComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        chips: () => [...host.querySelectorAll<HTMLElement>('.status-badge')],
    };
}

describe('the HUD status chips (doc 30 §3.1)', () => {
    it('draws no chip for a leader with nothing wrong with it', () => {
        expect(render([]).chips()).toEqual([]);
    });

    it('a poisoned leader gets a Poison chip', () => {
        const [chip, ...rest] = render([{ type: 'poison', turnsLeft: -1 }]).chips();
        expect(rest).toEqual([]);
        expect(chip.textContent?.trim()).toBe('Poison');
    });

    it('a sleeping leader gets a Sleep chip on the badge’s own strip, named in text', () => {
        const [chip] = render([{ type: 'sleep', turnsLeft: 4 }]).chips();
        // The NAME is text — the icon is decoration beside it
        expect(chip.textContent?.trim()).toBe('Sleep');
        const img = chip.querySelector<HTMLImageElement>('.status-icon img')!;
        // Frame 0 of the SAME strip the over-the-head badge plays
        expect(img.getAttribute('src')).toMatch(/\/icon\/Sleep\.None\.png$/);
        expect(img.getAttribute('alt')).toBe('');
    });
});
