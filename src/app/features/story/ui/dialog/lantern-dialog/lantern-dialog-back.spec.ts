import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdPad, pressEscape, rendered } from '../../../../../../testing/hold-confirm';
import { makeElementsVisible } from '../../../../../../testing/fakes/offset-parent';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { lanternPickerGroups } from '../../../lib/lantern-wall';
import { LanternWallService } from '../../../services/lantern-wall.service';
import { StoryStateService } from '../../../services/story-state.service';
import { LanternDialogComponent } from './lantern-dialog.component';

/**
 * The lantern dialog under the real dialog layer and the real pad service,
 * which both hear a press the picker's lists hear: one B or Escape is one
 * page back, and one d-pad step is one row.
 */
describe('LanternDialogComponent: one press is one step', () => {
    const write = vi.fn(async () => 'written' as const);
    const closed = vi.fn();

    let restoreLayout: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        restoreLayout = makeElementsVisible();
        write.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: LanternWallService,
                    useValue: { today: () => '2026-12-16', own: async () => null, townsfolk: async () => [], wall: async () => null, write },
                },
                { provide: StoryStateService, useValue: { storyParams: async () => ({}), cast: async () => null } },
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.useRealTimers();
        restoreLayout();
        TestBed.resetTestingModule();
    });

    async function open(mode: 'wall' | 'pick'): Promise<void> {
        closed.mockClear();
        TestBed.inject(DialogService).open(LanternDialogComponent, { data: { mode } }).closed.subscribe(closed);
        await rendered();
        await rendered();
    }

    const pane = () => document.querySelector<HTMLElement>('app-lantern-dialog')!;
    const rows = () => [...pane().querySelectorAll<HTMLButtonElement>('lib-game-menu button')];
    const active = () => rows().findIndex(row => row.classList.contains('active'));
    /** What the page's first row says, or null on the wall. */
    const page = () => rows()[0]?.textContent?.trim() ?? null;
    const tap = (button: number) => holdPad(button, 50);

    async function press(row: HTMLButtonElement): Promise<void> {
        row.click();
        await rendered();
    }

    const [first] = lanternPickerGroups();

    for (const [name, back] of [
        ['B', () => tap(LibGamepadButton.B)],
        ['a held B', () => holdPad(LibGamepadButton.B)],
        ['Escape', pressEscape],
    ] as const) {
        it(`${name} goes from the words to the headings to the wall, and closes from there`, async () => {
            await open('wall');
            await press([...pane().querySelectorAll('button')].find(b => b.textContent?.includes('wall.write'))!);
            const headings = page();
            expect(headings).not.toBeNull();
            await press(rows()[0]!);
            expect(page()).not.toBe(headings);
            await back();
            expect(closed).not.toHaveBeenCalled();
            expect(page()).toBe(headings);
            await back();
            expect(closed).not.toHaveBeenCalled();
            expect(page()).toBeNull();
            await back();
            expect(closed).toHaveBeenCalledOnce();
        });
    }

    it('B from the headings closes a picker that opened on them, writing nothing', async () => {
        await open('pick');
        await tap(LibGamepadButton.B);
        expect(closed).toHaveBeenCalledOnce();
        expect(write).not.toHaveBeenCalled();
    });

    it('one d-pad step is one row, and A picks the row it is on, once', async () => {
        await open('pick');
        expect(active()).toBe(0);
        await tap(LibGamepadButton.DPAD_DOWN);
        expect(active()).toBe(1);
        await tap(LibGamepadButton.DPAD_UP);
        expect(active()).toBe(0);
        await tap(LibGamepadButton.A);
        expect(rows()).toHaveLength(first!.words.length);
        await tap(LibGamepadButton.DPAD_DOWN);
        await tap(LibGamepadButton.A);
        expect(write).toHaveBeenCalledExactlyOnceWith(first!.words[1]);
    });

    it('the d-pad reaches the buttons under the list, left or right', async () => {
        await open('pick');
        await tap(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement?.closest('.actions')).not.toBeNull();
    });
});
