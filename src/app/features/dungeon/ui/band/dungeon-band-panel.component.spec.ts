import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { DungeonMinimapComponent } from '../hud/dungeon-minimap.component';
import { DungeonBandPanelComponent } from './dungeon-band-panel.component';

@Component({ selector: 'app-dungeon-minimap', template: '' })
class MinimapStub {
    readonly size = input('');
    readonly secondaryTerrain = input('');
}

describe('DungeonBandPanelComponent', () => {
    const cutsceneActive = signal(false);
    const body = (id: string, side: object) => ({ id, speciesName: id, stats: { hp: 9, maxHp: 19, level: 5 }, isPlayer: false, isAlly: false, ...side });

    const mount = () => {
        cutsceneActive.set(false);
        TestBed.configureTestingModule({
            providers: [
                provideZonelessChangeDetection(),
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: DungeonRunService, useValue: { floorTileset: () => 'tiny-woods' } },
                {
                    provide: DungeonTurnStore,
                    useValue: {
                        dungeonActive: () => true,
                        cutsceneActive,
                        floorNumber: () => 1,
                        requestMapWalk: vi.fn(),
                        inventory: () => [{ itemKey: 'oran_berry', count: 3 }],
                        entities: () => [body('Pikachu', { isPlayer: true }), body('Eevee', { isAlly: true }), body('Rattata', {})],
                    },
                },
            ],
        });
        TestBed.overrideComponent(DungeonBandPanelComponent, {
            remove: { imports: [DungeonMinimapComponent] },
            add: { imports: [MinimapStub] },
        });
        const fixture = TestBed.createComponent(DungeonBandPanelComponent);
        fixture.detectChanges();
        return { fixture, host: fixture.nativeElement as HTMLElement };
    };

    it('opens on the map, and its buttons show the team (never a foe) and the bag', () => {
        const { fixture, host } = mount();
        const [map, team, bag] = [...host.querySelectorAll('button')];
        expect(host.querySelector('app-dungeon-minimap')).not.toBeNull();
        expect(map.getAttribute('aria-pressed')).toBe('true');
        team.click();
        fixture.detectChanges();
        expect([...host.querySelectorAll('.row')].map(row => row.firstElementChild!.textContent)).toEqual(['Pikachu', 'Eevee']);
        bag.click();
        fixture.detectChanges();
        expect(bag.getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelectorAll('.row')).toHaveLength(1);
    });

    it('is away while a scene plays, whose story box stands there', () => {
        const { fixture, host } = mount();
        cutsceneActive.set(true);
        fixture.detectChanges();
        expect(host.querySelector('.band')).toBeNull();
    });
});
