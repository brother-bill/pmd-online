import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import type { HudDockSide } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { PhoneLayoutService } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { PartyRejoinService } from '../../../multiplayer/services/party-rejoin.service';
import { FeatureGateService } from '../../services/feature-gate.service';
import { ChatUnlockNoticeService } from './chat-unlock-notice.service';

/** The box's pad action, namespaced. */
const PAD_CLOSE = 'pmdChatUnlockNoticeClose';

/** X: a face button the square's walker leaves free, and the rejoin banner's Dismiss. */
export const CHAT_UNLOCK_NOTICE_PAD_BUTTON = LibGamepadButton.X;

/**
 * Why the square has no chat yet (in-game report 8108: "log/chat not
 * visible"). Chat is the guild induction's to give, so until then the square
 * showed neither chat nor log and said nothing. A dungeon floor's log says
 * it in its footer (`chat-widget`'s `.unlock-notice`); this is the same line
 * in the square, in a small box of the chat panel's look, docked where the
 * chat will rest.
 *
 * - It waits for the save's own answer on each entry to the square. `chatEnabled`
 *   reads false until the first one, which would flash the box at a player
 *   who has had chat for months.
 * - It is down while a dialog (the story box is one) or a scripted scene is
 *   up, as the hub clock is, and while Settings → Chat says Hide: there is
 *   no chat to wait for then.
 * - It goes when chat unlocks. Closed, it stays closed for the session
 *   (`ChatUnlockNoticeService`).
 *
 * Closed by its button (pointer, touch, Tab and Enter or Space) or a pad's
 * X, whose glyph is on the button while a pad is in use. The rejoin banner's
 * X comes first when both are up.
 */
@Component({
    selector: 'app-chat-unlock-notice',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, LibGameButtonDirective],
    template: `
        @if (shown()) {
        <ng-template appHudDockItem [dockOrder]="0" [dockSide]="dockSide()">
            <div class="unlock-box" [attr.role]="said() ? 'note' : 'status'" data-testid="chat-unlock-notice">
                <p class="text">{{ t('story.chat.unlockNotice') }}</p>
                <button type="button" libGameBtn variant="secondary" class="close" (click)="notice.close()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ closeGlyph() }}</span>}
                    {{ t('dialog_frame.close') }}
                </button>
            </div>
        </ng-template>
        }
    `,
    styles: [
        `
            @use '../../../dungeon/ui/hud/dungeon-hud-chrome' as chrome;
            // The chat panel's frame, fill and radius, in the dock's em.
            @use '../../../multiplayer/ui/chat/chat-chrome' as *;

            /* A canvas sibling: its one length is magnified off
               --ui-magnification (ui-scale.config.ts). The box itself is
               drawn in the HUD dock, whose font is the same length. */
            :host {
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));
            }

            .unlock-box {
                box-sizing: border-box;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: design-em(8px);
                max-width: min(100%, 16em);
                padding: design-em(8px) design-em(10px);
                @include panel-chrome;
                border-radius: design-em(chrome.$radius);
                color: var(--dhud-text);
            }

            .text {
                flex: 1 1 9em;
                min-width: 0;
                margin: 0;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                line-height: 1.25;
                overflow-wrap: anywhere;
            }

            .close {
                flex: none;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }

            @media (hover: none) and (pointer: coarse) {
                .close {
                    min-height: 44px;
                }
            }
        `,
    ],
})
export class ChatUnlockNoticeComponent {
    protected readonly notice = inject(ChatUnlockNoticeService);
    private readonly chat = inject(ChatService);
    private readonly gates = inject(FeatureGateService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly rejoin = inject(PartyRejoinService);
    private readonly layout = inject(PhoneLayoutService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);

    /** The square's live scene, or null anywhere else. */
    private readonly square = computed(() => {
        const scene = this.scenes.currentScene();
        return scene?.scene?.key === Scenes.HubWorld ? scene : null;
    });
    /** The save has answered for this visit to the square. */
    private readonly answered = signal(false);

    protected readonly shown = computed(
        () =>
            !this.notice.closed() &&
            this.square() !== null &&
            this.answered() &&
            !this.chat.chatEnabled() &&
            this.uiSettings.chatUi() === 'show' &&
            !this.dialogs.hasOpenDialogs() &&
            !this.hubMenu.cutscene(),
    );

    /** It has been up once: it comes back after a dialog without a screen reader saying it again. */
    protected readonly said = signal(false);

    /** Where the chat rests, but over a phone held upright, whose dock is on the touch buttons. */
    protected readonly dockSide = computed((): HudDockSide =>
        this.layout.chatLogPlacement() === 'under-canvas' ? 'float' : 'start',
    );

    protected readonly closeGlyph = computed(() => this.inputDevice.padGlyph(CHAT_UNLOCK_NOTICE_PAD_BUTTON));
    protected readonly padHints = computed(() => this.inputDevice.device() === 'gamepad');

    constructor() {
        effect(onCleanup => {
            const square = this.square();
            untracked(() => this.answered.set(false));
            if (!square) return;
            let left = false;
            onCleanup(() => (left = true));
            this.gates.refresh().then(
                () => { if (!left) this.answered.set(true); },
                // A save that cannot be read says nothing about chat: no box.
                () => undefined,
            );
        });

        let wasShown = false;
        effect(() => {
            const shown = this.shown();
            if (wasShown && !shown) untracked(() => this.said.set(true));
            wasShown = shown;
        });

        this.gamepad.registerAction(PAD_CLOSE, { gamepad: { buttons: [CHAT_UNLOCK_NOTICE_PAD_BUTTON] } });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed())
            .subscribe(event => {
                if (event.action !== PAD_CLOSE || event.type !== 'down' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (this.shown() && !this.hubMenu.open() && !this.rejoin.notifying() && !this.rejoin.unreachable()) this.notice.close();
            });
        inject(DestroyRef).onDestroy(() => this.gamepad.unregisterAction(PAD_CLOSE));
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
