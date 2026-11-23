import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it } from 'vitest';

import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { View3dLabelComponent, type View3dLabelKind } from './view-3d-label.component';

@Component({
    imports: [View3dLabelComponent],
    template: `<app-view-3d-label [kind]="kind()" [text]="text()" [x]="x()" [y]="y()" [fade]="fade()" [inPane]="inPane()" />`,
})
class HostComponent {
    readonly kind = signal<View3dLabelKind>('prompt');
    readonly text = signal('[E] Your Door');
    readonly x = signal(120);
    readonly y = signal(80);
    readonly fade = signal(1);
    readonly inPane = signal(false);
}

/**
 * The 3D views' one label (owner 2026-11-20: the room's "[E] Your Door" and
 * the camp's "For sale" signs did not match the HUD). What it owns: the key
 * drawn as a glyph for the device the player used last, the words without
 * the 2D prompt's bracket, the host's place and fade, and its size and
 * motion settings. Where it is hung is the views' (their own specs).
 */
describe('View3dLabelComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render() {
        TestBed.configureTestingModule({ imports: [HostComponent] });
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const host = () => {
            fixture.detectChanges();
            return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-view-3d-label')!;
        };
        const glyph = () => host().querySelector<HTMLElement>('lib-game-glyph');
        const words = () => host().querySelector('.words')?.textContent;
        return {
            fixture,
            host,
            glyph,
            words,
            parent: fixture.componentInstance,
            device: TestBed.inject(InputDeviceService),
            bindings: TestBed.inject(InputBindingsService),
            ui: TestBed.inject(UiSettingsService),
        };
    }

    it("draws a prompt's key as a key cap beside its words, and drops the 2D bracket", () => {
        const { glyph, words } = render();
        expect(words()).toBe('Your Door');
        expect(glyph()?.textContent?.trim()).toBe('E');
        expect(glyph()?.getAttribute('data-kind')).toBe('key');
        // The words already say what it does: the glyph is decorative.
        expect(glyph()?.getAttribute('aria-hidden')).toBe('true');
    });

    it("switches the glyph to the device the player used last: the pad's button, then the touch deck's", () => {
        const { glyph, words, device, parent } = render();
        device.use('gamepad');
        // The 2D prompt rewrites its bracket for the pad; the words are the same.
        parent.text.set('[Ⓧ] Your Door');
        expect(words()).toBe('Your Door');
        // HOME_INTERACT's pad button is X, the left face button: drawn in the
        // printing of the pad in hand (a position diamond before any is known).
        expect(glyph()?.getAttribute('data-kind')).toBe('face');
        expect(glyph()?.getAttribute('data-face')).toBe('west');
        expect(glyph()?.hasAttribute('data-touch')).toBe(false);
        device.use('touch');
        parent.text.set(device.boundWorldPrompt('Your Door', INPUT_ACTIONS.HOME_INTERACT));
        // Touch never draws a key cap (operator 2026-11-23: "[E] To Pokémon
        // Square" on a phone): the label is not a control, so it names the
        // deck's own button, lettered X as the deck letters it, never the
        // generic diamond the lib draws with no pad in hand.
        expect(glyph()?.hasAttribute('hidden')).toBe(false);
        expect(glyph()?.hasAttribute('data-touch')).toBe(true);
        expect(glyph()?.getAttribute('data-kind')).toBe('face');
        expect(glyph()?.getAttribute('data-family')).toBe('xbox');
        expect(glyph()?.textContent?.trim()).toBe('X');
        expect(words()).toBe('Your Door');
        device.use('keyboard');
        expect(glyph()?.hasAttribute('hidden')).toBe(false);
        expect(glyph()?.textContent?.trim()).toBe('E');
        expect(glyph()?.getAttribute('data-kind')).toBe('key');
    });

    it("draws the deck button a remap gives the prompt's action on touch, and nothing when no button is bound", () => {
        const { glyph, bindings, device } = render();
        device.use('touch');
        bindings.setBinding(INPUT_ACTIONS.HOME_INTERACT, { keys: ['k'], buttons: [LibGamepadButton.B] });
        expect(glyph()?.textContent?.trim()).toBe('B');
        bindings.setBinding(INPUT_ACTIONS.HOME_INTERACT, { buttons: [] });
        expect(glyph()?.hasAttribute('hidden')).toBe(true);
    });

    it("follows a remap of the prompt's action at once", () => {
        const { glyph, bindings, device } = render();
        bindings.setBinding(INPUT_ACTIONS.HOME_INTERACT, { keys: ['k'], buttons: [LibGamepadButton.B] });
        expect(glyph()?.textContent?.trim()).toBe('K');
        device.use('gamepad');
        expect(glyph()?.getAttribute('data-face')).toBe('east');
    });

    it('draws no key on a sign or a name, and keeps their words whole', () => {
        const { glyph, words, host, parent } = render();
        parent.kind.set('sign');
        parent.text.set('[New] For sale: plot 3');
        expect(glyph()).toBeNull();
        expect(words()).toBe('[New] For sale: plot 3');
        expect(host().getAttribute('data-kind')).toBe('sign');
        parent.kind.set('name');
        parent.text.set('Table');
        expect(glyph()).toBeNull();
        expect(host().getAttribute('data-kind')).toBe('name');
    });

    it('is a visual twin only: aria-hidden, no role, nothing live', () => {
        const { host } = render();
        expect(host().getAttribute('aria-hidden')).toBe('true');
        expect(host().hasAttribute('role')).toBe(false);
        expect(host().querySelector('[aria-live], [role]')).toBeNull();
    });

    it('hangs from its point in whole px, and shows its distance fade as opacity', () => {
        const { host, parent } = render();
        expect([host().style.left, host().style.top]).toEqual(['120px', '80px']);
        expect(host().style.opacity).toBe('');
        parent.fade.set(0.4);
        expect(host().style.opacity).toBe('0.4');
        parent.x.set(300);
        expect(host().style.left).toBe('300px');
    });

    it("binds the canvas-label floor times the player's text size, and marks the editor's zoomed pane", () => {
        const { host, parent, ui } = render();
        expect(host().style.getPropertyValue('--view3d-label-floor')).toBe(`${BALANCE.canvasTextMinCssPx}px`);
        ui.setScale(1.5);
        expect(host().style.getPropertyValue('--view3d-label-floor')).toBe(`${BALANCE.canvasTextMinCssPx * 1.5}px`);
        expect(host().classList.contains('in-pane')).toBe(false);
        parent.inPane.set(true);
        expect(host().classList.contains('in-pane')).toBe(true);
    });

    it('holds still under reduced motion: no fade-in, no eased fade', () => {
        const { host, ui } = render();
        ui.setReduceMotion(false);
        expect(host().classList.contains('still')).toBe(false);
        ui.setReduceMotion(true);
        expect(host().classList.contains('still')).toBe(true);
    });
});
