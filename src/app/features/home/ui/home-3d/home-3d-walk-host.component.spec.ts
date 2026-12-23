import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { Home3dWalkHostComponent } from './home-3d-walk-host.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ISSUE_REPORT_DIALOG } from '../../../../core/dialogs/issue-report.dialog';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';

async function render() {
    const open = signal(true);
    const offered = signal(false);
    const binding = signal('Shift+H');
    const detach = vi.fn();
    const input = vi.fn(() => binding());
    const boundPrompt = vi.fn((label: string) => (binding() ? `[${binding()}] ${label}` : label));
    const walk = { isOpen: open, offered, interrupted: signal(false), attach: () => detach, to3d: vi.fn(), contextLost: vi.fn(), dismissInterruption: vi.fn(),
        fail: vi.fn(), viewReady: vi.fn() };
    const dialogs = { openDialog: vi.fn(), hasOpenDialogs: () => false, claimInput: vi.fn(() => () => undefined) };
    TestBed.configureTestingModule({
        imports: [Home3dWalkHostComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: Home3dWalkService, useValue: walk },
            { provide: InputDeviceService, useValue: { binding: input, boundPrompt, device: signal('touch') } },
            { provide: DialogService, useValue: dialogs },
            { provide: ONLINE_FEATURES, useValue: true },
            { provide: InputBindingsService, useValue: { keysFor: () => ['j'] } },
            { provide: TranslationService, useValue: { instant: (key: string, params?: { binding: string }) => `${key}${params ? ` ${params.binding}` : ''}` } },
        ],
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(Home3dWalkHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const mounted = () => {
        fixture.componentInstance['mounted']();
        fixture.detectChanges();
    };
    return { fixture, open, offered, binding, input, boundPrompt, detach, el, mounted, walk, dialogs };
}

/** The game's one HUD dock, beside the host as phaser-game.component.html mounts it. */
function renderDock() {
    const fixture = TestBed.createComponent(HudDockComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, buttons: () => Array.from(el.querySelectorAll<HTMLButtonElement>('button')) };
}

describe('Home3dWalkHostComponent', () => {
    let restoreMetadata: () => void;
    beforeAll(() => { restoreMetadata = skipDeferredMetadata(Home3dWalkHostComponent); });
    afterAll(() => restoreMetadata());
    afterEach(() => TestBed.resetTestingModule());

    it('a chunk that will not load falls back by itself: no button to press, nothing stored', async () => {
        const { fixture, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Error);
        await fixture.whenStable();
        expect(walk.fail).toHaveBeenCalledExactlyOnceWith('chunk');
    });

    it('shows no "Press J … to return to 2D" hint once the view has mounted, and stores no record of one (owner 2026-11-23)', async () => {
        const { el, mounted } = await render();
        const before = localStorage.length;
        mounted();
        expect(el.querySelector('.walk-hint')).toBeNull();
        expect(el.textContent).not.toContain('walk-hint');
        expect(localStorage.length).toBe(before);
    });

    it('sets its own text colour, since #game-container gives it none', async () => {
        const { fixture, open, el, walk } = await render();
        const [block] = await fixture.getDeferBlocks();
        await block.render(DeferBlockState.Loading);
        // Not the browser's black: nothing above the host sets a colour.
        expect(getComputedStyle(el).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(el.querySelector('[role="status"]')!).color).toBe('rgb(255, 255, 255)');
        open.set(false);
        walk.interrupted.set(true);
        fixture.detectChanges();
        expect(getComputedStyle(el.querySelector('[role="alert"]')!).color).toBe('rgb(255, 255, 255)');
    });

    it('the 2D-only notice after a failure: the room line, Report a bug, try 3D again or only dismiss it (owner 2026-12-21)', async () => {
        const { fixture, open, offered, el, walk, dialogs } = await render();
        open.set(false);
        offered.set(true);
        walk.interrupted.set(true);
        fixture.detectChanges();
        const alerts = el.querySelectorAll('[role="alert"]');
        expect(alerts).toHaveLength(1);
        expect(alerts[0].querySelector('p')?.textContent).toBe('story.home.view3d.only-2d.room-failed');
        const button = (command: string) => alerts[0].querySelector<HTMLButtonElement>(`button[data-command="${command}"]`)!;
        const [retry, dismiss, report] = [button('retry'), button('dismiss'), button('report')];
        expect(report.textContent?.trim()).toBe('story.issueReport.open');
        report.click();
        expect(dialogs.openDialog).toHaveBeenCalledExactlyOnceWith(ISSUE_REPORT_DIALOG);
        expect(retry.textContent?.trim()).toBe('story.home.view3d.retry');
        expect(dismiss.textContent?.trim()).toBe('story.home.view3d.fallback-dismiss');
        // Not a dialog: it takes no focus from the walker's keys.
        expect(el.contains(document.activeElement)).toBe(false);
        dismiss.click();
        expect(walk.dismissInterruption).toHaveBeenCalledOnce();
        expect(walk.to3d).not.toHaveBeenCalled();
        retry.click();
        expect(walk.to3d).toHaveBeenCalledOnce();
    });

    it('where the device cannot draw 3D the notice has no retry: the device line, Report a bug and dismiss', async () => {
        const { fixture, open, el, walk } = await render();
        open.set(false);
        walk.interrupted.set(true);
        fixture.detectChanges();
        const alert = el.querySelector('[role="alert"]')!;
        expect(alert.querySelector('p')?.textContent).toBe('story.home.view3d.only-2d.room');
        expect(Array.from(alert.querySelectorAll('button')).map(b => b.getAttribute('data-command'))).toEqual(['report', 'dismiss']);
    });

    it('a successful mount meets the mount deadline; an unsuccessful one never does', async () => {
        const { mounted, walk, open, fixture } = await render();
        mounted();
        expect(walk.viewReady).toHaveBeenCalledOnce();
        open.set(false);
        fixture.detectChanges();
        mounted();
        expect(walk.viewReady).toHaveBeenCalledOnce();
    });

    it('puts "3D view" in the HUD dock only while the room is in 2D and could be in 3D; nothing there leads to 2D', async () => {
        const { fixture, open, offered, binding, boundPrompt, el, walk } = await render();
        const dock = renderDock();
        const settle = () => {
            fixture.detectChanges();
            dock.fixture.detectChanges();
        };
        expect(dock.buttons(), 'walking in 3D').toHaveLength(0);
        open.set(false);
        settle();
        expect(dock.buttons(), 'a device that cannot draw it').toHaveLength(0);
        offered.set(true);
        settle();
        const [button] = dock.buttons();
        expect(dock.buttons()).toHaveLength(1);
        expect(el.querySelector('.walk-toggle'), 'drawn by the dock, not in the stage').toBeNull();
        expect(button.classList).toContain('walk-toggle');
        // Named by the words alone; the key in front of them is a hint.
        expect(button.getAttribute('aria-label')).toBe('story.home.view3d.to-3d');
        expect(button.getAttribute('aria-keyshortcuts')).toBe('J');
        expect(boundPrompt).toHaveBeenCalledWith('story.home.view3d.to-3d', INPUT_ACTIONS.HOME_VIEW_3D);
        expect(button.textContent?.trim()).toBe('[Shift+H] story.home.view3d.to-3d');
        binding.set('L3');
        settle();
        expect(button.textContent?.trim()).toBe('[L3] story.home.view3d.to-3d');
        binding.set('');
        settle();
        expect(button.textContent?.trim()).toBe('story.home.view3d.to-3d');
        button.click();
        expect(walk.to3d).toHaveBeenCalledOnce();
        open.set(true);
        settle();
        expect(dock.buttons()).toHaveLength(0);
    });

    it('detaches when the host is destroyed', async () => {
        const { fixture, detach, mounted } = await render();
        mounted();
        fixture.destroy();
        expect(detach).toHaveBeenCalledOnce();
    });
});
