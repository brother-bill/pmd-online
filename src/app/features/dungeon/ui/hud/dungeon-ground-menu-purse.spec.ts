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
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { enInstant } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The Actions page's title strip carries the purse (Discord feedback,
 * owner 2026-12-04): what a collapse would take, which is the home wallet
 * (`applyCollapsePenalty`, all of it at `collapseMoneyLossPct` 1) plus the
 * Poké picked up on this run (lost with the run), and the Persian Bank's,
 * which is safe. Copy is the shipped en.json.
 */
function render(profile: { money?: number; bankMoney?: number } | null | 'fails') {
    const pad = new Subject<{ type: string; action: string }>();
    const runMoney = signal(0);
    const findProfile = vi.fn(async () => {
        if (profile === 'fails') throw new Error('save closed');
        return profile;
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: {
                runMoney,
                inventory: signal([]),
                playerEntity: signal(null),
                allyEntities: signal([]),
                downedTeammates: signal([]),
                floorNumber: signal(3),
                addMessage: vi.fn(),
                isPlayerTurn: () => true, moveWheelOpen: () => false, hudFocusActive: () => false,
                setGroundMenuOpen: vi.fn(), onShopCarpet: signal(false), shopHostile: signal(false),
            } },
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false, isPit: () => false, isDojo: () => false } },
            { provide: SaveService, useValue: { findProfile } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) => {
                    try {
                        return enInstant(key, params);
                    } catch {
                        return key;
                    }
                },
            } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return {
        runMoney, findProfile, settle,
        key: (name: string) => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
            fixture.detectChanges();
        },
        title: () => host.querySelector<HTMLElement>('.menu-title'),
        spoken: (id: 'carried' | 'banked') =>
            host.querySelector(`.menu-title [data-testid="purse-${id}"] .sr-only`)?.textContent?.trim() ?? null,
        shown: (id: 'carried' | 'banked') =>
            host.querySelector(`.menu-title [data-testid="purse-${id}"] [aria-hidden="true"]`)?.textContent?.trim() ?? null,
    };
}

describe('the ground menu\'s purse (Discord feedback, owner 2026-12-04)', () => {
    it('opens on Actions with the wallet plus this run\'s pickings, and the bank beside it', async () => {
        const view = render({ money: 1000, bankMoney: 3500 });
        view.runMoney.set(240);
        view.key('Escape');
        await view.settle();
        expect(view.findProfile).toHaveBeenCalledTimes(1);
        expect(view.title()?.textContent).toContain('Actions');
        expect(view.shown('carried')).toBe('Carried 1,240 P');
        expect(view.spoken('carried')).toBe('Carried: 1,240 Poké');
        expect(view.shown('banked')).toBe('Bank 3,500 P');
        expect(view.spoken('banked')).toBe('Banked: 3,500 Poké');
    });

    it('moves with a pile picked up while the menu is open', async () => {
        const view = render({ money: 0 });
        view.key('Escape');
        await view.settle();
        expect(view.spoken('carried')).toBe('Carried: 0 Poké');
        expect(view.shown('banked')).toBeNull();
        view.runMoney.set(75);
        await view.settle();
        expect(view.spoken('carried')).toBe('Carried: 75 Poké');
    });

    it('is on the Actions page only, never over a sub-page\'s own title', async () => {
        const view = render({ money: 10 });
        view.key('Escape');
        await view.settle();
        expect(view.spoken('carried')).not.toBeNull();
        // Team is the third row; the menu's own Enter goes through the listbox.
        const party = [...document.querySelectorAll<HTMLElement>('.lib-game-menu-item')].find(row =>
            row.textContent?.includes(enInstant('story.party.menu.title')),
        );
        expect(party).toBeDefined();
        party?.click();
        await view.settle();
        expect(view.title()?.textContent?.trim()).toBe(enInstant('story.party.menu.title'));
        expect(view.spoken('carried')).toBeNull();
    });

    it('still opens, on the run\'s own Poké, when the save cannot be read', async () => {
        const view = render('fails');
        view.runMoney.set(30);
        view.key('Escape');
        await view.settle();
        expect(view.spoken('carried')).toBe('Carried: 30 Poké');
    });
});
