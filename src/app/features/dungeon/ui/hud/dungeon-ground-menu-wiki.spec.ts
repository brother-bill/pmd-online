import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HANDBOOK } from '../../../../core/services/handbook/handbook';
import { tmItemId } from '../../../../shared/config/item-registry';
import { enInstant } from '../../../../../testing/en-pack';

/**
 * The wiki from the dungeon menu (doc 101 §8, ticket 13): the Wiki row, and
 * "Read more in the Wiki" on a TM. The menu stays open under it, so closing
 * the wiki comes back to the row it was opened from.
 *
 * The dialog layer and the pad are the REAL ones: what can go wrong is one
 * press closing the wiki AND stepping the menu under it, because the dialog
 * is already gone when the menu hears the same press.
 */
@Component({
    selector: 'app-stand-in-wiki',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<button type="button" data-testid="close-wiki" (click)="ref.close()">X</button>`,
})
class StandInWikiComponent {
    protected readonly ref = inject(DialogRef);
}

async function render() {
    const submitAction = vi.fn();
    const opened: string[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: enInstant } },
            {
                provide: HANDBOOK,
                useFactory: () => {
                    const dialogs = inject(DialogService);
                    const read = async (page: string) => {
                        opened.push(page);
                        await firstValueFrom(
                            dialogs.open(StandInWikiComponent, { autoFocus: '[data-testid="close-wiki"]' }).closed,
                        );
                    };
                    return { openJournal: () => read('start'), openMove: read };
                },
            },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setPhase('player');
    store.addToInventory(tmItemId('Energy Ball'), 1);
    store.addToInventory('oran_berry', 1);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    const host = fixture.nativeElement as HTMLElement;
    // Focus lands only on what is in the document.
    document.body.appendChild(host);
    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
            await Promise.resolve();
        }
        fixture.detectChanges();
    };
    const pad = TestBed.inject(LibGamepadService);
    const rows = () => [...host.querySelectorAll<HTMLElement>('.lib-game-menu-item, .menu-item')];
    const label = (row: Element | null) => (row?.querySelector('.item-name') ?? row)?.textContent?.trim();
    await settle();
    return {
        opened, submitAction, settle,
        labels: () => rows().map(label),
        /** The row the cursor, which is DOM focus, is on; null while focus is out of the menu. */
        cursor: () => (host.contains(document.activeElement) ? label(document.activeElement) : null),
        choose: async (name: string | RegExp) => {
            const row = rows().find(at => (typeof name === 'string' ? label(at) === name : name.test(at.textContent ?? '')));
            expect(row, String(name)).toBeDefined();
            row!.focus();
            row!.click();
            await settle();
        },
        key: async (key: string) => {
            const press = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            // The CDK reads the legacy code.
            Object.defineProperty(press, 'keyCode', { value: { Escape: 27 }[key] ?? 0 });
            (document.activeElement ?? document.body).dispatchEvent(press);
            await settle();
        },
        press: async (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
            await settle();
        },
        reading: () => document.querySelector('app-stand-in-wiki') !== null,
        closeButton: () => document.querySelector<HTMLElement>('[data-testid="close-wiki"]')!,
        done: () => {
            TestBed.inject(DialogService).closeAll();
            host.remove();
        },
    };
}

/** Every way out of the wiki. */
const WAYS_OUT: Record<string, (view: Awaited<ReturnType<typeof render>>) => Promise<void>> = {
    Escape: view => view.key('Escape'),
    'pad B': view => view.press(LibGamepadButton.B),
    'pad A on the X': async view => {
        view.closeButton().focus();
        await view.press(LibGamepadButton.A);
    },
    'a click or tap on the X': async view => {
        view.closeButton().click();
        await view.settle();
    },
};

describe('ground menu: the wiki opens over it and closes back to it', () => {
    let view: Awaited<ReturnType<typeof render>>;
    beforeEach(async () => {
        view = await render();
        await view.key('Escape');
    });
    afterEach(() => view.done());

    for (const [way, leave] of Object.entries(WAYS_OUT)) {
        it(`the Wiki row opens its start; ${way} comes back to the row`, async () => {
            const before = view.labels();
            await view.choose('Wiki');
            expect(view.opened).toEqual(['start']);
            expect(view.reading()).toBe(true);

            await leave(view);
            expect(view.reading()).toBe(false);
            expect(view.labels()).toEqual(before);
            expect(view.cursor()).toBe('Wiki');
            // Read once, and no turn taken for it.
            expect(view.opened).toEqual(['start']);
            expect(view.submitAction).not.toHaveBeenCalled();
        });

        it(`a TM opens on the move it teaches; ${way} comes back to the disc`, async () => {
            await view.choose('Items');
            await view.choose(/Energy Ball/);
            expect(view.labels()).toEqual(['Use', 'Give', 'Throw', 'Place', 'Quick slot…', 'Read more in the Wiki']);
            await view.choose('Read more in the Wiki');
            expect(view.opened).toEqual(['Energy Ball']);

            await leave(view);
            expect(view.reading()).toBe(false);
            expect(view.cursor()).toBe('Read more in the Wiki');
            expect(view.opened).toEqual(['Energy Ball']);
            expect(view.submitAction).not.toHaveBeenCalled();
        });
    }

    it('the next Escape is the menu\'s again', async () => {
        await view.choose('Items');
        await view.choose(/Energy Ball/);
        await view.choose('Read more in the Wiki');
        await view.key('Escape');
        await view.key('Escape');
        expect(view.labels()).toHaveLength(2);
        await view.press(LibGamepadButton.B);
        expect(view.cursor()).toBe('Items');
    });

    it('an item that teaches nothing has no such row', async () => {
        await view.choose('Items');
        await view.choose(/Oran Berry/);
        expect(view.labels()).not.toContain('Read more in the Wiki');
    });
});
