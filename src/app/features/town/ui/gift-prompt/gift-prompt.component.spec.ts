import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PlayerGift } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GiftService, type MenuPromptKind } from '../../../../core/services/grant/gift.service';
import { InputDeviceService, padGlyph, type InputDevice, type PadFamily } from '../../../../core/services/input/input-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { GiftsDialogComponent } from '../dialog/gifts-dialog/gifts-dialog.component';
import { GIFT_PROMPT_PAD_BUTTONS, GiftPromptComponent } from './gift-prompt.component';

/**
 * The main menu's gift prompt (#3380 follow-up): what reaches the screen, and
 * what a click, a tap or a pad press does. When it is raised and what it
 * marks is `gift.service.spec.ts`'s "the main menu's prompt".
 */

const GIFT = { id: 'g1', status: 'pending', pokemon: null } as unknown as PlayerGift;

async function setup(kind: MenuPromptKind | null = 'gift') {
    const promptKind = signal<MenuPromptKind | null>(kind);
    const gifts = {
        menuPromptKind: promptKind,
        takeMenuPrompt: vi.fn(() => {
            const taken = promptKind() ? [GIFT] : [];
            promptKind.set(null);
            return taken;
        }),
        dismissMenuPrompt: vi.fn(() => promptKind.set(null)),
    };
    const scene = signal<{ scene: { key: string } } | undefined>({ scene: { key: Scenes.MainMenu } });
    const dialogsOpen = signal(false);
    const open = vi.fn();
    const pad = new Subject<LibGamepadButtonEvent>();
    const device = signal<InputDevice>('keyboard');
    const family = signal<PadFamily>('xbox');
    const registerAction = vi.fn();
    const unregisterAction = vi.fn();
    await TestBed.configureTestingModule({
        imports: [GiftPromptComponent],
        providers: [
            { provide: GiftService, useValue: gifts },
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: DialogService, useValue: { open, hasOpenDialogs: dialogsOpen } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, family()) } },
            {
                provide: LibGamepadService,
                useValue: { registerAction, unregisterAction, buttonEvents: () => pad.asObservable() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(GiftPromptComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const action = (button: number) =>
        registerAction.mock.calls.find(
            ([, mapping]) => (mapping as { gamepad: { buttons: number[] } }).gamepad.buttons[0] === button,
        )![0] as string;
    const send = (type: 'down' | 'up', button: number, device = LibGamepadInputDevice.GAMEPAD) => {
        pad.next({ type, action: action(button), button, device, timestamp: 0 });
        fixture.detectChanges();
    };
    const press = (button: number) => {
        send('down', button);
        send('up', button);
    };
    const button = (name: 'open' | 'dismiss') => root.querySelector<HTMLButtonElement>(`button.${name}`);
    return { fixture, root, gifts, promptKind, scene, dialogsOpen, open, device, family, send, press, button, unregisterAction };
}

describe('GiftPromptComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('says a gift is waiting, as a named region inside a live region that was there first', async () => {
        const { root, promptKind, fixture } = await setup(null);
        const live = root.querySelector('[role="status"]');
        expect(live).not.toBeNull();
        expect(live!.children.length).toBe(0);

        promptKind.set('gift');
        fixture.detectChanges();
        // The same live node, now holding the prompt: announced as it arrives.
        expect(root.querySelector('[role="status"]')).toBe(live);
        const region = live!.querySelector('section')!;
        const line = root.querySelector(`#${region.getAttribute('aria-labelledby')}`);
        expect(line?.textContent?.trim()).toBe('story.gift.prompt.gift');
    });

    it('says a message is waiting when every gift is a message', async () => {
        const { root } = await setup('message');
        expect(root.querySelector('.line')?.textContent?.trim()).toBe('story.gift.prompt.message');
    });

    it('offers two real buttons, Open and Dismiss', async () => {
        const { root } = await setup();
        const buttons = [...root.querySelectorAll('button')];
        expect(buttons.map(b => b.textContent?.trim())).toEqual(['story.gift.prompt.open', 'story.gift.prompt.dismiss']);
        expect(buttons.every(b => b.type === 'button')).toBe(true);
    });

    it('is up only on the main menu', async () => {
        const { root, scene, fixture } = await setup();
        scene.set({ scene: { key: Scenes.HubWorld } });
        fixture.detectChanges();
        expect(root.querySelector('section')).toBeNull();
        scene.set({ scene: { key: Scenes.MainMenu } });
        fixture.detectChanges();
        expect(root.querySelector('section')).not.toBeNull();
    });

    it('Open shows the gifts in the arrival dialog and takes the prompt down', async () => {
        const { button, gifts, open, root, fixture } = await setup();
        button('open')!.click();
        fixture.detectChanges();
        expect(gifts.takeMenuPrompt).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledWith(GiftsDialogComponent, {
            data: { mode: 'arrival', gifts: [GIFT] },
            autoFocus: 'first-heading',
            restoreFocus: false,
        });
        expect(root.querySelector('section')).toBeNull();
    });

    it('Dismiss hides it and hands focus back to where it came from', async () => {
        const { button, gifts, root, fixture } = await setup();
        const menuItem = document.createElement('button');
        document.body.append(menuItem, root);
        menuItem.focus();
        button('dismiss')!.focus();
        expect(document.activeElement).toBe(button('dismiss'));

        button('dismiss')!.click();
        fixture.detectChanges();
        expect(gifts.dismissMenuPrompt).toHaveBeenCalledOnce();
        expect(root.querySelector('section')).toBeNull();
        expect(document.activeElement).toBe(menuItem);
    });

    it('answers a pad: X opens, B dismisses', async () => {
        const { press, gifts, open, promptKind } = await setup();
        press(GIFT_PROMPT_PAD_BUTTONS.open);
        expect(open).toHaveBeenCalledOnce();

        promptKind.set('gift');
        press(GIFT_PROMPT_PAD_BUTTONS.dismiss);
        expect(gifts.dismissMenuPrompt).toHaveBeenCalledOnce();
    });

    it('acts on a release whose press it saw, so the B that closed a dialog never dismisses', async () => {
        const { send, gifts, dialogsOpen } = await setup();
        dialogsOpen.set(true);
        send('down', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        dialogsOpen.set(false);
        send('up', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        expect(gifts.dismissMenuPrompt).not.toHaveBeenCalled();

        // A release with no press before it is nobody's.
        send('up', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        expect(gifts.dismissMenuPrompt).not.toHaveBeenCalled();

        // A held button repeats `down`: one release, one dismiss.
        send('down', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        send('down', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        send('up', GIFT_PROMPT_PAD_BUTTONS.dismiss);
        expect(gifts.dismissMenuPrompt).toHaveBeenCalledOnce();
    });

    it('leaves the pad alone off the main menu and with nothing to say', async () => {
        const { press, gifts, open, scene, promptKind } = await setup();
        scene.set({ scene: { key: Scenes.HubWorld } });
        press(GIFT_PROMPT_PAD_BUTTONS.open);
        press(GIFT_PROMPT_PAD_BUTTONS.dismiss);
        scene.set({ scene: { key: Scenes.MainMenu } });
        promptKind.set(null);
        press(GIFT_PROMPT_PAD_BUTTONS.open);
        expect(open).not.toHaveBeenCalled();
        expect(gifts.dismissMenuPrompt).not.toHaveBeenCalled();
    });

    it('ignores the keyboard echo of a pad action', async () => {
        const { send, open } = await setup();
        send('down', GIFT_PROMPT_PAD_BUTTONS.open, LibGamepadInputDevice.KEYBOARD);
        send('up', GIFT_PROMPT_PAD_BUTTONS.open, LibGamepadInputDevice.KEYBOARD);
        expect(open).not.toHaveBeenCalled();
    });

    it('shows the pad buttons on the controls only while a pad is in use', async () => {
        const { root, device, fixture } = await setup();
        expect(root.querySelectorAll('.glyph').length).toBe(0);
        device.set('gamepad');
        fixture.detectChanges();
        const glyphs = [...root.querySelectorAll('.glyph')];
        expect(glyphs.map(g => g.textContent)).toEqual(['Ⓧ', 'Ⓑ']);
        expect(glyphs.every(g => g.getAttribute('aria-hidden') === 'true')).toBe(true);
    });

    it('prints the buttons of the pad in hand: □ and ○ on a PlayStation pad, Ⓨ and Ⓐ on a Nintendo one', async () => {
        const { root, device, family, fixture } = await setup();
        device.set('gamepad');
        family.set('playstation');
        fixture.detectChanges();
        const glyphs = () => [...root.querySelectorAll('.glyph')].map(g => g.textContent);
        expect(glyphs()).toEqual(['□', '○']);
        family.set('nintendo');
        fixture.detectChanges();
        expect(glyphs()).toEqual(['Ⓨ', 'Ⓐ']);
    });

    it('lets go of its pad actions when it goes', async () => {
        const { fixture, unregisterAction } = await setup();
        fixture.destroy();
        expect(unregisterAction).toHaveBeenCalledTimes(2);
    });
});
