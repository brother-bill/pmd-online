import Phaser from 'phaser';
import { BALANCE } from '../../../config/balance.config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TutorialSkipControlsService } from '../../../../core/services/tutorial-skip/tutorial-skip-controls.service';
import { TutorialSkipService } from '../../../../core/services/tutorial-skip/tutorial-skip.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { EMPTY, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { driveInputDevice } from '../../../../../testing/input-device-drive';
import { StoryTextDialogComponent, type StoryLine, type StoryTextData } from './story-text-dialog.component';

const CHOICE_LINE = { text: '', choice: {
    id: 'go', options: [{ key: 'yes', label: 'Go' }, { key: 'no', label: 'Stay' }],
} };

function render(lines: (string | StoryLine)[] = [CHOICE_LINE], extra: Partial<StoryTextData> = {}) {
    const eligible = signal(true), busy = signal(false), menuOpen = signal(false);
    const request = vi.fn(async () => undefined), close = vi.fn();
    const openMenu = vi.fn(() => menuOpen.set(true)), closeMenu = vi.fn(() => menuOpen.set(false));
    const pad = new Subject<{ type: string; action: string }>();
    const unregisterAction = vi.fn();
    TestBed.configureTestingModule({ imports: [StoryTextDialogComponent], providers: [
        { provide: DIALOG_DATA, useValue: { lines, tutorialSkip: { eligible, busy, menuOpen, request, openMenu, closeMenu }, ...extra } },
        { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
        { provide: PortraitLoaderService, useValue: {} },
        { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
        { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction, buttonEvents: () => pad } },
    ] });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const advance = () => {
        // The first press finishes the typewriter, the second turns the line.
        host.querySelector<HTMLElement>('.story-body')!.click(); host.querySelector<HTMLElement>('.story-body')!.click();
        fixture.detectChanges();
    };
    const skipButtons = () => host.querySelectorAll<HTMLButtonElement>('[data-tutorial-skip]');
    return { fixture, host, eligible, busy, menuOpen, request, close, pad, unregisterAction, openMenu, closeMenu, advance, skipButtons };
}

afterEach(() => TestBed.resetTestingModule());

describe('owned tutorial skip inside the story focus trap', () => {
    it('offers a native focusable action without changing or choosing the story options', () => {
        const view = render();
        const skip = view.host.querySelector<HTMLButtonElement>('[data-tutorial-skip]')!;
        skip.focus();
        expect(document.activeElement).toBe(skip);
        skip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(view.close).not.toHaveBeenCalled();
        skip.click();
        expect(view.request).toHaveBeenCalledOnce();
        expect([...view.host.querySelectorAll('.choice-option')].map(row => row.textContent?.trim())).toEqual(['▶ Go', 'Stay']);
        expect(view.close).not.toHaveBeenCalled();
    });

    it('does not consume Tab used to move through real dialog buttons', () => {
        const view = render();
        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        view.host.querySelector('[data-tutorial-skip]')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(view.request).not.toHaveBeenCalled();
    });

    it('START exposes the skip-only menu within this dialog and cancellation keeps the choice', () => {
        const view = render();
        view.host.querySelector<HTMLButtonElement>('.choice-option')!.focus();
        view.pad.next({ type: 'down', action: 'tutorialStorySkipMenu' });
        view.fixture.detectChanges();
        expect(view.menuOpen()).toBe(true);
        const buttons = view.host.querySelectorAll<HTMLButtonElement>('[data-tutorial-skip]');
        expect(buttons).toHaveLength(2);
        buttons[1]!.click();
        expect(view.menuOpen()).toBe(false);
        expect(view.request).not.toHaveBeenCalled();
        expect(view.close).not.toHaveBeenCalled();
        view.fixture.destroy();
        expect(view.unregisterAction).toHaveBeenCalledExactlyOnceWith('tutorialStorySkipMenu');
    });

    it('does not advance the underlying choice while the owned warning is pending', () => {
        const view = render();
        view.busy.set(true);
        view.fixture.detectChanges();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(view.close).not.toHaveBeenCalled();
        expect(view.host.querySelector<HTMLButtonElement>('[data-tutorial-skip]')!.disabled).toBe(true);
        view.eligible.set(false);
        view.fixture.detectChanges();
        expect(view.host.querySelector('[data-tutorial-skip]')).toBeNull();
    });
});

describe('the START hint under the ▼ follows the device the player last used', () => {
    it('shows for a pad button edge only, never for a connected pad beside the mouse', () => {
        const view = render();
        const drive = driveInputDevice();
        drive.idlePad();
        drive.mouseMove();
        view.fixture.detectChanges();
        const hint = () => view.host.querySelector('.tutorial-pad-hint')?.textContent?.trim() ?? null;
        expect(hint()).toBeNull();
        expect(view.skipButtons()).toHaveLength(1);
        drive.padEdge();
        view.fixture.detectChanges();
        expect(hint()).toBe('story.tutorial.skip.padHint');
        drive.keyDown();
        view.fixture.detectChanges();
        expect(hint()).toBeNull();
        expect(view.skipButtons()).toHaveLength(1);
    });
});

describe('the in-box skip is offered once per scene', () => {
    it('shows on the first line of a multi-line scene and not on its later lines', () => {
        const view = render(['one', 'two', 'three']);
        expect(view.skipButtons()).toHaveLength(1);
        view.advance();
        expect(view.skipButtons()).toHaveLength(0);
        expect(view.host.textContent).not.toContain('story.tutorial.skip.padHint');
        view.advance();
        expect(view.skipButtons()).toHaveLength(0);
        // START no longer opens an in-box menu the box is not showing.
        view.host.querySelector<HTMLButtonElement>('.advance-hint')!.focus();
        expect(view.host.contains(document.activeElement)).toBe(true);
        view.pad.next({ type: 'down', action: 'tutorialStorySkipMenu' });
        expect(view.openMenu).not.toHaveBeenCalled();
    });

    it('leaves the shared action alone, so the options-menu rows still offer it', () => {
        const view = render(['one', 'two']);
        view.advance();
        expect(view.skipButtons()).toHaveLength(0);
        expect(view.eligible()).toBe(true);
        expect(view.openMenu).not.toHaveBeenCalled();
        expect(view.closeMenu).not.toHaveBeenCalled();
        expect(view.request).not.toHaveBeenCalled();
    });

    it('a menu opened on the first line stays until it is answered', () => {
        const view = render(['one', 'two']);
        view.pad.next({ type: 'down', action: 'tutorialStorySkipMenu' });
        expect(view.openMenu).not.toHaveBeenCalled(); // focus is not in the box yet
        view.skipButtons()[0]!.focus();
        view.pad.next({ type: 'down', action: 'tutorialStorySkipMenu' });
        view.fixture.detectChanges();
        expect(view.skipButtons()).toHaveLength(2);
        view.advance();
        expect(view.skipButtons()).toHaveLength(2);
        view.skipButtons()[1]!.click();
        view.fixture.detectChanges();
        expect(view.skipButtons()).toHaveLength(0);
    });

    it('a later batch read in the same box is the same scene, so it does not offer again', () => {
        const view = render(['one'], { managed: true });
        expect(view.skipButtons()).toHaveLength(1);
        void view.fixture.componentInstance.play(['next beat', 'and on']);
        view.fixture.detectChanges();
        expect(view.skipButtons()).toHaveLength(0);
    });

    it('a box continuing a scene that already offered it shows none, even on its first line', () => {
        const view = render(['later box'], { tutorialSkipOffered: true });
        expect(view.skipButtons()).toHaveLength(0);
    });

    it('a new scene offers it again on its first line', () => {
        const first = render(['one', 'two']);
        first.advance();
        expect(first.skipButtons()).toHaveLength(0);
        first.fixture.destroy(); TestBed.resetTestingModule();
        expect(render(['new scene', 'more']).skipButtons()).toHaveLength(1);
    });
});

describe('tutorial skip through the actual CDK dialog and pad dispatcher', () => {
    it('pad A opens the owned warning on Cancel, then a fresh A cancels without choosing the story', async () => {
        const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
        const geometry = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 1 });
        let now = 50000;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
        const begin = vi.fn();
        TestBed.configureTestingModule({ providers: [
            { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => buttons } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: () => false } },
            { provide: DatabaseService, useValue: { saveGeneration: 0 } },
            { provide: TutorialSkipService, useValue: { begin } },
        ] });
        const dialogs = TestBed.inject(DialogService), controls = TestBed.inject(TutorialSkipControlsService);
        const settle = async () => { TestBed.tick(); await new Promise(resolve => setTimeout(resolve, 0)); TestBed.tick(); };
        try {
            controls.register({ scene: { events: new Phaser.Events.EventEmitter() } as Phaser.Scene,
                isActive: () => true, eligible: () => true, admit: () => true,
                capture: () => ({ id: crypto.randomUUID(), money: 0, goods: [], members: [] }),
                retire: vi.fn(), restore: vi.fn(), routeHome: vi.fn(async () => undefined) });
            const story = dialogs.open(StoryTextDialogComponent, { data: { lines: [{ text: '', choice: {
                id: 'go', options: [{ key: 'go', label: 'Go' }, { key: 'stay', label: 'Stay' }],
            } }], tutorialSkip: controls.action } });
            const closed = vi.fn(); story.closed.subscribe(closed);
            await settle();
            document.querySelector<HTMLButtonElement>('[data-tutorial-skip]')!.focus();
            buttons.next({ action: 'pmdDialogConfirm', type: 'down' });
            await settle();
            const prompts = document.querySelectorAll('cdk-dialog-container');
            expect(prompts).toHaveLength(2);
            const prompt = prompts[1]!;
            expect(prompt.getAttribute('role')).toBe('alertdialog');
            expect(document.activeElement?.textContent).toContain('story.tutorial.skip.cancel');
            expect(closed).not.toHaveBeenCalled();
            buttons.next({ action: 'pmdDialogConfirm', type: 'up' });
            now += BALANCE.confirmGraceMs + 1;
            buttons.next({ action: 'pmdDialogConfirm', type: 'down' });
            await settle();
            expect(controls.busy()).toBe(false);
            expect(begin).not.toHaveBeenCalled();
            expect(closed).not.toHaveBeenCalled();
            expect(document.querySelectorAll('.choice-option')).toHaveLength(2);
        } finally {
            dialogs.closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
            TestBed.resetTestingModule(); clock.mockRestore();
            if (geometry) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', geometry);
            else Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
        }
    });
});
