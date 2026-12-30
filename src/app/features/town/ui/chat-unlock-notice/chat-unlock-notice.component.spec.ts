import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadInputDevice, LibGamepadService, type LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { enText } from '../../../../../testing/en-pack';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph, type InputDevice } from '../../../../core/services/input/input-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { UiSettingsService, type ChatUi } from '../../../../core/services/ui-settings/ui-settings.service';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { Scenes } from '../../../../shared/enums/scenes';
import { PhoneLayoutService, type ChatLogPlacement } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { PartyRejoinService } from '../../../multiplayer/services/party-rejoin.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import { CHAT_UNLOCK_NOTICE_PAD_BUTTON, ChatUnlockNoticeComponent } from './chat-unlock-notice.component';

/** Why the square has no chat before the guild induction (in-game report 8108). */

/** As it is mounted: beside the HUD dock, which draws it. */
@Component({
    standalone: true,
    imports: [ChatUnlockNoticeComponent, HudDockComponent],
    template: '<app-hud-dock /><app-chat-unlock-notice />',
})
class NoticeWithDockHost {}

async function setup({ unlocked = false, readable = true } = {}) {
    const chatEnabled = signal(false);
    const scene = signal<unknown>({ scene: { key: Scenes.HubWorld } });
    const dialogsOpen = signal(false);
    const cutscene = signal(false);
    const menuOpen = signal(false);
    const chatUi = signal<ChatUi>('show');
    const placement = signal<ChatLogPlacement>('corner');
    const device = signal<InputDevice>('keyboard');
    const rejoining = signal(false);
    const pad = new Subject<LibGamepadButtonEvent>();
    const registerAction = vi.fn();
    const refresh = vi.fn(async () => {
        if (!readable) throw new Error('save');
        if (unlocked) chatEnabled.set(true);
    });
    TestBed.configureTestingModule({
        imports: [NoticeWithDockHost],
        providers: [
            { provide: ChatService, useValue: { chatEnabled } },
            { provide: FeatureGateService, useValue: { refresh } },
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen } },
            { provide: HubMenuService, useValue: { cutscene, open: menuOpen } },
            { provide: UiSettingsService, useValue: { chatUi } },
            { provide: PhoneLayoutService, useValue: { chatLogPlacement: placement } },
            { provide: TouchDeckService, useValue: { corners: signal(false) } },
            { provide: PartyRejoinService, useValue: { notifying: rejoining, unreachable: signal(false) } },
            { provide: InputDeviceService, useValue: { device, padGlyph: (button: number) => padGlyph(button, 'xbox') } },
            { provide: LibGamepadService, useValue: { registerAction, unregisterAction: vi.fn(), buttonEvents: () => pad } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(NoticeWithDockHost);
    const root: HTMLElement = fixture.nativeElement;
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const box = () => root.querySelector<HTMLElement>('[data-testid="chat-unlock-notice"]');
    const press = async (from = LibGamepadInputDevice.GAMEPAD) => {
        const action = registerAction.mock.calls[0][0] as string;
        pad.next({ type: 'down', action, button: CHAT_UNLOCK_NOTICE_PAD_BUTTON, device: from, timestamp: 0 });
        await settle();
    };
    fixture.detectChanges();
    const beforeAnswer = box();
    await settle();
    return {
        root, box, press, settle, beforeAnswer, chatEnabled, dialogsOpen, cutscene, menuOpen, chatUi, placement, device, rejoining,
        go: async (key: string) => { scene.set({ scene: { key } }); await settle(); },
    };
}

describe('ChatUnlockNoticeComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('says the dungeon log\'s own line in the square, where the chat rests', async () => {
        const { box } = await setup();
        expect(box()?.textContent).toContain(enText('story.chat.unlockNotice'));
        expect(box()?.closest('.hud-dock-start')).not.toBeNull();
        expect(box()?.getAttribute('role')).toBe('status');
    });

    it('never flashes at a player who has chat: it waits for the save\'s answer', async () => {
        const { beforeAnswer, box } = await setup({ unlocked: true });
        expect(beforeAnswer).toBeNull();
        expect(box()).toBeNull();
    });

    it('says nothing for a save that cannot be read', async () => {
        expect((await setup({ readable: false })).box()).toBeNull();
    });

    it('goes when chat unlocks', async () => {
        const { box, chatEnabled, settle } = await setup();
        chatEnabled.set(true);
        await settle();
        expect(box()).toBeNull();
    });

    it('is the square\'s alone', async () => {
        const { box, go } = await setup();
        for (const key of [Scenes.Dungeon, Scenes.MainMenu, Scenes.Plot]) {
            await go(key);
            expect(box(), key).toBeNull();
        }
        await go(Scenes.HubWorld);
        expect(box()).not.toBeNull();
    });

    it('steps aside for a dialog and a scripted scene, and is not said again after', async () => {
        const { box, dialogsOpen, cutscene, settle } = await setup();
        for (const over of [dialogsOpen, cutscene]) {
            over.set(true);
            await settle();
            expect(box()).toBeNull();
            over.set(false);
            await settle();
            expect(box()?.getAttribute('role')).toBe('note');
        }
    });

    it('is not up while the chat is set to Hide', async () => {
        const { box, chatUi, settle } = await setup();
        chatUi.set('hide');
        await settle();
        expect(box()).toBeNull();
    });

    it('closed, it stays closed for the session', async () => {
        const { box, go, settle } = await setup();
        const close = box()!.querySelector('button')!;
        expect(close.textContent?.trim()).toBe('Close');
        close.click();
        await settle();
        expect(box()).toBeNull();
        await go(Scenes.Dungeon);
        await go(Scenes.HubWorld);
        expect(box()).toBeNull();
    });

    it('closes on a pad\'s X, named on the button while a pad is in use', async () => {
        const { box, press, device, settle } = await setup();
        expect(box()!.querySelector('.glyph')).toBeNull();
        device.set('gamepad');
        await settle();
        expect(box()!.querySelector('.glyph')?.textContent).toBe(padGlyph(CHAT_UNLOCK_NOTICE_PAD_BUTTON, 'xbox'));
        await press(LibGamepadInputDevice.KEYBOARD);
        expect(box()).not.toBeNull();
        await press();
        expect(box()).toBeNull();
    });

    it('leaves X to the menu and to the rejoin banner while either is up', async () => {
        const { box, press, menuOpen, rejoining } = await setup();
        for (const owner of [menuOpen, rejoining]) {
            owner.set(true);
            await press();
            expect(box()).not.toBeNull();
            owner.set(false);
        }
        await press();
        expect(box()).toBeNull();
    });

    it('stands over the game view on a phone held upright, off the touch buttons', async () => {
        const { box, placement, settle } = await setup();
        placement.set('under-canvas');
        await settle();
        expect(box()?.closest('.hud-dock-float')).not.toBeNull();
        placement.set('left');
        await settle();
        expect(box()?.closest('.hud-dock-start')).not.toBeNull();
    });
});
