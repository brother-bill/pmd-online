import { Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { LibGameMenuComponent, LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { holdPad, rendered } from '../../../../testing/hold-confirm';
import { DialogService } from './dialog.service';

/** One press of Escape or B closes one thing, however long it is held. */

@Component({ template: `<button type="button">ok</button>` })
class PlainDialogComponent {}

/** A dialog whose list answers Escape itself, as the move relearner's does. */
@Component({
    imports: [LibGameMenuComponent],
    template: `<lib-game-menu [options]="[{ label: 'Tackle' }]" [gamepadEnabled]="false" (back)="back()" />`,
})
class MenuDialogComponent {
    private readonly ref = inject(DialogRef);
    private readonly dialogs = inject(DialogService);

    back(): void {
        if (!this.dialogs.escapeWasForAnother(this.ref)) this.ref.close();
    }
}

describe('DialogService: a held Escape or B', () => {
    let service: DialogService;
    let closed: string[];

    beforeEach(() => {
        vi.useFakeTimers();
        // The real pad service: its repeat of a held button or key is the subject.
        TestBed.configureTestingModule({
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        service = TestBed.inject(DialogService);
        closed = [];
    });

    afterEach(() => {
        service.closeAll();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    function open(name: string, component: typeof PlainDialogComponent | typeof MenuDialogComponent = PlainDialogComponent): void {
        service.open<unknown>(component).closed.subscribe(() => closed.push(name));
    }

    function escape(type: 'keydown' | 'keyup', repeat = false): void {
        const event = new KeyboardEvent(type, { key: 'Escape', repeat, bubbles: true, cancelable: true });
        // CDK reads the code.
        Object.defineProperty(event, 'keyCode', { value: 27 });
        (document.activeElement ?? document.body).dispatchEvent(event);
    }

    /** As a browser plays it: the press, half a second, then a repeat every 50ms; not let go. */
    async function holdEscape(): Promise<void> {
        escape('keydown');
        for (let waited = 0; waited < 500; waited += 50) await rendered();
        for (let i = 0; i < 30; i++) {
            escape('keydown', true);
            await rendered();
        }
    }

    function listen(target: Document | Window, heard: (event: KeyboardEvent) => void): void {
        target.addEventListener('keydown', heard as EventListener);
        onTestFinished(() => target.removeEventListener('keydown', heard as EventListener));
    }

    it('an Escape that opens a dialog does not close it again, and the next press does', async () => {
        // The restaurant's pause: the scene hears the key after the dialog layer.
        listen(window, event => {
            if (!event.repeat && !service.hasOpenDialogs() && closed.length === 0) open('pause');
        });
        await holdEscape();
        expect(closed).toEqual([]);
        escape('keyup');
        escape('keydown');
        expect(closed).toEqual(['pause']);
    });

    it('Escape closes the top dialog only, then the next one on the next press', async () => {
        open('under');
        open('over');
        await holdEscape();
        expect(closed).toEqual(['over']);
        escape('keyup');
        await holdEscape();
        expect(closed).toEqual(['over', 'under']);
    });

    it('Escape is pressed again even when letting it go was never heard (another window had the focus)', async () => {
        open('under');
        open('over');
        await holdEscape();
        escape('keydown');
        expect(closed).toEqual(['over', 'under']);
    });

    it('an Escape that closed the last dialog says nothing more to what is behind it', async () => {
        const behind: boolean[] = [];
        open('only');
        listen(window, event => behind.push(event.repeat));
        await holdEscape();
        expect(closed).toEqual(['only']);
        // The press itself, and none of its repeats.
        expect(behind).toEqual([false]);
        escape('keyup');
        await holdEscape();
        // With no dialog in it the key is the game's, repeats and all.
        expect(behind).toHaveLength(32);
    });

    it('Escape does not go on into the list of the dialog underneath', async () => {
        open('list', MenuDialogComponent);
        await rendered();
        open('over');
        await holdEscape();
        expect(closed).toEqual(['over']);
        escape('keyup');
        await rendered();
        escape('keydown');
        expect(closed).toEqual(['over', 'list']);
    });

    it('B closes the top dialog only, then the next one on the next press', async () => {
        open('under');
        open('over');
        await holdPad(LibGamepadButton.B);
        expect(closed).toEqual(['over']);
        await holdPad(LibGamepadButton.B);
        expect(closed).toEqual(['over', 'under']);
    });

    it('B closes the prompt over a claimed panel and leaves the panel to the next press', async () => {
        const cancel = vi.fn();
        onTestFinished(service.claimInput({ element: document.createElement('div'), cancel }));
        open('prompt');
        await holdPad(LibGamepadButton.B);
        expect(closed).toEqual(['prompt']);
        expect(cancel).not.toHaveBeenCalled();
        await holdPad(LibGamepadButton.B);
        expect(cancel).toHaveBeenCalledOnce();
    });

    it('a B that opens a dialog does not close it again, and the next press does', async () => {
        const pad = TestBed.inject(LibGamepadService);
        pad.registerAction('sceneOpens', { gamepad: { buttons: [LibGamepadButton.B] }, repeat: false });
        const scene = pad.onAction('sceneOpens').subscribe(() => {
            if (closed.length === 0 && !service.hasOpenDialogs()) open('pause');
        });
        onTestFinished(() => scene.unsubscribe());
        await holdPad(LibGamepadButton.B);
        expect(closed).toEqual([]);
        await holdPad(LibGamepadButton.B);
        expect(closed).toEqual(['pause']);
    });
});
