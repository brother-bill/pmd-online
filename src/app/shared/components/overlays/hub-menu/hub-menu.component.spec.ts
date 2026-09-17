import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HubMenuComponent } from './hub-menu.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';

const MOVES = ['Tackle', 'Growl', 'Ember', 'Quick Attack'];

describe('hub move menu', () => {
    it('shows all four moves with one roving cursor and supports keyboard, pad, and pointer selection', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const useMove = vi.fn();
        TestBed.configureTestingModule({ providers: [
            { provide: SaveService, useValue: {
                getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                getBag: async () => [{ itemId: 'oran-berry', qty: 1 }],
                getLeader: async () => ({ moves: MOVES }),
            } },
            { provide: HubMenuService, useValue: { setOpen: vi.fn(), onUseMove: useMove } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
            { provide: LibGamepadService, useValue: {
                registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
            } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ] });
        const fixture = TestBed.createComponent(HubMenuComponent);
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const open = async () => {
            key('Tab');
            await fixture.whenStable();
            fixture.detectChanges();
            const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Moves')!;
            // refreshData starts outside Angular's pending-task tracking.
            // Wait for the saved moves to arrive before trying to open them.
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(button.disabled).toBe(false);
            });
            button.click();
            fixture.detectChanges();
        };
        try {
            await open();
            expect(root.querySelectorAll('.item-entry'), root.innerHTML).toHaveLength(4);
            const list = fixture.debugElement.query(By.directive(PmdCursorListDirective)).injector.get(PmdCursorListDirective);
            expect(list.windowSize()).toBe(4);
            expect(list.pageCount()).toBe(1);
            expect([...root.querySelectorAll('.item-name')].map(el => el.textContent?.trim())).toEqual(MOVES);
            expect(root.querySelectorAll('.item-entry[tabindex="0"]')).toHaveLength(1);
            key('ArrowDown');
            pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(list.cursor()).toBe(2);
            key('Enter');
            expect(useMove).toHaveBeenLastCalledWith('Ember');
            expect(root.querySelector('.ground-menu')).toBeNull();
            await open();
            (root.querySelectorAll('.item-entry')[3] as HTMLButtonElement).click();
            expect(useMove).toHaveBeenLastCalledWith('Quick Attack');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});
