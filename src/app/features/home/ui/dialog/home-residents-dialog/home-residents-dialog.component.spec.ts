import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeResidentsDialogComponent } from './home-residents-dialog.component';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';
import { holdPad, pressEscape } from '../../../../../../testing/hold-confirm';

const entry = (id: string, species: string): PmdRosterEntry =>
    ({ id, species, dexNo: 1, level: 5, xp: 0, moves: [] }) as unknown as PmdRosterEntry;

/**
 * Only the hover card's wiring here (owner, 2026-09-29): its one move is the
 * action menu's one button — Move out on the "living here" side, Move in on
 * the other — and F / Y on a focused cell runs it without the menu. The
 * directive's own spec owns the card's mechanics.
 */
describe('HomeResidentsDialogComponent — the hover card’s move', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HomeResidentsDialogComponent>>;
    const service = {
        residents: vi.fn(async () => [entry('r1', 'Bulbasaur')]),
        candidates: vi.fn(async () => [entry('c1', 'Pikachu')]),
        capacity: vi.fn(async () => 3),
        assign: vi.fn(async () => ({ ok: true as const })),
        remove: vi.fn(async () => undefined),
    };

    beforeEach(async () => {
        vi.clearAllMocks();
        const translate = { instant: (key: string) => key };
        await TestBed.configureTestingModule({
            imports: [HomeResidentsDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslateService, useValue: translate },
                { provide: TranslationService, useValue: translate },
                { provide: HomeResidentsService, useValue: service },
                // No art: the placeholder is what a failed portrait draws.
                {
                    provide: PortraitLoaderService,
                    useValue: { getManifest: async () => null },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(HomeResidentsDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    /** The loads are untracked promises — drain the macrotask queue. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    function pressF(el: HTMLElement): void {
        const cell = el.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!;
        cell.focus();
        fixture.detectChanges();
        cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
    }

    it('draws each cell’s face with the shared icon and its level badge', async () => {
        const el = await render();
        // doc 29 §6f: the portrait (a "?" without art) and the Lv badge are
        // app-pokemon-icon's, aria-hidden; the cell's own name says both.
        const cell = el.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!;
        const face = cell.querySelector('app-pokemon-icon')!;
        expect(face.getAttribute('aria-hidden')).toBe('true');
        expect(face.querySelector('.placeholder')?.textContent?.trim()).toBe('?');
        expect(face.querySelector('.level')?.textContent?.trim()).toBe('common_units.level_compact');
        expect(cell.getAttribute('aria-label')).toBe('story.home.residents.cell-label');
    });

    it('moves the focused resident out on F, and a candidate in on the other side', async () => {
        const el = await render();
        pressF(el);
        await settle();
        expect(service.remove).toHaveBeenCalledWith('r1');
        // No menu was opened for it, so none is closed onto a stale cell.
        expect(el.querySelector('.panel')).toBeNull();

        el.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
        fixture.detectChanges();
        await settle();
        pressF(el);
        await settle();
        expect(service.assign).toHaveBeenCalledWith('c1');
    });
});

/** Moving in or out asks nothing, and the menu closes onto the next cell. */
describe('HomeResidentsDialogComponent — a held press', () => {
    let here: PmdRosterEntry[];
    let waiting: PmdRosterEntry[];
    let restoreLayout: () => void;

    /** Moves `id` from one side to the other, as the service's writes do. */
    const move = (id: string, side: 'in' | 'out') => {
        const everyone = [...here, ...waiting];
        const moved = everyone.find(e => e.id === id)!;
        here = side === 'in' ? [...here, moved] : here.filter(e => e.id !== id);
        waiting = side === 'in' ? waiting.filter(e => e.id !== id) : [...waiting, moved];
    };
    /** Longer than a held key's repeat, as a real write can be. */
    const written = () => new Promise(resolve => setTimeout(resolve, 300));
    const service = {
        residents: async () => here,
        candidates: async () => waiting,
        capacity: async () => 8,
        assign: vi.fn(async (id: string) => {
            await written();
            move(id, 'in');
            return { ok: true as const };
        }),
        remove: vi.fn(async (id: string) => {
            await written();
            move(id, 'out');
            return true;
        }),
    };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        // DialogService's walk skips what is not rendered; jsdom lays nothing out.
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get() {
                return this.parentElement;
            },
        });
        restoreLayout = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        const translate = { instant: (key: string) => key };
        // The real pad service: its repeat of a held button is the subject.
        TestBed.configureTestingModule({
            providers: [
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslateService, useValue: translate },
                { provide: TranslationService, useValue: translate },
                { provide: HomeResidentsService, useValue: service },
                { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            ],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        TestBed.inject(DialogService).closeAll();
        restoreLayout();
        TestBed.resetTestingModule();
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await vi.advanceTimersByTimeAsync(10);
            TestBed.tick();
        }
    }

    const cells = () => [...document.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')];
    const action = () => document.querySelector<HTMLButtonElement>('.panel-actions button');

    for (const [name, press] of [
        ['B', () => holdPad(LibGamepadButton.B)],
        ['Escape', pressEscape],
    ] as const) {
        it(`one ${name} closes the menu, and the next one the dialog`, async () => {
            here = [entry('p1', 'Bulbasaur')];
            waiting = [];
            const closed = vi.fn();
            TestBed.inject(DialogService).open(HomeResidentsDialogComponent).closed.subscribe(closed);
            TestBed.tick();
            await settle();
            cells()[0].click();
            await settle();
            expect(action()).not.toBeNull();
            await press();
            expect(action()).toBeNull();
            expect(closed).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(cells()[0]);
            await press();
            expect(closed).toHaveBeenCalledOnce();
        });
    }

    for (const press of HELD_CONFIRMS) {
        for (const side of ['in', 'out'] as const) {
            it(`${press.name} opens the menu, and moves one Pokémon ${side} per press of its own`, async () => {
                const three = [entry('p1', 'Bulbasaur'), entry('p2', 'Pikachu'), entry('p3', 'Eevee')];
                here = side === 'out' ? three : [];
                waiting = side === 'in' ? three : [];
                const moves = side === 'in' ? service.assign : service.remove;
                TestBed.inject(DialogService).open(HomeResidentsDialogComponent);
                TestBed.tick();
                await settle();
                if (side === 'in') document.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
                await settle();
                cells()[0].focus();

                await press.hold();
                expect(document.activeElement).toBe(action());
                expect(moves).not.toHaveBeenCalled();
                await press.letGo();

                // Back on the next cell, whose menu waits for a press too.
                await press.hold();
                expect(moves.mock.calls).toEqual([['p1']]);
                expect(action()).toBeNull();
                expect(document.activeElement).toBe(cells()[0]);
                await press.letGo();

                await press.hold();
                expect(document.activeElement).toBe(action());
                expect(moves).toHaveBeenCalledTimes(1);
                await press.letGo();
            });
        }
    }
});
