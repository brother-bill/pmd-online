import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DebugToolsService } from '../../services/debug-tools.service';
import { furniture3dCoverage, furniture3dCoverageCounts, missingModel } from '../../../home/lib/furniture-3d-coverage';
import { DebugFurniture3dPanelComponent } from './debug-furniture-3d-panel.component';

/**
 * Dev tools → Furniture in 3D: the coverage list by name, its count line,
 * the "Missing a model only" filter, and a row's slots on a press. Every
 * control is a native button or checkbox, so the keyboard and the pad
 * reach it.
 */

afterEach(() => TestBed.resetTestingModule());

function mount() {
    const open = vi.fn();
    const closeHub = vi.fn();
    TestBed.configureTestingModule({
        imports: [DebugFurniture3dPanelComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: DialogService, useValue: { open } },
            { provide: DebugToolsService, useValue: { canUseDevTools: () => true, closeHub } },
        ],
    });
    const fixture = TestBed.createComponent(DebugFurniture3dPanelComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const q = <T extends Element = HTMLElement>(selector: string) => el.querySelector<T>(selector);
    const rowButtons = () => [...el.querySelectorAll<HTMLButtonElement>('[data-testid="dev-f3d-list"] > li > button')];
    const press = (target: HTMLElement) => {
        target.click();
        fixture.detectChanges();
    };
    return { fixture, el, q, rowButtons, press, open, closeHub };
}

const COVERAGE = furniture3dCoverage();
const COUNTS = furniture3dCoverageCounts(COVERAGE);

describe('DebugFurniture3dPanelComponent', () => {
    it('opens collapsed, with the count line, so the hub\'s pad walk does not run through every row', () => {
        const { q, rowButtons } = mount();
        expect(rowButtons()).toHaveLength(0);
        const toggle = q<HTMLButtonElement>('[data-testid="dev-f3d-toggle"]')!;
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(toggle.hasAttribute('libgamebtn')).toBe(true);
        const count = q('[data-testid="dev-f3d-count"]')!.textContent!.trim();
        expect(count).toContain(`${COVERAGE.length} listed`);
        expect(count).toContain(`${COUNTS.missing} of ${COUNTS.rows} rows missing a model`);
        expect(count).toContain(`${COUNTS.emissive} glow at night`);
    });

    it('lists every row by name with its room and yard draw', () => {
        const { q, rowButtons, press } = mount();
        press(q('[data-testid="dev-f3d-toggle"]')!);
        expect(q('[data-testid="dev-f3d-toggle"]')!.getAttribute('aria-expanded')).toBe('true');
        const rows = rowButtons();
        expect(rows.map(button => button.dataset['row'])).toEqual(Object.keys(FURNITURE_REGISTRY));
        // Every row is a game button: focusable, Enter and Space press it.
        expect(rows.every(button => button.hasAttribute('libgamebtn') && button.type === 'button')).toBe(true);
        const line = (id: string) => rows.find(button => button.dataset['row'] === id)!.textContent!.trim();
        expect(line('bed')).toBe('Bed · room: model (tiered) · yard: never placed');
        expect(line('hedge')).toMatch(/· yard: model \(tiered\)$/);
        expect(line('crop_bed_reviver')).toMatch(/yard: crop stages 4\/4 shipped$/);
        expect(line('guild_lantern')).toMatch(/· glows at night$/);
    });

    it('filters to the rows missing a model, and the count line follows', () => {
        const { q, rowButtons, press } = mount();
        press(q('[data-testid="dev-f3d-toggle"]')!);
        const box = q<HTMLInputElement>('[data-testid="dev-f3d-missing"]')!;
        expect(box.type).toBe('checkbox');
        expect(box.hasAttribute('libgamecheckbox')).toBe(true);
        // The label is the hit area: a tap on the words toggles it.
        expect(box.closest('label')?.textContent).toContain('Missing a model only');
        press(box);
        const missing = COVERAGE.filter(missingModel).map(row => row.id);
        expect(rowButtons().map(button => button.dataset['row'])).toEqual(missing);
        expect(missing).not.toContain('bed');
        expect(q('[data-testid="dev-f3d-count"]')!.textContent).toContain(`${missing.length} listed`);
        press(box);
        expect(rowButtons()).toHaveLength(COVERAGE.length);
    });

    it('opens a row\'s slots on a press, a bed\'s stages one by one', () => {
        const { el, rowButtons, press } = mount();
        press(el.querySelector('[data-testid="dev-f3d-toggle"]')!);
        const bed = rowButtons().find(button => button.dataset['row'] === 'bed')!;
        press(bed);
        expect(bed.getAttribute('aria-expanded')).toBe('true');
        const detail = () => [...el.querySelectorAll('.detail li')].map(li => li.textContent!.trim());
        expect(detail()).toContain('Room: models/bed.glb, shipped, one file a tier');
        expect(detail()).toContain('Yard: never placed');

        const flower = rowButtons().find(button => button.dataset['row'] === 'flowers_town_1')!;
        press(flower);
        expect(bed.getAttribute('aria-expanded')).toBe('false');
        const stages = detail().filter(line => line.startsWith('Yard, '));
        expect(stages).toHaveLength(5);
        expect(stages[0]).toBe('Yard, seed: models/flower_seed.glb, shipped');

        press(flower);
        expect(detail()).toEqual([]);
    });

    it('a row\'s slots each open the model viewer on that model, and the hub steps aside', async () => {
        const { el, rowButtons, press, open, closeHub } = mount();
        press(el.querySelector('[data-testid="dev-f3d-toggle"]')!);
        press(rowButtons().find(button => button.dataset['row'] === 'bed')!);
        const views = [...el.querySelectorAll<HTMLButtonElement>('[data-view-model]')];
        expect(views.map(button => button.dataset['viewModel'])).toEqual(['bed']);
        expect(views[0].hasAttribute('libgamebtn')).toBe(true);
        expect(views[0].textContent?.trim()).toBe('View model (bed)');
        views[0].click();
        await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
        expect(open.mock.calls[0][1]).toEqual({ data: { id: 'bed' } });
        expect(closeHub).toHaveBeenCalledTimes(1);

        // A flower bed: one button a slot its stages stand as, each once.
        press(rowButtons().find(button => button.dataset['row'] === 'flowers_town_1')!);
        const stages = [...el.querySelectorAll<HTMLButtonElement>('[data-view-model]')].map(button => button.dataset['viewModel']);
        expect(stages[0]).toBe('flower_seed');
        expect(new Set(stages).size).toBe(stages.length);
    });
});
