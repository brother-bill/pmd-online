import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';

function render(itemKey: string, onCarpet = false) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                inventory: signal([{ itemKey, count: 2 }]), playerEntity: signal(null),
                allyEntities: signal([]), isPlayerTurn: () => true, moveWheelOpen: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(onCarpet), shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
            } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    function key(key: string) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
    }
    function click(label: string) {
        const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
        const button = buttons.find(b => b.textContent?.trim().startsWith(label));
        expect(button).toBeDefined();
        button!.click();
        fixture.detectChanges();
    }
    key('Tab');
    click('Items');
    key('Enter');
    return { fixture, key, click, pad, submitAction,
        labels: () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.menu-item')]
            .map(b => b.textContent?.trim()),
    };
}

describe('ground item actions', () => {
    for (const itemKey of ['gravelerock', 'iron_thorn', 'silver_spike']) {
        it(`${itemKey} omits Use and keyboard selection reaches Throw`, () => {
            const view = render(itemKey);
            expect(view.labels()).toEqual(['Give', 'Throw']);
            view.key('ArrowDown');
            view.key('Enter');
            expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey });
        });
    }

    it('gamepad wraps over the visible actions and can sell on the shop carpet', () => {
        const view = render('gravelerock', true);
        expect(view.labels()).toEqual(['Give', 'Throw', 'Sell']);
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuUp' });
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuConfirm' });
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'sellItem', itemKey: 'gravelerock' });
    });

    it('pointer activation throws the selected ammunition', () => {
        const view = render('iron_thorn');
        view.click('Throw');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey: 'iron_thorn' });
    });

    it('edible items retain Use as the first action', () => {
        const view = render('blast_seed');
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw']);
        view.key('Enter');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'blast_seed' });
    });
});
