import { TestBed } from '@angular/core/testing';
import { ApplicationRef } from '@angular/core';
import { readFileSync } from 'node:fs';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SaveSlotsService } from '../../../services/save-slots.service';
import { saveSlotsStub } from '../../../services/save-slots.testing';
import type { SaveSlotPointer } from '../../../../../core/services/save-slots/save-slot-pointer';
import type { SaveResetOutcome, SaveSlotResetBlock, SaveSlotSwitchBlock } from '../../../services/save-slots.service';
import { ResetSaveDialogComponent } from '../reset-save-dialog/reset-save-dialog.component';
import { SaveSlotsSectionComponent } from './save-slots-section.component';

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
    let open: ReturnType<typeof vi.fn>;
    let stub: ReturnType<typeof saveSlotsStub>;
    let switchTo: ReturnType<typeof vi.fn<(slot: 1 | 2) => Promise<boolean>>>;
    let resetActive: ReturnType<typeof vi.fn<() => Promise<SaveResetOutcome>>>;

    async function render(
        pointer?: SaveSlotPointer,
        block: SaveSlotSwitchBlock | null = null,
        options: { resetBlock?: SaveSlotResetBlock | null; accountBackup?: boolean; account?: boolean } = {},
    ): Promise<HTMLElement> {
        stub = saveSlotsStub({ ...(pointer ? { pointer } : {}), block, ...options });
        switchTo = vi.fn((_slot: 1 | 2) => Promise.resolve(false));
        resetActive = vi.fn((): Promise<SaveResetOutcome> => Promise.resolve('failed'));
        stub.switchTo = switchTo;
        stub.resetActive = resetActive;
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveSlotsService, useValue: stub },
                { provide: DialogService, useValue: { confirm, open } },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () => Promise.resolve({ teamName: 'Team Ember' }),
                        getRoster: () => Promise.resolve([{ id: 'a' }, { id: 'b' }]),
                    },
                },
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
        open = vi.fn(() => ({ closed: of(true) }));
    });

    afterEach(() => TestBed.resetTestingModule());

    it('lists both slots under its heading, slot 2 open to a new player with nothing finished', async () => {
        const host = await render();
        const list = host.querySelector('ul')!;
        expect(list.getAttribute('aria-labelledby')).toBe('save-slots-title');
        expect(host.querySelector('#save-slots-title')?.textContent).toContain('Save slots');
        expect(row(host, 1).textContent).toContain('Slot 1');
        expect(row(host, 1).textContent).toContain('In use');
        expect(row(host, 2).textContent).toContain('Empty');
        expect(host.textContent).not.toMatch(/locked/i);
        expect(row(host, 2).querySelector('button')?.textContent).toContain('Start a new adventure');
    });

    it('offers a new adventure in an empty slot 2, asked first with focus on Cancel', async () => {
        const host = await render({ active: 1, started: [1] });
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
        const host = await render({ active: 2, started: [1, 2] });
        expect(row(host, 2).textContent).toContain('In use');
        const button = row(host, 1).querySelector<HTMLButtonElement>('button')!;
        expect(button.textContent).toContain('Switch');
        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(confirm).toHaveBeenCalled();
        expect(switchTo).not.toHaveBeenCalled();
    });

    it('says why a switch is refused right now, keeping the button findable', async () => {
        const host = await render({ active: 1, started: [1, 2] }, 'inRun');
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

    describe('Reset this save', () => {
        const resetButton = (host: HTMLElement) =>
            host.querySelector<HTMLButtonElement>('[data-testid="save-slot-reset"] button')!;

        it('names the slot in use, asks with the team named, and erases only on a yes', async () => {
            const host = await render({ active: 2, started: [1, 2] }, null, { accountBackup: true });
            const button = resetButton(host);
            expect(button.textContent).toContain('Reset Slot 2');
            expect(button.getAttribute('aria-describedby')).toBe('save-reset-status');
            expect(button.getAttribute('aria-disabled')).toBeNull();
            expect(host.querySelector('#save-reset-status')?.textContent).toContain('personality quiz');

            button.click();
            await TestBed.inject(ApplicationRef).whenStable();

            expect(open).toHaveBeenCalledWith(
                ResetSaveDialogComponent,
                expect.objectContaining({
                    role: 'alertdialog',
                    data: { slot: 2, otherSlot: 1, teamName: 'Team Ember', rosterCount: 2, accountBackup: true, account: false },
                }),
                { prompt: true },
            );
            expect(resetActive).toHaveBeenCalledTimes(1);
            // The stub refuses, so the section says nothing was erased.
            expect(host.querySelector('[role="status"]')?.textContent).toContain('Nothing was erased');
        });

        it('does nothing on a no', async () => {
            open.mockReturnValue({ closed: of(false) });
            const host = await render();
            resetButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(open).toHaveBeenCalledTimes(1);
            expect(resetActive).not.toHaveBeenCalled();
        });

        it('offers a signed-in player the reset of the slot on their account too, and says so', async () => {
            const host = await render({ active: 1, started: [1, 2] }, null, { account: true });
            resetActive.mockResolvedValue('reset');
            const button = resetButton(host);
            expect(button.getAttribute('aria-disabled')).toBeNull();
            expect(host.querySelector('#save-reset-status')?.textContent).toContain('on this device and on your account');

            button.click();
            await TestBed.inject(ApplicationRef).whenStable();

            expect(open).toHaveBeenCalledWith(
                ResetSaveDialogComponent,
                expect.objectContaining({ data: expect.objectContaining({ slot: 1, otherSlot: 2, account: true }) }),
                { prompt: true },
            );
            expect(resetActive).toHaveBeenCalledTimes(1);
            // The page reloads; what is said meanwhile is that it is erasing.
            expect(host.querySelector('[role="status"]')?.textContent).toContain('Erasing Slot 1');
        });

        it('tells a signed-in player nothing was erased anywhere when the server did not answer', async () => {
            const host = await render(undefined, null, { account: true });
            resetButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(resetActive).toHaveBeenCalledTimes(1);
            const status = host.querySelector('[role="status"]')?.textContent ?? '';
            expect(status).toContain('nothing was erased, on this device or on your account');
        });

        it('says the save changed elsewhere when the reset was refused as superseded', async () => {
            const host = await render(undefined, null, { account: true });
            resetActive.mockResolvedValue('superseded');
            resetButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(host.querySelector('[role="status"]')?.textContent).toContain('changed in another tab or on another device');
        });

        it('says nothing was erased when api-time has no reset route yet', async () => {
            const host = await render(undefined, null, { account: true });
            resetActive.mockResolvedValue('unavailable');
            resetButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(host.querySelector('[role="status"]')?.textContent).toContain('the server cannot reset a save yet');
        });

        it('points a signed-in player to Discord once the server has no reset route, the button still findable', async () => {
            const host = await render(undefined, null, { resetBlock: 'signedIn' });
            const button = resetButton(host);
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(button.disabled).toBe(false);
            expect(button.getAttribute('aria-describedby')).toBe('save-reset-status save-reset-block');
            expect(host.querySelector('#save-reset-block')?.textContent).toContain('Discord');

            button.click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(open).not.toHaveBeenCalled();
            expect(resetActive).not.toHaveBeenCalled();
            expect(host.querySelector('[role="status"]')?.textContent).toContain('Discord');
        });

        it('is refused, with the switch\'s reason, during a dungeon run', async () => {
            const host = await render(undefined, 'inRun');
            const button = resetButton(host);
            expect(button.getAttribute('aria-describedby')).toBe('save-reset-status save-slots-block');
            button.click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(open).not.toHaveBeenCalled();
            expect(host.querySelector('[role="status"]')?.textContent).toContain('Finish or leave the dungeon');
        });
    });
});
