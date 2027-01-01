import { NgSwitch, NgSwitchCase } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { decorateEntry, type DecorateEntry, type HouseDoor } from '../../lib/decorate-entry';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomeSongService } from '../../services/home-song.service';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { HomeEntryComponent } from './home-entry.component';

interface PadEvent { readonly type: 'down' | 'up'; readonly action: string; readonly device: LibGamepadInputDevice; readonly button: number }

/** The pad as the component uses it: actions registered by name, presses heard by the buttons on them. */
class FakePad {
    readonly registered = new Map<string, readonly number[]>();
    private readonly events = new Subject<PadEvent>();
    buttonEvents = () => this.events.asObservable();
    registerAction = (action: string, routes: { gamepad: { buttons: number[] } }) => { this.registered.set(action, routes.gamepad.buttons); };
    unregisterAction = (action: string) => { this.registered.delete(action); };
    send(type: 'down' | 'up', button: number): void {
        for (const [action, buttons] of [...this.registered]) {
            if (buttons.includes(button)) this.events.next({ type, action, device: LibGamepadInputDevice.GAMEPAD, button });
        }
    }
    press(button: number): void {
        this.send('down', button);
        this.send('up', button);
    }
}

/** `HomeEditorStore` as the component reads it. */
function fakeStore() {
    const door = signal<HouseDoor | null>(null);
    const doorNotice = signal<{ key: string; params?: Record<string, string>; seq: number } | null>(null);
    const walkIn = vi.fn();
    return {
        door,
        doorNotice,
        walkIn,
        entry: (): DecorateEntry => decorateEntry(door()),
        insideHouse: () => door()?.place === 'room',
        reconciliationNotice: signal<{ key: string; params?: Record<string, string> } | null>(null),
        pressDecorate: vi.fn(() => {
            const entry = decorateEntry(door());
            if (entry.kind === 'blocked') doorNotice.set({ key: 'story.home.editor.no-room', seq: 1 });
            else if (entry.kind === 'walk-in') walkIn();
            return entry.kind !== 'hidden';
        }),
    };
}

function setup(open = false) {
    const store = fakeStore();
    const pad = new FakePad();
    const dialogs = { hasOpenDialogs: vi.fn(() => open), handledPadPress: () => false, open: vi.fn() };
    TestBed.configureTestingModule({ providers: [
        { provide: HomeEditorStore, useValue: store },
        { provide: LibGamepadService, useValue: pad },
        { provide: DialogService, useValue: dialogs },
        { provide: TranslationService, useValue: keyEchoTranslation() },
    ] });
    return { store, pad, dialogs };
}

function mount(open = false) {
    const parts = setup(open);
    const fixture = TestBed.createComponent(HomeEntryComponent);
    const dock = TestBed.createComponent(HudDockComponent);
    const root = dock.nativeElement as HTMLElement;
    const sync = () => {
        fixture.detectChanges();
        dock.detectChanges();
    };
    sync();
    return {
        ...parts, root, sync, host: fixture.nativeElement as HTMLElement,
        labels: () => [...root.querySelectorAll('.dock-button')].map(button => button.textContent?.trim()),
        decorate: () => root.querySelector<HTMLButtonElement>('.dock-button.decorate'),
        press(key: string, init: KeyboardEventInit = {}) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
            document.body.dispatchEvent(event);
            sync();
            return event;
        },
    };
}

const CAMP: HouseDoor = { place: 'yard', access: 'open' };
const TENT: HouseDoor = { place: 'yard', access: 'tent' };
const ROOM: HouseDoor = { place: 'room', access: 'open' };

describe('HomeEntryComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:input-bindings');
    });

    it('on my own camp: Decorate goes in by click, F and Y, once a press, and Residents is not offered', () => {
        const ui = mount();
        ui.store.door.set(CAMP);
        ui.sync();
        expect(ui.labels()).toEqual(['[F] story.home.editor.action.decorate']);
        expect(ui.decorate()!.getAttribute('aria-disabled')).toBeNull();
        ui.decorate()!.click();
        expect(ui.press('f').defaultPrevented).toBe(true);
        ui.pad.press(LibGamepadButton.Y);
        expect(ui.store.walkIn).toHaveBeenCalledTimes(3);
        // Held: swallowed, and no second press.
        expect(ui.press('f', { repeat: true }).defaultPrevented).toBe(true);
        ui.pad.send('down', LibGamepadButton.Y);
        ui.pad.send('down', LibGamepadButton.Y);
        expect(ui.store.walkIn).toHaveBeenCalledTimes(4);
    });

    it('the song at home is the last button wherever the home is mine, opens the choice, and goes on a visit', () => {
        const ui = mount();
        ui.store.door.set(ROOM);
        const open = vi.fn();
        const leave = TestBed.inject(HomeSongService).setOpener(open);
        ui.sync();
        expect(ui.labels()).toEqual(['[G] story.home.residents.title', '[M] story.home.song.title']);
        ui.root.querySelector<HTMLButtonElement>('[data-testid="home-song"]')!.click();
        expect(open).toHaveBeenCalledOnce();
        TestBed.inject(InputDeviceService).use('gamepad');
        ui.sync();
        expect(ui.labels()[1]).toBe('[R↓] story.home.song.title');
        // A tent, or a build with nothing to furnish: no Decorate, no Residents, and still the song.
        ui.store.door.set(null);
        ui.sync();
        expect(ui.root.querySelectorAll('.dock-button')).toHaveLength(1);
        // The camp's 3D row holds it while that is up.
        const panel = TestBed.inject(View3dHudPanelService);
        panel.hold(true);
        ui.sync();
        expect(ui.labels()).toEqual([]);
        panel.hold(false);
        leave();
        ui.sync();
        expect(ui.labels()).toEqual([]);
    });

    it('outside my tent: Decorate stays reachable, aria-disabled, and a press says why beside it', () => {
        const ui = mount();
        ui.store.door.set(TENT);
        ui.sync();
        const button = ui.decorate()!;
        expect(button.disabled).toBe(false);
        expect(button.tabIndex).toBe(0);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(ui.root.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent?.trim()).toBe('story.home.editor.no-room');
        expect(ui.root.querySelector('.dock-notice')).toBeNull();
        button.click();
        ui.sync();
        const notice = ui.root.querySelector('.dock-notice');
        expect(notice?.getAttribute('role')).toBe('status');
        expect(notice?.textContent?.trim()).toBe('story.home.editor.no-room');
    });

    it('while the 3D camp\'s own row draws Decorate the dock draws none, but a refused press\'s line still docks and F still works', () => {
        const ui = mount();
        ui.store.door.set(CAMP);
        const panel = TestBed.inject(View3dHudPanelService);
        panel.hold(true);
        ui.sync();
        expect(ui.labels()).toEqual([]);
        ui.press('f');
        expect(ui.store.walkIn).toHaveBeenCalledOnce();
        ui.store.door.set(TENT);
        ui.press('f');
        expect(ui.decorate()).toBeNull();
        expect(ui.root.querySelector('.dock-notice')?.textContent?.trim()).toBe('story.home.editor.no-room');
        panel.hold(false);
        ui.sync();
        expect(ui.decorate()).not.toBeNull();
    });

    it('in the plain room: Residents alone, by click and by the pad, named by the device in hand', () => {
        const ui = mount();
        ui.store.door.set(ROOM);
        ui.sync();
        expect(ui.labels()).toEqual(['[G] story.home.residents.title']);
        const input = TestBed.inject(InputDeviceService);
        input.use('gamepad');
        ui.sync();
        expect(ui.labels()).toEqual(['[Ⓐ] story.home.residents.title']);
        input.use('touch');
        ui.sync();
        expect(ui.labels()).toEqual(['story.home.residents.title']);
        ui.root.querySelector<HTMLButtonElement>('.dock-button')!.click();
        ui.pad.press(LibGamepadButton.A);
        expect(ui.dialogs.open).toHaveBeenCalledTimes(2);
        expect(ui.press('f').defaultPrevented, 'no Decorate in here').toBe(false);
    });

    it('on somebody else\'s ground: nothing in the dock, and neither key nor pad does anything', () => {
        const ui = mount();
        expect(ui.root.querySelectorAll('.hud-dock-item')).toHaveLength(0);
        expect(ui.press('f').defaultPrevented).toBe(false);
        ui.pad.press(LibGamepadButton.A);
        expect(ui.dialogs.open).not.toHaveBeenCalled();
    });

    it('stands down under an open dialog', () => {
        const ui = mount(true);
        ui.store.door.set(CAMP);
        ui.press('f');
        ui.pad.press(LibGamepadButton.Y);
        expect(ui.store.pressDecorate).not.toHaveBeenCalled();
    });

    it('lets go of focus after a mouse press, so Space is the walk\'s again, and keeps a keyboard\'s (WCAG 2.4.3)', () => {
        const ui = mount();
        ui.store.door.set(CAMP);
        ui.sync();
        document.body.append(ui.root);
        const button = ui.decorate()!;
        button.focus();
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        expect(document.activeElement).toBe(document.body);
        button.focus();
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        expect(document.activeElement).toBe(button);
        ui.root.remove();
    });

    it('answers to the key and the button the player chose', () => {
        const ui = mount();
        ui.store.door.set(CAMP);
        const bindings = TestBed.inject(InputBindingsService);
        bindings.setBinding(INPUT_ACTIONS.HOME_EDITOR, { keys: ['k'] });
        ui.sync();
        ui.press('f');
        expect(ui.store.walkIn).not.toHaveBeenCalled();
        ui.press('k');
        expect(ui.store.walkIn).toHaveBeenCalledOnce();
    });

    it('says how many pieces a loaded home sent back to storage', () => {
        const ui = mount();
        expect(ui.host.querySelector('.reconciliation-notice')).toBeNull();
        ui.store.reconciliationNotice.set({ key: 'story.home.editor.reconciled', params: { count: '2' } });
        ui.sync();
        const notice = ui.host.querySelector('.reconciliation-notice')!;
        expect(notice.textContent).toContain('story.home.editor.reconciled');
        expect(notice.getAttribute('role')).toBe('status');
    });

    it('keeps the pad\'s buttons across the overlay\'s swap from the room to the camp', () => {
        // `base-ui-overlay.component.html` mounts one copy per scene key, and
        // the incoming copy is built BEFORE the outgoing one, whose teardown
        // unregisters the actions by name.
        @Component({
            imports: [NgSwitch, NgSwitchCase, HomeEntryComponent],
            template: `<ng-container [ngSwitch]="key()"><app-home-entry *ngSwitchCase="'plot'" /><app-home-entry *ngSwitchCase="'room'" /></ng-container>`,
        })
        class OverlaySwitch {
            readonly key = signal<'plot' | 'room'>('room');
        }
        const { store, pad } = setup();
        const overlay = TestBed.createComponent(OverlaySwitch);
        overlay.detectChanges();
        store.door.set(CAMP);
        overlay.componentInstance.key.set('plot');
        overlay.detectChanges();
        pad.press(LibGamepadButton.Y);
        expect(store.walkIn).toHaveBeenCalledOnce();
    });
});
