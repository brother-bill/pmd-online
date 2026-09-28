import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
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

interface RenderStats {
    hp: number;
    maxHp: number;
    level: number;
    levelCap?: number;
}

function render(
    statuses: { type: string; turnsLeft: number }[],
    stats: RenderStats = { hp: 20, maxHp: 20, level: 5 },
    allies: { id: string; speciesName: string; stats: RenderStats }[] = [],
) {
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
                        stats,
                    }),
                    allyEntities: signal(allies),
                    currentWeather: signal(null),
                    belly: signal(100),
                    maxBelly: signal(100),
                    bellyPercent: signal(100),
                },
            },
            {
                // The pack's own English, so the assertions read like the HUD
                provide: TranslationService,
                useValue: {
                    instant: (key: string) => (key === 'dungeon.hud.level_capped' ? 'Capped' : key),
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
        capTags: () => [...host.querySelectorAll<HTMLElement>('.cap-tag')],
        names: () => [...host.querySelectorAll<HTMLElement>('.species-name')],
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

describe('the HUD level of a first-clear-capped body (doc 02 §3.1)', () => {
    it('shows the capped level and SAYS it is capped, in words', () => {
        const hud = render([], { hp: 50, maxHp: 50, level: 20, levelCap: 20 });
        const [leader] = hud.names();

        expect(leader.textContent).toContain('Lv 20');
        expect(hud.capTags().map(tag => tag.textContent?.trim())).toEqual(['Capped']);
    });

    it('tags a capped ally and leaves an uncapped one alone', () => {
        const hud = render([], { hp: 20, maxHp: 20, level: 5 }, [
            { id: 'a1', speciesName: 'Pikachu', stats: { hp: 40, maxHp: 40, level: 20, levelCap: 20 } },
            { id: 'a2', speciesName: 'Bulbasaur', stats: { hp: 30, maxHp: 30, level: 12 } },
        ]);
        const [, pikachu, bulbasaur] = hud.names();

        expect(pikachu.textContent).toContain('Lv 20');
        expect(pikachu.querySelector('.cap-tag')?.textContent?.trim()).toBe('Capped');
        expect(bulbasaur.querySelector('.cap-tag')).toBeNull();
        expect(hud.capTags()).toHaveLength(1);
    });

    it('draws no tag on an uncapped leader', () => {
        expect(render([]).capTags()).toEqual([]);
    });
});
