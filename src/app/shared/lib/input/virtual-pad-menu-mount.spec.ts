import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    ApplicationRef,
    Component,
    EnvironmentInjector,
    createComponent,
    signal,
    type ComponentRef,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { config as rxjsConfig } from 'rxjs';
import {
    LibGameMenuComponent,
    LibGamepadButton,
    LibGamepadService,
    type LibGameMenuOption,
} from '@singularity/ngx-ui';
import { activeGamepad, padButtonPressed } from './gamepad-poll';
import { setVirtualButton, setVirtualPadEnabled } from './virtual-pad';

/**
 * The lib-game-menu NG0950 regression, as pmd-online wires it.
 *
 * A screen action on A (a station prompt, a HUD row) whose subscriber opens
 * a dialog holding a `<lib-game-menu [options]>` mounts that menu in the
 * middle of the press that opened it. The menu is constructed (subscribed to
 * the pad, confirm registered on A) before its first check binds
 * `[options]`, and the lib's press loop still reaches the confirm it just
 * registered. Before kit eb34bdf the menu answered that press: it read the
 * unbound required input, threw NG0950 'options' from inside the
 * subscriber, and could pick a row the player never saw. The fix makes the
 * menu deaf until it has been checked with its inputs bound.
 *
 * The press here is the touch deck's, not a hand-rolled event:
 * `TouchControlsComponent.setButton` writes every button to both input
 * worlds, the polled virtual pad (`virtual-pad.ts`, what gameplay reads) and
 * `LibGamepadService.setVirtualButton` (what menus and dialogs hear), and
 * `tap` below does the same two writes in the same order. The menu is
 * mounted the way a CDK overlay mounts a dialog's content: `createComponent`
 * on the root injector, attached to the `ApplicationRef`, with no check of
 * its own until the app ticks.
 *
 * RxJS does not throw a subscriber's error into the press: it hands it to
 * the global handler from a timeout, so the errors are read through
 * `thrown()`, which lets that timeout run first.
 */

const OPEN_ACTION = 'spec.virtualPadOpensMenu';

@Component({
    selector: 'app-spec-pad-menu-host',
    imports: [LibGameMenuComponent],
    template: `
        <lib-game-menu
            [options]="options()"
            [soundsEnabled]="false"
            (selected)="picks.push($event.option.label)" />
    `,
})
class PadMenuHostComponent {
    readonly options = signal<LibGameMenuOption[]>([{ label: 'Fight' }, { label: 'Bag' }, { label: 'Run' }]);
    readonly picks: string[] = [];
}

describe('a menu mounted by a virtual pad press (lib-game-menu NG0950)', () => {
    let pad: LibGamepadService;
    let appRef: ApplicationRef;
    let errors: unknown[];
    let opened: ComponentRef<PadMenuHostComponent> | undefined;
    let previousHandler: typeof rxjsConfig.onUnhandledError;

    /** One tap of a touch-deck button: both input worlds, as the deck writes them. */
    function tap(button: number): void {
        setVirtualButton(button, true);
        pad.setVirtualButton(button, true);
        setVirtualButton(button, false);
        pad.setVirtualButton(button, false);
    }

    async function thrown(): Promise<unknown[]> {
        await new Promise(resolve => setTimeout(resolve));
        return errors;
    }

    function mountMenu(): ComponentRef<PadMenuHostComponent> {
        const ref = createComponent(PadMenuHostComponent, {
            environmentInjector: TestBed.inject(EnvironmentInjector),
        });
        appRef.attachView(ref.hostView);
        document.body.appendChild(ref.location.nativeElement as HTMLElement);
        return ref;
    }

    beforeEach(() => {
        errors = [];
        previousHandler = rxjsConfig.onUnhandledError;
        rxjsConfig.onUnhandledError = error => errors.push(error);
        setVirtualPadEnabled(true);
        pad = TestBed.inject(LibGamepadService);
        appRef = TestBed.inject(ApplicationRef);
        opened = undefined;
        // Registered before any menu exists, as a screen's action is.
        pad.registerAction(OPEN_ACTION, { gamepad: { buttons: [LibGamepadButton.A] } });
        pad.onAction(OPEN_ACTION).subscribe(() => {
            opened ??= mountMenu();
        });
    });

    afterEach(() => {
        pad.unregisterAction(OPEN_ACTION);
        if (opened) {
            (opened.location.nativeElement as HTMLElement).remove();
            opened.destroy();
        }
        setVirtualPadEnabled(false);
        rxjsConfig.onUnhandledError = previousHandler;
    });

    it('mounts on one A tap without NG0950 and without picking, then picks on a fresh A once checked', async () => {
        tap(LibGamepadButton.A);

        expect(opened, 'the A action should have mounted the menu').toBeDefined();
        expect(await thrown()).toEqual([]);
        expect(opened?.instance.picks).toEqual([]);

        appRef.tick();
        tap(LibGamepadButton.A);

        expect(await thrown()).toEqual([]);
        expect(opened?.instance.picks).toEqual(['Fight']);
    });

    it('is the touch deck’s press: gameplay’s polled pad sees A held while the menu hears it', async () => {
        setVirtualButton(LibGamepadButton.A, true);
        pad.setVirtualButton(LibGamepadButton.A, true);

        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(true);
        expect(opened).toBeDefined();

        setVirtualButton(LibGamepadButton.A, false);
        pad.setVirtualButton(LibGamepadButton.A, false);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(false);
        expect(await thrown()).toEqual([]);
        expect(opened?.instance.picks).toEqual([]);
    });
});
