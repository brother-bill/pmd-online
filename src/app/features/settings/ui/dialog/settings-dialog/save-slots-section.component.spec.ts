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
import { SaveFileService, type SaveFileDownload, type SetAsideCopy } from '../../../services/save-file.service';
import type { SaveFileRead } from '../../../lib/save-file';
import type { SaveFileLoadOutcome } from '../../../services/save-slots.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Record<string, unknown>;

/** The English row for `key`, with `{{param}}`s filled the way the real service does. */
function english(key: string, params: Record<string, unknown> = {}): string {
    let node: unknown = en;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

describe('Settings → Save slots', () => {
    let confirm: ReturnType<typeof vi.fn>;
    let open: ReturnType<typeof vi.fn>;
    let stub: ReturnType<typeof saveSlotsStub>;
    let switchTo: ReturnType<typeof vi.fn<(slot: 1 | 2) => Promise<boolean>>>;
    let resetActive: ReturnType<typeof vi.fn<() => Promise<SaveResetOutcome>>>;
    let loadFile: ReturnType<typeof vi.fn<(blob: PmdSaveBlob) => Promise<SaveFileLoadOutcome>>>;
    let files: {
        downloadBlock: ReturnType<typeof vi.fn>;
        download: ReturnType<typeof vi.fn<() => Promise<SaveFileDownload>>>;
        read: ReturnType<typeof vi.fn<(file: Blob) => Promise<SaveFileRead>>>;
        setAside: ReturnType<typeof vi.fn<() => SetAsideCopy | null>>;
        downloadSetAside: ReturnType<typeof vi.fn<() => Promise<string>>>;
    };
    /** The copy this device put aside in the slot in use, as `SaveFileService.setAside` reads it. */
    let aside: SetAsideCopy | null = null;

    async function render(
        pointer?: SaveSlotPointer,
        block: SaveSlotSwitchBlock | null = null,
        options: {
            resetBlock?: SaveSlotResetBlock | null;
            accountBackup?: boolean;
            account?: boolean;
            registeredLeftBehind?: number;
            heldByOtherSlot?: readonly string[];
            sosRunDungeons?: string[];
        } = {},
    ): Promise<HTMLElement> {
        stub = saveSlotsStub({ ...(pointer ? { pointer } : {}), block, ...options });
        switchTo = vi.fn((_slot: 1 | 2) => Promise.resolve(false));
        resetActive = vi.fn((): Promise<SaveResetOutcome> => Promise.resolve('failed'));
        stub.switchTo = switchTo;
        stub.resetActive = resetActive;
        loadFile = vi.fn((_blob: PmdSaveBlob): Promise<SaveFileLoadOutcome> => Promise.resolve('loaded'));
        stub.loadFile = loadFile;
        files = {
            downloadBlock: vi.fn(() => (block === 'inRun' ? null : block)),
            download: vi.fn(() => Promise.resolve({ name: 'pmd-online-team-ember-2026-12-03.json', signed: false })),
            read: vi.fn((_file: Blob): Promise<SaveFileRead> => Promise.resolve({ ok: false, reason: 'unreadable' })),
            setAside: vi.fn(() => aside),
            downloadSetAside: vi.fn(() => Promise.resolve('pmd-online-team-fresh-2026-12-04.json')),
        };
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
                { provide: SaveFileService, useValue: files },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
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
        aside = null;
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

    describe('the save as a file', () => {
        const BLOB = { profile: { teamName: 'Team Tide' } } as unknown as PmdSaveBlob;
        const downloadButton = (host: HTMLElement) =>
            host.querySelector<HTMLButtonElement>('[data-testid="save-file-download"] button')!;
        const loadButton = (host: HTMLElement) =>
            host.querySelector<HTMLButtonElement>('[data-testid="save-file-load"] button')!;
        const status = (host: HTMLElement) => host.querySelector('[role="status"]')?.textContent ?? '';

        /** Pick `name` in the browser's picker: the input's change, as the browser fires it. */
        async function pick(host: HTMLElement, name = 'save.json'): Promise<void> {
            const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
            Object.defineProperty(input, 'files', { value: [new File(['{}'], name)], configurable: true });
            input.dispatchEvent(new Event('change'));
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
            await TestBed.inject(ApplicationRef).whenStable();
        }

        it('offers both as real buttons naming the slot in use, the picker a hidden input out of the tab order', async () => {
            const host = await render({ active: 2, started: [1, 2] });
            expect(downloadButton(host).textContent).toContain('Download save');
            expect(downloadButton(host).hasAttribute('libgamebtn')).toBe(true);
            expect(downloadButton(host).getAttribute('aria-describedby')).toBe('save-download-status');
            expect(host.querySelector('#save-download-status')?.textContent).toContain('Slot 2');
            expect(loadButton(host).textContent).toContain('Load save file');
            expect(loadButton(host).getAttribute('aria-describedby')).toBe('save-load-status');
            expect(host.querySelector('#save-load-status')?.textContent).toContain('Replaces Slot 2');
            const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
            expect(input.tabIndex).toBe(-1);
            expect(input.getAttribute('aria-hidden')).toBe('true');
        });

        it('downloads the slot in use and says the file\'s name, and that this device\'s copy is unsigned', async () => {
            const host = await render();
            downloadButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(files.download).toHaveBeenCalledTimes(1);
            expect(status(host)).toContain('Your save was downloaded as pmd-online-team-ember-2026-12-03.json from this device\'s copy.');
            expect(status(host)).toContain('not signed by the server');
        });

        it('says when the file is the one the server signed', async () => {
            const host = await render();
            files.download.mockResolvedValue({ name: 'pmd-online-team-ember-2026-12-03.json', signed: true });
            downloadButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(status(host)).toContain(
                'Your save was downloaded as pmd-online-team-ember-2026-12-03.json, signed by the server as your account\'s save.',
            );
        });

        it('says so when the download fails', async () => {
            const host = await render();
            files.download.mockRejectedValue(new Error('no'));
            downloadButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(status(host)).toContain('could not be downloaded');
        });

        it('downloads during a dungeon run, but not from the story browser\'s stand-in save', async () => {
            let host = await render(undefined, 'inRun');
            expect(downloadButton(host).getAttribute('aria-disabled')).toBeNull();
            expect(loadButton(host).getAttribute('aria-disabled')).toBe('true');
            expect(loadButton(host).getAttribute('aria-describedby')).toBe('save-load-status save-slots-block');
            TestBed.resetTestingModule();

            host = await render(undefined, 'storyDev');
            expect(downloadButton(host).getAttribute('aria-disabled')).toBe('true');
            downloadButton(host).click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(files.download).not.toHaveBeenCalled();
            expect(status(host)).toContain("Leave the story browser's dev save");
        });

        it('opens the browser\'s picker from the button, and not while a load is refused', async () => {
            const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
            try {
                let host = await render();
                loadButton(host).click();
                expect(click).toHaveBeenCalledTimes(1);
                TestBed.resetTestingModule();

                host = await render(undefined, 'inRun');
                loadButton(host).click();
                await TestBed.inject(ApplicationRef).whenStable();
                expect(click).toHaveBeenCalledTimes(1);
                expect(status(host)).toContain('Finish or leave the dungeon');
            } finally {
                click.mockRestore();
            }
        });

        it.each([
            ['newer', 'from a newer version of the game'],
            ['invalid', 'damaged or incomplete'],
            ['notSave', 'not a PMD Online save file'],
            ['unreadable', 'could not be read as a save'],
            ['tooLarge', 'too large to be a save'],
        ] as const)('refuses a %s file in words, asks nothing and changes nothing', async (reason, words) => {
            const host = await render();
            files.read.mockResolvedValue({ ok: false, reason });
            await pick(host);
            expect(status(host)).toContain(words);
            expect(status(host)).toContain('Nothing changed.');
            expect(confirm).not.toHaveBeenCalled();
            expect(loadFile).not.toHaveBeenCalled();
        });

        it('asks before replacing the slot, naming it, both teams and the file\'s day, focus on Cancel; then loads', async () => {
            const host = await render();
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            await pick(host);
            expect(files.read).toHaveBeenCalledWith(expect.objectContaining({ name: 'save.json' }));
            expect(confirm).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'Load this save into Slot 1?',
                    body: 'Team Tide from the file (downloaded 2026-11-30) replaces Team Ember, the save in Slot 1 on this device. The game then restarts.',
                    note: expect.stringContaining('Slot 2 and your settings are not changed'),
                    confirmLabel: 'Load into Slot 1',
                    cancelLabel: 'Cancel',
                    defaultTo: 'cancel',
                }),
            );
            expect(loadFile).toHaveBeenCalledWith(BLOB);
            expect(status(host)).toContain('Loading the save file, then restarting.');
        });

        it('tells a signed-in player the account\'s copy of the slot is replaced too', async () => {
            const host = await render(undefined, null, { account: true });
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            await pick(host);
            expect(confirm).toHaveBeenCalledWith(
                expect.objectContaining({ note: expect.stringContaining('Slot 1 on your account becomes this save too') }),
            );
        });

        it('says first how many registered Pokémon the file leaves on the account that registered them (player report 2026-12-12)', async () => {
            const host = await render(undefined, null, { account: true, registeredLeftBehind: 3 });
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            await pick(host);
            const body = (confirm.mock.calls[0]?.[0] as { body: string }).body;
            expect(body).toContain('replaces Team Ember');
            expect(body).toContain('3 registered Pokémon in this save will not come along. They stay on the account they were registered on.');
            expect(body).toContain("#feedback forum on Bill's server");
            expect(loadFile).toHaveBeenCalledWith(BLOB);
        });

        it('says nothing of registered Pokémon when none would stay behind', async () => {
            const host = await render(undefined, null, { account: true });
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            await pick(host);
            expect((confirm.mock.calls[0]?.[0] as { body: string }).body).not.toContain('registered');
        });

        it('changes nothing when the player says no', async () => {
            confirm.mockResolvedValue(false);
            const host = await render();
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            await pick(host);
            expect(confirm).toHaveBeenCalled();
            expect(loadFile).not.toHaveBeenCalled();
        });

        describe('a file holding Pokémon the other slot already has (owner 2026-12-28)', () => {
            const shared = {
                ...BLOB,
                profile: { ...BLOB.profile, heroRosterId: 'hero', storyFlags: {} },
                roster: [{ id: 'hero', partySlot: 0 }, { id: 'a', partySlot: 1 }, { id: 'b', partySlot: -1 }],
            } as unknown as PmdSaveBlob;
            const body = () => (confirm.mock.calls[0]?.[0] as { body: string }).body;

            async function picked(heldByOtherSlot: readonly string[], sosRunDungeons: string[] = []): Promise<HTMLElement> {
                const host = await render(undefined, null, { heldByOtherSlot, sosRunDungeons });
                files.read.mockResolvedValue({ ok: true, blob: shared, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
                await pick(host);
                return host;
            }

            it('warns before anything is loaded, and loads the file without them on a yes', async () => {
                await picked(['a', 'b']);
                expect(body()).toContain('2 Pokémon in this file are already in Slot 2. They stay there, and this save loads without them.');
                expect(body()).not.toContain('hero');
                expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
                expect(loadFile.mock.calls[0]![0].roster.map(entry => entry.id)).toEqual(['hero']);
            });

            it('has its own line for one, and says when that is the hero', async () => {
                await picked(['hero']);
                expect(body()).toContain('1 Pokémon in this file is already in Slot 2. It stays there, and this save loads without it.');
                expect(body()).toContain("That includes the file's hero, so another Pokémon from the file becomes the hero.");
                expect(loadFile.mock.calls[0]![0].roster).toMatchObject([{ id: 'a', partySlot: 0 }, { id: 'b' }]);
            });

            it('names an expedition that sent an SOS, which the file replaces, and still loads on a yes', async () => {
                await picked([], ['magma-cavern']);
                expect(body()).toContain('If you load this file, your SOS expedition in Magma Cavern and its bag will be gone.');
                expect(loadFile).toHaveBeenCalledOnce();
            });

            it('changes nothing on Cancel', async () => {
                confirm.mockResolvedValue(false);
                await picked(['a']);
                expect(confirm).toHaveBeenCalledTimes(1);
                expect(loadFile).not.toHaveBeenCalled();
            });

            it('refuses a file with nobody left to load, in words, and asks nothing', async () => {
                const host = await picked(['hero', 'a', 'b']);
                expect(status(host)).toContain('Every Pokémon in that file is already in Slot 2, so there is no team to load. Nothing changed.');
                expect(confirm).not.toHaveBeenCalled();
                expect(loadFile).not.toHaveBeenCalled();
            });

            it('loads the very file, with no warning, when they share none', async () => {
                await picked([]);
                expect(body()).not.toContain('already in Slot');
                expect(loadFile.mock.calls[0]![0]).toBe(shared);
            });
        });

        it('says nothing changed when the load is refused after the question', async () => {
            const host = await render();
            files.read.mockResolvedValue({ ok: true, blob: BLOB, teamName: 'Team Tide', exportedAt: '2026-11-30T12:00:00.000Z' });
            loadFile.mockResolvedValue('refused');
            await pick(host);
            expect(status(host)).toContain('The save file could not be loaded right now. Nothing changed.');
        });
    });

    describe('Download set-aside save (the copy "Use the cloud save" promises)', () => {
        const setAsideButton = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('.save-file-set-aside');
        const status = (host: HTMLElement) => host.querySelector('[role="status"]')?.textContent ?? '';

        it('is not offered while nothing was put aside', async () => {
            const host = await render();
            expect(setAsideButton(host)).toBeNull();
        });

        it('names the copy, the day and the slot, and downloads it as a real button', async () => {
            aside = { blob: {} as PmdSaveBlob, setAsideAt: new Date(2026, 11, 4, 9).toISOString(), teamName: 'Team Fresh' };
            const host = await render({ active: 2, started: [1, 2] });
            const button = setAsideButton(host)!;
            expect(button.textContent).toContain('Download set-aside save');
            expect(button.hasAttribute('libgamebtn')).toBe(true);
            expect(button.getAttribute('aria-describedby')).toBe('save-set-aside-status');
            const detail = host.querySelector('#save-set-aside-status')?.textContent ?? '';
            expect(detail).toContain('Team Fresh');
            expect(detail).toContain('2026-12-04');
            expect(detail).toContain('Slot 2');

            button.click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(files.downloadSetAside).toHaveBeenCalledTimes(1);
            expect(status(host)).toContain('Your save was downloaded as pmd-online-team-fresh-2026-12-04.json.');
        });

        it('is offered during a dungeon run too: it is a copy on the side, not the save in play', async () => {
            aside = { blob: {} as PmdSaveBlob, setAsideAt: '', teamName: '' };
            const host = await render(undefined, 'inRun');
            expect(setAsideButton(host)?.getAttribute('aria-disabled')).toBeNull();
            files.downloadSetAside.mockRejectedValue(new Error('no'));
            setAsideButton(host)!.click();
            await TestBed.inject(ApplicationRef).whenStable();
            expect(status(host)).toContain('could not be downloaded');
        });
    });
});
