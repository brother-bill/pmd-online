import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import type { RhythmResult } from '../lib/rhythm-scoring';
import type { RhythmLobby } from '../services/rhythm-session.service';
import { RhythmService, type RhythmPhase, type RhythmSyncStatus } from '../services/rhythm.service';
import { RhythmOverlayComponent } from './rhythm-overlay.component';

/**
 * The dance floor's panels under an open dialog (a party invite, a notice):
 * each waits for it to close before it takes the focus and the pad, and the
 * press that closes the dialog does nothing to the panel or the song behind
 * it. The Colosseum's are `colosseum-panels-under-dialog.spec.ts`. The
 * dialog layer and the gamepad service are the real ones.
 */

@Component({
    standalone: true,
    template: `<button type="button" class="dialog-one">one</button><button type="button" class="dialog-two">two</button>`,
})
class TwoButtonDialogComponent {}

const RESULT: RhythmResult = {
    chartId: 'spec-chart',
    tally: { perfect: 8, great: 2, good: 1, miss: 1, stray: 0, skipped: 0 },
    score: 1234,
    maxCombo: 10,
    accuracy: 0.86,
    grade: 'a',
    fullCombo: false,
    money: 120,
    noteCount: 12,
};
const LOBBY: RhythmLobby = {
    runId: 'run-1',
    chartId: 'stadium-rave',
    state: 'open',
    members: [{ peerId: 'peer-self', name: null, ready: false, self: true, host: true }],
    capacity: 8,
    startAtMs: null,
    playing: false,
};

function fakeRhythm() {
    const phase = signal<RhythmPhase>('idle');
    const songMs = signal(0);
    return {
        phase,
        songMs,
        drawMs: songMs,
        syncStatus: signal<RhythmSyncStatus>({ kind: 'off' }),
        lobby: signal<RhythmLobby | null>(null),
        result: signal<RhythmResult | null>(null),
        roomRun: signal(null),
        chartId: signal('stadium-rave'),
        resultRunId: signal(null),
        activeRun: signal(null),
        participants: signal([]),
        peerHits: signal(new Map()),
        chart: signal(null),
        notes: signal([]),
        snapshot: signal(null),
        message: signal(''),
        active: computed(() => phase() !== 'idle'),
        running: computed(() => phase() === 'leadIn' || phase() === 'playing'),
        floorCompany: () => 0,
        isPartyMate: () => true,
        nudge: () => null,
        padNudge: () => null,
        sendNudge: () => false,
        nudgeWaitMs: () => 0,
        close: vi.fn(() => phase.set('idle')),
        quit: vi.fn(async () => undefined),
        press: vi.fn(),
        retryAudio: vi.fn(),
    };
}
type FakeRhythm = ReturnType<typeof fakeRhythm>;

/** Each panel, and the words on the button it gives the focus to. */
const PANELS: [string, string, (rhythm: FakeRhythm) => void][] = [
    ['the results', 'story.rhythm.ui.again', r => { r.result.set(RESULT); r.phase.set('results'); }],
    ['the error panel', 'story.rhythm.ui.leave', r => r.phase.set('error')],
    ['the joining panel\'s Start the music', 'story.rhythm.sync.startMusic', r => { r.syncStatus.set({ kind: 'blocked' } as RhythmSyncStatus); r.phase.set('loading'); }],
    ['the star\'s choices', 'story.rhythm.lobby.open', r => r.phase.set('choose')],
    ['the lobby', 'story.rhythm.lobby.ready', r => { r.lobby.set(LOBBY); r.phase.set('lobby'); }],
];

describe('the dance floor\'s panels under an open dialog', () => {
    let rhythm: FakeRhythm;
    let dialogs: DialogService;
    let pad: LibGamepadService;
    let undoVisible: () => void;

    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            TestBed.tick();
            await new Promise<void>(resolve => setTimeout(resolve));
        }
    };
    const press = (button: number) => {
        pad.setVirtualButton(button, true);
        pad.setVirtualButton(button, false);
    };
    const escape = (init: KeyboardEventInit = {}) =>
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true, ...init }));
    const focused = () => document.activeElement?.textContent?.trim();
    const openDialog = async (disableClose = false) => {
        const ref = dialogs.open(TwoButtonDialogComponent, { disableClose });
        await settle();
        document.querySelector<HTMLElement>('.dialog-one')!.focus();
        return ref;
    };

    beforeEach(async () => {
        undoVisible = makeElementsVisible();
        rhythm = fakeRhythm();
        TestBed.configureTestingModule({
            providers: [
                { provide: RhythmService, useValue: rhythm as unknown as RhythmService },
                { provide: InputDeviceService, useValue: { choose: (keyboard: string) => keyboard, device: () => 'gamepad', padGlyph: () => '' } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
        pad = TestBed.inject(LibGamepadService);
        const fixture = TestBed.createComponent(RhythmOverlayComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.autoDetectChanges();
        await settle();
    });

    afterEach(() => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        undoVisible();
        document.body.innerHTML = '';
    });

    describe.each(PANELS)('%s', (_name, first, appear) => {
        it('leaves the focus and the pad with the dialog, and has both once that closes', async () => {
            const ref = await openDialog();
            appear(rhythm);
            await settle();
            expect(focused()).toBe('one');
            press(LibGamepadButton.DPAD_DOWN);
            expect(focused()).toBe('two');
            ref.close();
            await settle();
            expect(focused()).toBe(first);
            press(LibGamepadButton.B);
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('takes both at once with no dialog up, and not again as one closes over it', async () => {
            appear(rhythm);
            await settle();
            expect(focused()).toBe(first);
            press(LibGamepadButton.DPAD_UP);
            const walked = document.activeElement;
            const ref = await openDialog();
            ref.close();
            await settle();
            expect(document.activeElement).toBe(walked);
        });

        it('is not left by the B that closes the dialog, held on, nor by its Escape', async () => {
            await openDialog();
            appear(rhythm);
            await settle();
            vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
            try {
                pad.setVirtualButton(LibGamepadButton.B, true);
                expect(dialogs.hasOpenDialogs()).toBe(false);
                TestBed.tick();
                vi.advanceTimersByTime(3000);
                pad.setVirtualButton(LibGamepadButton.B, false);
            } finally {
                vi.useRealTimers();
            }
            expect(rhythm.close).not.toHaveBeenCalled();
            await openDialog();
            escape();
            expect(dialogs.hasOpenDialogs()).toBe(false);
            expect(rhythm.close).not.toHaveBeenCalled();
            await settle();
            escape();
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });
    });

    it('the Escape that closes a dialog does not end the song, and the next one does', async () => {
        rhythm.phase.set('playing');
        await settle();
        await openDialog();
        escape();
        expect(dialogs.hasOpenDialogs()).toBe(false);
        expect(rhythm.quit).not.toHaveBeenCalled();
        escape({ repeat: true });
        expect(rhythm.quit).not.toHaveBeenCalled();
        escape();
        expect(rhythm.quit).toHaveBeenCalledTimes(1);
    });

    it('Escape on a dialog that will not close does not end the song behind it', async () => {
        rhythm.phase.set('playing');
        await settle();
        await openDialog(true);
        escape();
        expect(dialogs.hasOpenDialogs()).toBe(true);
        expect(rhythm.quit).not.toHaveBeenCalled();
    });
});
