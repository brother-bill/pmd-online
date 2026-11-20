import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { enTranslation } from '../../../../../testing/fakes/translation';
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
    TestBed.configureTestingModule({
        imports: [DebugFurniture3dPanelComponent],
        providers: [{ provide: TranslationService, useValue: enTranslation() }],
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
    return { fixture, el, q, rowButtons, press };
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
        expect(line('hedge')).toMatch(/· yard: .+, model pending$/);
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
});
