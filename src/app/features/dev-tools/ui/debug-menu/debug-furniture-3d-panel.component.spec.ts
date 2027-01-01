import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DebugToolsService } from '../../services/debug-tools.service';
import {
    furniture3dCoverage,
    furniture3dCoverageCounts,
    hiddenIn3dRow,
    missingModel,
    rowVerdict,
} from '../../../home/lib/furniture-3d-coverage';
import { DebugFurniture3dPanelComponent } from './debug-furniture-3d-panel.component';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * Dev tools → Furniture in 3D: the coverage list by name, its count line,
 * the floor, rug and wall rows' verdicts, the "Missing a model only" and
 * "Hidden in 3D only" filters, and a row's slots on a press. Every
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
        const { flat, panel, model, hidden } = COUNTS.verdicts;
        expect(q('[data-testid="dev-f3d-verdicts"]')!.textContent!.trim()).toBe(
            `${COUNTS.verdictRows} floor, rug and wall rows: ${flat} flat pictures · ${panel} wall panels · `
            + `${model} models (${COUNTS.verdictModelAwaiting} awaiting a file) · ${hidden} hidden in 3D`,
        );
    });

    it('says each floor or rug row is flat, model or hidden, and each wall row panel, model or hidden', () => {
        const { q, rowButtons, press } = mount();
        press(q('[data-testid="dev-f3d-toggle"]')!);
        const rows = rowButtons();
        const line = (id: string) => rows.find(button => button.dataset['row'] === id)!.textContent!.trim();
        const words = {
            flat: /^flat picture/,
            panel: /^wall panel, (thin|framed|relief)$/,
            model: /^(model|flower stages|crop stages)/,
            hidden: /^hidden in 3D$/,
        };
        const allowed: Record<string, readonly (keyof typeof words)[]> = {
            floor: ['flat', 'model', 'hidden'], rug: ['flat', 'model', 'hidden'], wall: ['panel', 'model', 'hidden'],
        };
        let checked = 0;
        for (const entry of COVERAGE) {
            const kinds = allowed[getFurnitureDef(entry.id)!.layer];
            if (!kinds) continue;
            const verdict = rowVerdict(entry)!;
            expect(kinds, entry.id).toContain(verdict.kind);
            const [, room, yard] = /· room: (.*) · yard: (.*?)(?: · glows at night)?$/.exec(line(entry.id))!;
            for (const [place, said] of [['room', room], ['yard', yard]] as const) {
                if (entry.verdict[place]) expect(said, `${entry.id} ${place}`).toMatch(words[verdict.kind]);
                else expect(said, `${entry.id} ${place}`).toBe('never placed');
            }
            checked++;
        }
        expect(checked).toBe(COUNTS.verdictRows);
        expect(line('clock')).toMatch(/room: wall panel, framed · yard: never placed$/);
        expect(line('tile_compass')).toMatch(/room: flat picture · yard: flat picture$/);
        expect(line('rug_round')).toMatch(/room: flat picture, stretched to its footprint · /);
        expect(line('fairy_ring')).toMatch(/room: model, awaiting its file · /);
        expect(line('cushion')).toMatch(/room: model, awaiting its file \(ember_floor_cushion stands meanwhile\) · /);
        expect(line('pokeball_cushion')).toMatch(/room: model, awaiting its file \(burrow_floor_cushion stands meanwhile\) · /);
        expect(line('weeds_clover')).toMatch(/room: model, awaiting its file \(scenery_grass_clump stands meanwhile\) · /);
        expect(line('carpet_blossom')).toMatch(/room: hidden in 3D · yard: never placed$/);
        // A flower bed in a room stands its stages, as in the yard.
        expect(line('flowers_town_1')).toMatch(/room: flower stages 5\/5 shipped · yard: flower stages 5\/5 shipped$/);
    });

    it('filters to the rows hidden in 3D, the owner\'s to decide, with the reason on a press', () => {
        const { el, q, rowButtons, press } = mount();
        press(q('[data-testid="dev-f3d-toggle"]')!);
        const box = q<HTMLInputElement>('[data-testid="dev-f3d-hidden"]')!;
        expect(box.type).toBe('checkbox');
        expect(box.hasAttribute('libgamecheckbox')).toBe(true);
        expect(box.closest('label')?.textContent).toContain('Hidden in 3D only');
        // Beside the missing-model filter.
        expect(box.closest('label')?.previousElementSibling?.querySelector('[data-testid="dev-f3d-missing"]')).not.toBeNull();
        press(box);
        const hidden = COVERAGE.filter(hiddenIn3dRow).map(row => row.id);
        expect(hidden).toContain('carpet_blossom');
        expect(rowButtons().map(button => button.dataset['row'])).toEqual(hidden);
        expect(q('[data-testid="dev-f3d-count"]')!.textContent).toContain(`${hidden.length} listed`);
        press(rowButtons()[0]);
        const detail = [...el.querySelectorAll('.detail li')].map(li => li.textContent!.trim());
        expect(detail).toContain(`Room: hidden in 3D. ${(rowVerdict(COVERAGE.find(row => row.id === hidden[0])!) as { reason: string }).reason}`);
        // Both on: each adds its rows.
        press(q('[data-testid="dev-f3d-missing"]')!);
        const either = COVERAGE.filter(row => missingModel(row) || hiddenIn3dRow(row)).map(row => row.id);
        expect(rowButtons().map(button => button.dataset['row'])).toEqual(either);
        press(box);
        press(q('[data-testid="dev-f3d-missing"]')!);
        expect(rowButtons()).toHaveLength(COVERAGE.length);
    });

    it('opens a flat row\'s own slot and the one standing meanwhile', () => {
        const { el, rowButtons, press } = mount();
        press(el.querySelector('[data-testid="dev-f3d-toggle"]')!);
        press(rowButtons().find(button => button.dataset['row'] === 'weeds_clover')!);
        const detail = [...el.querySelectorAll('.detail li')].map(li => li.textContent!.trim());
        expect(detail).toContain('Room: models/weeds_clover.glb, placeholder, no file yet');
        expect(detail).toContain('Room, meanwhile: models/scenery_grass_clump.glb, shipped, one file a tier');
        const views = [...el.querySelectorAll<HTMLButtonElement>('[data-view-model]')].map(button => button.dataset['viewModel']);
        expect(views).toEqual(['weeds_clover', 'scenery_grass_clump']);

        // #6016: the cushion stands the ember set's floor cushion until its own file is in.
        press(rowButtons().find(button => button.dataset['row'] === 'cushion')!);
        const cushion = [...el.querySelectorAll('.detail li')].map(li => li.textContent!.trim());
        expect(cushion).toEqual([
            'cushion',
            'Room: models/cushion.glb, placeholder, no file yet',
            'Room, meanwhile: models/ember_floor_cushion.glb, shipped, one file a tier',
            'Yard: never placed',
        ]);

        press(rowButtons().find(button => button.dataset['row'] === 'fairy_ring')!);
        const ring = [...el.querySelectorAll('.detail li')].map(li => li.textContent!.trim());
        // A row with no stand-in: nothing draws, in the room or the yard.
        expect(ring).toEqual([
            'fairy_ring',
            'Room: models/fairy_ring.glb, placeholder, no file yet',
            'Nothing draws until the model is in',
            'Yard: models/fairy_ring.glb, placeholder, no file yet',
            'Nothing draws until the model is in',
        ]);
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
