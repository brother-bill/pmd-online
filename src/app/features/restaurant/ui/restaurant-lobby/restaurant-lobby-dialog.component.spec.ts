import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER } from 'rxjs';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FakeEditorPad } from '../../../../../testing/home-editor-fakes';
import { PMD_SCROLL_REGION_ATTR } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { emptyRestaurantRecord } from '../../lib/economy/restaurant-records';
import { quickStartConfig } from '../../services/restaurant-lobby';
import type { RestaurantConfig } from '../../services/restaurant-lobby';
import { RestaurantLobbyService } from '../../services/restaurant-lobby.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantLobbyDialogComponent } from './restaurant-lobby-dialog.component';

/** The chef's table's look and its next step (owner, 2026-12-24). The table's rules are `restaurant-lobby.spec.ts`'s. */
describe('RestaurantLobbyDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render(table: { atTable?: boolean; host?: boolean; cafeCard?: { menu: string[] }; partyOfOne?: boolean } = {}) {
        const draft = signal<RestaurantConfig>(quickStartConfig('open'));
        const { atTable = false, host = false } = table;
        const seats = atTable ? [{ id: 'me', ready: false }, { id: 'you', ready: true }] : [];
        const lobby = {
            atTable: () => atTable,
            isHost: () => host,
            cafeCard: () => table.cafeCard ?? null,
            partyOfOne: () => table.partyOfOne ?? true,
            draft,
            proposal: () => (atTable ? draft() : null),
            state: () => (atTable ? { hostId: host ? 'me' : 'you' } : null),
            seats: () => seats,
            spectators: () => [],
            selfId: () => 'me',
            draftProblem: () => (draft().menu.length < 3 ? 'story.restaurant.lobby.problem.menuShort' : null),
            draftUnproposed: () => false,
            canPropose: () => false,
            canStart: () => false,
            canVeto: () => false,
            seated: () => atTable,
            amReady: () => false,
            vetoes: () => [],
            vetoesNeeded: () => 1,
            unlocks: () => ({ dishes: [], blueprints: [], level: 9 }),
            palettes: () => ['tiny-woods'],
            checkpoints: () => [],
            start: () => null,
            nameOf: (id: string) => id,
            resetDraft: vi.fn(),
            leaveTable: vi.fn(),
            quickStartMenu: vi.fn(),
            editDraft: (edit: (config: RestaurantConfig) => RestaurantConfig) => draft.update(edit),
            solo: vi.fn(() => null),
        };
        TestBed.configureTestingModule({
            imports: [RestaurantLobbyDialogComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: LibGamepadService, useValue: new FakeEditorPad() },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                {
                    provide: DialogService,
                    useValue: { hasOpenDialogs: () => false, handledPadPress: () => false, drivesInput: () => true, claimInput: () => () => undefined },
                },
                { provide: RestaurantLobbyService, useValue: lobby },
                { provide: RestaurantRecordsService, useValue: { record: signal(emptyRestaurantRecord()), renameCafe: vi.fn() } },
                { provide: DialogRef, useValue: { close: vi.fn(), closed: NEVER, disableClose: false } },
                { provide: DIALOG_DATA, useValue: { selfSpecies: '0025', blueprintId: 'open', palette: 'tiny-woods', openSongs: vi.fn() } },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantLobbyDialogComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const tab = (at: number) => {
            root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[at].click();
            fixture.detectChanges();
        };
        return { fixture, root, lobby, draft, tab };
    }

    it('every row on every tab is an ngx-ui button', () => {
        const { root, tab } = render();
        for (const at of [0, 1, 2, 3]) {
            tab(at);
            for (const button of root.querySelectorAll('button')) {
                expect(button.classList.contains('lib-game-btn'), button.outerHTML.slice(0, 90)).toBe(true);
            }
        }
    });

    it('a dish shows its picture, and a press puts it on the menu', () => {
        const { fixture, root, draft, tab } = render();
        tab(1);
        const rows = [...root.querySelectorAll<HTMLButtonElement>('.dishes button.pick')];
        expect(rows.length).toBeGreaterThan(10);
        for (const row of rows) expect(row.querySelector('app-cafe-dish-art')?.getAttribute('aria-hidden')).toBe('true');
        const off = rows.find(row => row.getAttribute('aria-pressed') === 'false' && !row.hasAttribute('aria-disabled'))!;
        const before = draft().menu.length;
        off.click();
        fixture.detectChanges();
        expect(draft().menu).toHaveLength(before + 1);
        expect(off.getAttribute('aria-pressed')).toBe('true');
    });

    it.each([
        ['alone', {}, 'story.restaurant.lobby.solo'],
        ['the table’s host', { atTable: true, host: true }, 'story.restaurant.lobby.start'],
        ['a chef at it', { atTable: true }, 'story.restaurant.lobby.readyUp'],
        ['the Zosma café’s chef on their own', { cafeCard: { menu: ['steak'] } }, 'story.restaurant.lobby.solo'],
        // A kitchen each would answer the same orders twice: the crew cooks together.
        ['the Zosma café’s crew', { cafeCard: { menu: ['steak'] }, partyOfOne: false }, 'story.restaurant.lobby.together'],
    ])('has one filled button, the next step for %s', (_who, table, label) => {
        const { root } = render(table);
        const filled = [...root.querySelectorAll('.actions button[data-variant="primary"]')];
        expect(filled.map(button => button.textContent!.trim())).toEqual([label]);
    });

    it('says why Solo is off beside it, not in the scrolled part', () => {
        const { fixture, root, draft } = render();
        expect(root.querySelector('.problem')).toBeNull();
        draft.update(config => ({ ...config, menu: ['steak'] }));
        fixture.detectChanges();
        expect(root.querySelector('.actions .problem')?.textContent).toContain('problem.menuShort');
    });

    it('opens a tab at its top', () => {
        const { root, tab } = render();
        const region = root.querySelector(`[${PMD_SCROLL_REGION_ATTR}]`)!;
        region.scrollTop = 240;
        tab(2);
        TestBed.tick();
        expect(region.scrollTop).toBe(0);
    });
});
