import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { EMPTY, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { StoryTextDialogComponent, type StoryLine, type StorySceneSkip } from './story-text-dialog.component';

/**
 * The scene Skip (`StoryTextData.sceneSkip`): the button the square's
 * reward scenes carry on every line (doc 82 §8). A click, Enter on the
 * focused button, or the pad's START tells the caller and ends the batch
 * being read; anywhere else a press still reads on.
 */

function render(lines: (string | StoryLine)[], sceneSkip?: StorySceneSkip) {
    const close = vi.fn();
    const pad = new Subject<{ type: string; action: string }>();
    const registerAction = vi.fn();
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines, managed: true, sceneSkip } },
            { provide: DialogRef, useValue: { close, keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => pad } },
        ],
    });
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = () => host.querySelector<HTMLButtonElement>('[data-scene-skip]');
    return { fixture, host, close, pad, registerAction, button, box: fixture.componentInstance };
}

function sceneSkip(): StorySceneSkip & { skip: Mock<() => void> } {
    return { label: 'Skip the thank-yous', padHint: 'START: skip the thank-yous', skip: vi.fn<() => void>() };
}

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('the story box: a scene Skip', () => {
    it('shows no Skip without one', () => {
        const view = render(['Thank you!']);
        expect(view.button()).toBeNull();
        expect(view.registerAction).not.toHaveBeenCalledWith('storySceneSkip', expect.anything());
    });

    it('is a real, focusable game button labeled by the caller, on every line', () => {
        const skip = sceneSkip();
        const view = render(['Thank you!', 'Take this!'], skip);
        const button = view.button()!;
        expect(button.tagName).toBe('BUTTON');
        expect(button.hasAttribute('libgamebtn')).toBe(true);
        expect(button.textContent?.trim()).toBe('Skip the thank-yous');
        button.focus();
        expect(document.activeElement).toBe(button);
    });

    it('a click tells the caller, ends the batch at once and closes the box', async () => {
        const skip = sceneSkip();
        const view = render(['Thank you!', 'Take this!'], skip);
        const batch = view.box.batch();
        view.button()!.click();
        expect(skip.skip).toHaveBeenCalledOnce();
        expect(view.close).toHaveBeenCalledOnce();
        await expect(batch).resolves.toEqual({});
    });

    it('Enter on the focused Skip is the button\'s own: the box does not read on under it', () => {
        const skip = sceneSkip();
        const view = render(['Thank you!', 'Take this!'], skip);
        const button = view.button()!;
        button.focus();
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        button.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(skip.skip).not.toHaveBeenCalled();
    });

    it("the pad's START presses it while the box has focus", () => {
        const skip = sceneSkip();
        const view = render(['Thank you!'], skip);
        expect(view.registerAction).toHaveBeenCalledWith('storySceneSkip', expect.anything());
        view.button()!.focus();
        view.pad.next({ type: 'down', action: 'storySceneSkip' });
        expect(skip.skip).toHaveBeenCalledOnce();
        expect(view.close).toHaveBeenCalledOnce();
    });

    it('START does nothing while focus is elsewhere', () => {
        const skip = sceneSkip();
        const view = render(['Thank you!'], skip);
        const outside = document.createElement('button');
        document.body.append(outside);
        outside.focus();
        view.pad.next({ type: 'down', action: 'storySceneSkip' });
        expect(skip.skip).not.toHaveBeenCalled();
    });
});
