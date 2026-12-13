import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeResidentsDialogComponent } from './home-residents-dialog.component';
import { HomeResidentsService } from '../../../services/home-residents.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';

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
