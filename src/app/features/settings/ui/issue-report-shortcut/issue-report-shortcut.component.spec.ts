import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BugReportService } from '../../services/bug-report/bug-report.service';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import { activeGamepad, padButtonPressed } from '../../../../shared/lib/input/gamepad-poll';
import { TouchControlsComponent } from '../../../dungeon/ui/touch-controls/touch-controls.component';
import { IssueReportShortcutComponent } from './issue-report-shortcut.component';
import { provideIssueReportDialog } from '../dialog/issue-report-dialog/issue-report-dialog.component';

const SELECT = LibGamepadButton.SELECT;
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('issue report inputs', () => {
    let fixture: ComponentFixture<IssueReportShortcutComponent>;
    let dialogs: DialogService;
    let pad: LibGamepadService;
    let current: Gamepad;
    let origin: HTMLButtonElement;
    let restoreGeometry: () => void;
    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');

    beforeEach(() => {
        // jsdom has no layout: CDK otherwise considers every control hidden
        // and focuses the container instead of testing the initial target.
        const geometry = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1);
        restoreGeometry = () => geometry.mockRestore();
        current = fakeGamepad();
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [current] });
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                // The dialog prepares its preview on open; these specs read only focus.
                { provide: BugReportService, useValue: { prepare: () => { throw new Error('not in this spec'); } } },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                provideIssueReportDialog(),
            ],
        });
        fixture = TestBed.createComponent(IssueReportShortcutComponent);
        fixture.componentRef.setInput('binding', { keys: ['f8'], buttons: [SELECT] });
        fixture.componentRef.setInput('blocked', false);
        fixture.componentRef.setInput('padClaimed', false);
        fixture.detectChanges();
        dialogs = TestBed.inject(DialogService);
        pad = TestBed.inject(LibGamepadService);
        origin = document.createElement('button');
        document.body.append(origin);
        origin.focus();
    });

    afterEach(() => {
        dialogs.closeAll();
        TestBed.resetTestingModule();
        origin.remove();
        restoreGeometry();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else Reflect.deleteProperty(navigator, 'getGamepads');
    });

    function key(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
        document.activeElement!.dispatchEvent(event);
        return event;
    }

    function frame(pressed: boolean): void {
        current = fakeGamepad(pressed ? { [SELECT]: 1 } : {});
        pad['poll']();
    }

    it('opens on the configured key, focuses the message, and restores focus when closed', async () => {
        expect(key('F8').defaultPrevented).toBe(true);
        await settle();
        expect(document.activeElement?.id).toBe('issue-report-message');
        dialogs.closeAll();
        await settle();
        expect(document.activeElement).toBe(origin);
    });

    it('uses updated bindings and ignores repeats, composition and modified keys', () => {
        fixture.componentRef.setInput('binding', { keys: ['f9'], buttons: [SELECT] });
        fixture.detectChanges();
        for (const event of [key('F8'), key('F9', { repeat: true }), key('F9', { isComposing: true }), key('F9', { ctrlKey: true })]) {
            expect(event.defaultPrevented).toBe(false);
        }
        expect(dialogs.hasOpenDialogs()).toBe(false);
        key('F9');
        expect(dialogs.hasOpenDialogs()).toBe(true);
    });

    it('opens from a physical SELECT while leaving the gameplay pad readable', () => {
        frame(false);
        frame(true);
        expect(dialogs.hasOpenDialogs()).toBe(true);
        expect(padButtonPressed(activeGamepad(), SELECT)).toBe(true);
    });

    it('opens from the Angular virtual pad event stream', () => {
        pad.setVirtualButton(SELECT, true);
        expect(dialogs.hasOpenDialogs()).toBe(true);
        pad.setVirtualButton(SELECT, false);
    });

    it('leaves SELECT to chat, menus, home undo and rhythm, including held presses after leaving', () => {
        fixture.componentRef.setInput('padClaimed', true);
        fixture.detectChanges();
        frame(true);
        expect(dialogs.hasOpenDialogs()).toBe(false);
        fixture.componentRef.setInput('padClaimed', false);
        fixture.detectChanges();
        frame(true);
        expect(dialogs.hasOpenDialogs()).toBe(false);
        frame(false);
        frame(true);
        expect(dialogs.hasOpenDialogs()).toBe(true);
    });

    it('does not act while a surface is blocked or a modal holds input', () => {
        fixture.componentRef.setInput('blocked', true);
        fixture.detectChanges();
        key('F8');
        frame(true);
        expect(dialogs.hasOpenDialogs()).toBe(false);
        fixture.componentRef.setInput('blocked', false);
        fixture.detectChanges();
        const release = dialogs.holdModal();
        expect(key('F8').defaultPrevented).toBe(false);
        release();
        expect(dialogs.hasOpenDialogs()).toBe(false);
    });

    it.each(['input', 'textarea', 'select'])('does not interrupt a focused %s by key, pad or direct touch request', tag => {
        const field = document.createElement(tag);
        document.body.append(field);
        field.focus();
        try {
            expect(key('F8').defaultPrevented).toBe(false);
            frame(true);
            expect(TestBed.inject(IssueReportInputService).open()).toBe(false);
            expect(dialogs.hasOpenDialogs()).toBe(false);
        } finally { field.remove(); }
    });

    it('provides a named native touch button whose tap opens the dialog', async () => {
        const touch = TestBed.createComponent(TouchControlsComponent);
        touch.detectChanges();
        const root = touch.nativeElement as HTMLElement;
        const button = root.querySelector<HTMLButtonElement>('button.report')!;
        expect(button.getAttribute('aria-label')).toBe('story.issueReport.open');
        const start = new Event('touchstart', { bubbles: true, cancelable: true });
        button.dispatchEvent(start);
        expect(start.defaultPrevented).toBe(false); // native click survives the virtual deck
        button.focus();
        button.click();
        await settle();
        expect(document.activeElement?.id).toBe('issue-report-message');
        dialogs.closeAll();
        await settle();
        expect(document.activeElement).toBe(button);
        touch.destroy();
    });
});
