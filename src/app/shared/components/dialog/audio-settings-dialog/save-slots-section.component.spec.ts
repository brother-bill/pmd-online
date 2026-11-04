import { TestBed } from '@angular/core/testing';
import { ApplicationRef } from '@angular/core';
import { readFileSync } from 'node:fs';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveSlotsService } from '../../../../core/services/save-slots/save-slots.service';
import { saveSlotsStub } from '../../../../core/services/save-slots/save-slots.testing';
import type { SaveSlotPointer } from '../../../../core/services/save-slots/save-slot-pointer';
import type { SaveSlotSwitchBlock } from '../../../../core/services/save-slots/save-slots.service';
import { SaveSlotsSectionComponent } from './save-slots-section.component';
import { SaveSlotsDevRowComponent } from './save-slots-dev-row.component';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as { saveSlots: Record<string, unknown> };

/** The English row for `saveSlots.*`, with `{{param}}`s filled the way the real service does. */
function english(key: string, params: Record<string, unknown> = {}): string {
    const path = key.split('.').slice(1);
    let node: unknown = en.saveSlots;
    for (const part of path) node = (node as Record<string, unknown>)[part];
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

describe('Settings → Save slots', () => {
    let confirm: ReturnType<typeof vi.fn>;
    let stub: ReturnType<typeof saveSlotsStub>;
    let switchTo: ReturnType<typeof vi.fn<(slot: 1 | 2) => Promise<boolean>>>;

    async function render(
        pointer?: SaveSlotPointer,
        block: SaveSlotSwitchBlock | null = null,
    ): Promise<HTMLElement> {
        stub = saveSlotsStub({ ...(pointer ? { pointer } : {}), block });
        switchTo = vi.fn((_slot: 1 | 2) => Promise.resolve(false));
        stub.switchTo = switchTo;
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveSlotsService, useValue: stub },
                { provide: DialogService, useValue: { confirm } },
                { provide: TranslationService, useValue: { instant: english } },
            ],
        });
        const fixture = TestBed.createComponent(SaveSlotsSectionComponent);
        fixture.detectChanges();
        await TestBed.inject(ApplicationRef).whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const row = (host: HTMLElement, slot: number) =>
        host.querySelector<HTMLElement>(`[data-testid="save-slot-${slot}"]`)!;

    beforeEach(() => {
        confirm = vi.fn(() => Promise.resolve(true));
    });

    afterEach(() => TestBed.resetTestingModule());

    it('lists both slots under its heading, slot 2 locked with what opens it and no button', async () => {
        const host = await render();
        const list = host.querySelector('ul')!;
        expect(list.getAttribute('aria-labelledby')).toBe('save-slots-title');
        expect(host.querySelector('#save-slots-title')?.textContent).toContain('Save slots');
        expect(row(host, 1).textContent).toContain('Slot 1');
        expect(row(host, 1).textContent).toContain('In use');
        expect(row(host, 2).textContent).toContain('Locked. Finish the first story to open it.');
        expect(row(host, 2).querySelector('button')).toBeNull();
    });

    it('offers a new adventure in an empty slot 2, asked first with focus on Cancel', async () => {
        const host = await render({ active: 1, unlocked: true, devUnlocked: false, started: [1] });
        const button = row(host, 2).querySelector<HTMLButtonElement>('button')!;
        expect(row(host, 2).textContent).toContain('Empty');
        expect(button.textContent).toContain('Start a new adventure');
        expect(button.getAttribute('aria-describedby')).toBe('save-slot-2-status');

        button.click();
        await TestBed.inject(ApplicationRef).whenStable();

        expect(confirm).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'Switch to Slot 2?',
                body: expect.stringContaining('brand new adventure'),
                defaultTo: 'cancel',
            }),
        );
        expect(switchTo).toHaveBeenCalledWith(2);
        // The stub refuses, so the section says so, politely.
        expect(host.querySelector('[role="status"]')?.textContent).toContain('Nothing changed');
    });

    it('switches back to slot 1 from slot 2, and does nothing when the player cancels', async () => {
        confirm.mockResolvedValue(false);
        const host = await render({ active: 2, unlocked: false, devUnlocked: false, started: [1, 2] });
        expect(row(host, 2).textContent).toContain('In use');
        const button = row(host, 1).querySelector<HTMLButtonElement>('button')!;
        expect(button.textContent).toContain('Switch');
        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(confirm).toHaveBeenCalled();
        expect(switchTo).not.toHaveBeenCalled();
    });

    it('says why a switch is refused right now, keeping the button findable', async () => {
        const host = await render({ active: 1, unlocked: true, devUnlocked: false, started: [1, 2] }, 'inRun');
        const button = row(host, 2).querySelector<HTMLButtonElement>('button')!;
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-describedby')).toBe('save-slot-2-status save-slots-block');
        expect(host.querySelector('#save-slots-block')?.textContent).toContain('Finish or leave the dungeon');

        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(confirm).not.toHaveBeenCalled();
        expect(host.querySelector('[role="status"]')?.textContent).toContain('Finish or leave the dungeon');
    });

    it('has the developer override as a labelled checkbox that opens slot 2', async () => {
        await render();
        const fixture = TestBed.createComponent(SaveSlotsDevRowComponent);
        fixture.detectChanges();
        const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#dev-save-slot-unlock')!;
        expect(box.type).toBe('checkbox');
        expect((fixture.nativeElement as HTMLElement).querySelector('label[for="dev-save-slot-unlock"]')?.textContent)
            .toContain('Open Slot 2 now');
        expect(box.getAttribute('aria-describedby')).toBe('dev-save-slot-hint');

        box.checked = true;
        box.dispatchEvent(new Event('change'));
        expect(stub.pointer?.().devUnlocked).toBe(true);
        expect(stub.unlocked?.(2)).toBe(true);
    });
});
