import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, NEVER } from 'rxjs';
import { LibGamepadButton, LibGamepadService, type LibGamepadInput } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from '../../services/chat.service';
import { PartySessionService } from '../../services/party-session.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import type { ChatLayout } from '../../../../core/services/ui-settings/chat-layout-prefs';
import { FeatureGateService } from '../../../town/services/feature-gate.service';
import { fakeFeatureGates } from '../../../../../testing/fake-feature-gates';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { HudArrangeService } from '../../../dungeon/services/hud-arrange/hud-arrange.service';
import { PhoneLayoutService } from '../../../dungeon/services/phone-layout/phone-layout.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { HUD_OBSTACLE_ATTR } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { NO_INSETS, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { ChatWidgetComponent } from './chat-widget.component';
import { chatFooterWidth, chatMinWidth } from '../../../../shared/lib/floating-panel/panel-corner';
import { layoutToRect, movedRect, resizedRect, type PanelFrame } from '../../../../shared/lib/floating-panel/panel-geometry';
// Loaded while the file is collected, as chat-widget.component.spec does:
// the widget imports this dialog lazily.
import '../dialog/party-dialog/party-dialog.component';
import { tooltipText } from '../../../../../testing/tooltip-text';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The desktop chat moved and resized by its handles (#6128 items 1, 2, 4
 * and 5). jsdom lays nothing out, so every box the widget reads is handed
 * to it here: the docked panel stands where the dock puts it
 * (`DOCKED`), a floating one wherever its inline style says, and a marked
 * HUD piece wherever its `data-test-rect` says.
 */

const VIEW = { width: 1280, height: 800 };
/** The docked panel's box at an `em`: the dock's bottom-left corner, the HUD's gutter (16 design px) in. */
function dockedAt(emPx: number): NoticeRect {
    const gutter = (16 / 36) * emPx;
    return { left: gutter, top: 600 - gutter, right: 360 + gutter, bottom: 800 - gutter };
}
let DOCKED = dockedAt(12);
/** A panel with no height written stands as tall as its content: expanded, folded, or faded to its footer. */
const CONTENT_HEIGHT = { expanded: DOCKED.bottom - DOCKED.top, folded: 64, idle: 40 } as const;

const fakeTranslate = { instant: (key: string) => key };

class FakeSave {
    profile: Record<string, unknown> = { teamName: 'Team Test', rankPoints: 0, settings: {} };
    townRecords: Record<string, unknown> = { id: 'main' };
    profileChanges() {
        return NEVER;
    }
    async getProfile() {
        return this.profile as never;
    }
    async mutateProfile(fn: (current: never) => { patch: Record<string, unknown> }) {
        this.profile = { ...this.profile, ...fn(this.profile as never).patch };
        return null as never;
    }
    async getTownRecords() {
        return this.townRecords as never;
    }
    async mutateTownRecords(fn: (current: never) => { patch: object; result: unknown }) {
        const { patch, result } = fn(this.townRecords as never);
        this.townRecords = { ...this.townRecords, ...patch };
        return result as never;
    }
}

class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly peers = signal<{ peerId: string; name: string; badge: string }[]>([]);
    readonly inWorld = signal(false);
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<{ id: string; alias: string; room: string | null }[]>([]);
    readonly hasCompany = signal(false);
    onChat?: unknown;
    sendChat(): void {}
    reportWorldLine(): boolean {
        return true;
    }
    partyPeerForWorldId(): string | null {
        return null;
    }
    townPeersIn() {
        return [];
    }
    localWhereabouts() {
        return { location: 'hub', floor: 0 };
    }
}

/** The pad surface the widget and the drag handle touch: a grabbed handle intercepts presses. */
class FakePad {
    readonly events = new Subject<{ type: string; action: string }>();
    intercept: ((input: LibGamepadInput) => boolean) | null = null;
    analog() {
        return NEVER;
    }
    registerAction(): void {}
    unregisterAction(): void {}
    buttonEvents() {
        return this.events.asObservable();
    }
    interceptPresses(handler: (input: LibGamepadInput) => boolean) {
        this.intercept = handler;
        return () => {
            if (this.intercept === handler) this.intercept = null;
        };
    }
    heldInputs() {
        return { buttons: new Set<number>(), sticks: new Set<string>(), keys: new Set<string>() };
    }
    /** A fresh press, as the service hands it to a grabbed handle. */
    press(button: number): boolean {
        return this.intercept?.({ kind: 'button', button } as LibGamepadInput) ?? false;
    }
}

@Component({
    standalone: true,
    imports: [ChatWidgetComponent, HudDockComponent],
    template: '<app-hud-dock /><app-chat-widget />',
})
class ChatWithDockHost {}

/** jsdom may lack a PointerEvent constructor; the handle reads only these fields. */
function pointer(type: string, x: number, y: number): PointerEvent {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
    return event as PointerEvent;
}

const px = (value: string): number => Number.parseFloat(value);

/** The box jsdom cannot lay out, read from what the widget wrote. */
function boxOf(el: Element): NoticeRect | null {
    const marked = el.getAttribute('data-test-rect');
    if (marked) {
        const [left, top, right, bottom] = marked.split(',').map(Number);
        return { left, top, right, bottom };
    }
    if (!el.classList.contains('chat-panel')) return null;
    const style = (el as HTMLElement).style;
    const content = !el.classList.contains('log-folded')
        ? CONTENT_HEIGHT.expanded
        : el.classList.contains('idle')
          ? CONTENT_HEIGHT.idle
          : CONTENT_HEIGHT.folded;
    const height = px(style.height || style.minHeight) || content;
    if (!el.classList.contains('floating') || !style.left) {
        // Docked: the dock holds its left edge and foot; a preview writes
        // its width (and, expanded, its height) and a translate.
        const shift = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(style.transform);
        const tx = shift ? Number(shift[1]) : 0;
        const ty = shift ? Number(shift[2]) : 0;
        const width = px(style.width) || DOCKED.right - DOCKED.left;
        const bottom = DOCKED.bottom + ty;
        return { left: DOCKED.left + tx, top: bottom - height, right: DOCKED.left + tx + width, bottom };
    }
    const left = px(style.left);
    const bottom = VIEW.height - px(style.bottom);
    return { left, top: bottom - height, right: left + px(style.width), bottom };
}

async function setup({ touch = false, layout }: { touch?: boolean; layout?: ChatLayout } = {}) {
    // Frames run when the test says so: the widget re-solves on the next one.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(VIEW.width);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(VIEW.height);
    const realBox = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const rect = boxOf(this);
        if (!rect) return realBox.call(this);
        return {
            ...rect,
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
            toJSON: () => rect,
        } as DOMRect;
    });

    const pad = new FakePad();
    TestBed.configureTestingModule({
        imports: [ChatWithDockHost],
        providers: [
            { provide: PartySessionService, useValue: new FakeSession() },
            { provide: SaveService, useValue: new FakeSave() },
            { provide: FeatureGateService, useValue: fakeFeatureGates(['chat']) },
            { provide: TranslationService, useValue: fakeTranslate },
            { provide: LibGamepadService, useValue: pad },
            {
                provide: SceneService,
                useValue: {
                    currentScene: signal<unknown>({ scene: { key: Scenes.HubWorld } }),
                    getCurrentScene: () => ({ game: { canvas: document.createElement('canvas') } }),
                },
            },
            {
                provide: DialogService,
                useValue: { hasOpenDialogs: signal(false), open: () => ({ closed: new Subject() }) },
            },
            {
                provide: TouchDeviceService,
                useValue: { isTouchDevice: signal(touch), isPortraitTouch: signal(false) },
            },
            new FakeMediaMatcher({}).provider(),
        ],
    });

    const settings = TestBed.inject(UiSettingsService);
    if (layout) settings.setChatLayout(layout);
    // The touch buttons on screen, whatever the last input was.
    if (touch) settings.setOnScreenControls('always');
    const chat = TestBed.inject(ChatService);
    await chat.busReady;
    const fixture = TestBed.createComponent(ChatWithDockHost);
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const widget = root.querySelector<HTMLElement>('app-chat-widget')!;

    const detect = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };

    const ui = {
        fixture,
        root,
        pad,
        settings,
        chat,
        store: TestBed.inject(DungeonTurnStore),
        detect,
        panel: () => root.querySelector<HTMLElement>('.chat-panel'),
        docked: () => root.querySelector<HTMLElement>('app-hud-dock .chat-panel'),
        move: () => root.querySelector<HTMLButtonElement>('.chat-panel .chat-move'),
        resize: () => root.querySelector<HTMLButtonElement>('.chat-panel .chat-resize'),
        announced: () => root.querySelector('p.sr-only[role="status"]')?.textContent?.trim() ?? '',
        /** The panel's drawn box, read back off its inline style. */
        drawn: () => boxOf(ui.panel()!)!,
        /** The geometry's frame as the widget builds it (no head above a stubbed box). */
        frame: (): PanelFrame => {
            const emPx = px(getComputedStyle(widget).fontSize) || 12;
            return {
                viewport: VIEW,
                insets: NO_INSETS,
                emPx,
                minSize: { width: chatMinWidth(emPx), height: BALANCE.chatFloat.minHeightEm * emPx },
            };
        },
        /** Run the frames the widget asked for. */
        async flushFrames() {
            for (const cb of frames.splice(0)) cb(0);
            await detect();
        },
        /** Open the composer the way a player does: the resting footer. */
        open() {
            root.querySelector<HTMLElement>('.chat-panel.resting .talk-input, .chat-panel.resting .talk-open')!.click();
        },
        key(target: HTMLElement, key: string, init: KeyboardEventInit = {}) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
            target.dispatchEvent(event);
            return event;
        },
    };
    return ui;
}

afterEach(() => {
    DOCKED = dockedAt(12);
    document.querySelectorAll(`[${HUD_OBSTACLE_ATTR}]`).forEach(el => el.remove());
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ChatWidgetComponent — the handles (#6128 items 1 and 2)', () => {
    it('puts Move beside the fold arrow and the Resize grip in the corner, both named buttons', async () => {
        const ui = await setup();
        const head = Array.from(ui.panel()!.querySelectorAll<HTMLButtonElement>('.log-head > button'));
        const named = head.map(b => ['chat-move', 'log-fold', 'chat-resize'].find(c => b.classList.contains(c)));
        expect(named).toEqual(['chat-move', 'log-fold', 'chat-resize']);
        for (const [handle, key] of [
            [ui.move()!, 'story.chat.layout.move'],
            [ui.resize()!, 'story.chat.layout.resize'],
        ] as const) {
            expect(handle.classList).toContain('lib-game-btn');
            expect(handle.classList).toContain('lib-game-drag-handle');
            expect(handle.getAttribute('aria-label')).toBe(key);
            expect(tooltipText(handle)).toBe(`${key}Hint`);
            expect(handle.getAttribute('aria-pressed')).toBe('false');
            expect(handle.querySelector('app-hud-icon')).not.toBeNull();
        }
        expect(ui.resize()!.classList).toContain('lib-game-drag-handle--resize');
    });

    it('makes them tab stops in every state: resting, composing and HUD focus mode (owner 2026-12-09)', async () => {
        const ui = await setup();
        expect(ui.move()!.hasAttribute('tabindex')).toBe(false);
        expect(ui.resize()!.hasAttribute('tabindex')).toBe(false);
        ui.store.setHudFocusActive(true);
        await ui.detect();
        expect(ui.move()!.hasAttribute('tabindex')).toBe(false);
        ui.store.setHudFocusActive(false);
        ui.open();
        await ui.detect();
        expect(ui.move()!.hasAttribute('tabindex')).toBe(false);
        expect(ui.resize()!.hasAttribute('tabindex')).toBe(false);
    });

    it('makes the whole panel the HUD log group, landing on the log', async () => {
        const ui = await setup();
        const panel = ui.panel()!;
        expect(panel.getAttribute('data-hud-group')).toBe('log');
        expect(panel.querySelector('[role="log"]')!.hasAttribute('data-hud-entry')).toBe(true);
    });
});

describe('ChatWidgetComponent — moved and resized (#6128)', () => {
    it('stays the docked panel with nothing saved', async () => {
        const ui = await setup();
        expect(ui.settings.chatLayout()).toBeUndefined();
        expect(ui.docked()).not.toBeNull();
        expect(ui.panel()!.classList).not.toContain('floating');
    });

    it('moves by a pointer drag: saved on release, and the panel leaves the dock', async () => {
        const ui = await setup();
        const handle = ui.move()!;
        handle.dispatchEvent(pointer('pointerdown', 100, 590));
        handle.dispatchEvent(pointer('pointermove', 300, 390));
        await ui.detect();
        // Previewed in place while it drags, still in the dock.
        expect(ui.docked()!.classList).toContain('layout-dragging');
        expect(ui.docked()!.style.transform).toContain('translate(');
        handle.dispatchEvent(pointer('pointerup', 300, 390));
        await ui.detect();

        const expected = movedRect(DOCKED, 200, -200, ui.frame());
        expect(ui.settings.chatLayout()).toBeDefined();
        expect(layoutToRect(ui.settings.chatLayout()!, ui.frame()).left).toBeCloseTo(expected.left, 1);
        expect(ui.docked()).toBeNull();
        const panel = ui.panel()!;
        expect(panel.classList).toContain('floating');
        // The corner-docked panel's head and body rules, written once for both.
        expect(panel.classList).toContain('tabbed');
        expect(panel.classList).not.toContain('dock-start');
        expect(panel.classList).not.toContain('layout-dragging');
        expect(ui.drawn().left).toBeCloseTo(expected.left, 1);
        expect(ui.drawn().bottom).toBeCloseTo(expected.bottom, 1);
        expect(ui.announced()).toBe('story.chat.layout.moved');
    });

    it('resizes from the top-right corner: up and right grow it, the left edge and foot stay', async () => {
        const ui = await setup();
        const handle = ui.resize()!;
        handle.dispatchEvent(pointer('pointerdown', 376, 584));
        handle.dispatchEvent(pointer('pointermove', 476, 484));
        handle.dispatchEvent(pointer('pointerup', 476, 484));
        await ui.detect();
        const expected = resizedRect(DOCKED, 100, -100, ui.frame());
        expect(expected.right - expected.left).toBe(460);
        const drawn = ui.drawn();
        expect(drawn.left).toBeCloseTo(DOCKED.left, 1);
        expect(drawn.bottom).toBeCloseTo(DOCKED.bottom, 1);
        expect(drawn.right - drawn.left).toBeCloseTo(460, 1);
        expect(drawn.bottom - drawn.top).toBeCloseTo(300, 1);
        expect(ui.announced()).toBe('story.chat.layout.resized');
    });

    it('steps by BALANCE.chatFloat on an arrow, and by the large step with Shift', async () => {
        const ui = await setup({ layout: { x: 0.25, y: 0.5, widthEm: 30, heightEm: 15 } });
        const start = ui.drawn();
        ui.key(ui.move()!, 'ArrowRight');
        await ui.detect();
        expect(ui.drawn().left).toBeCloseTo(start.left + BALANCE.chatFloat.stepPx, 1);
        ui.key(ui.move()!, 'ArrowUp', { shiftKey: true });
        await ui.detect();
        expect(ui.drawn().top).toBeCloseTo(start.top - BALANCE.chatFloat.largeStepPx, 1);
        ui.key(ui.resize()!, 'ArrowRight');
        await ui.detect();
        expect(ui.drawn().right - ui.drawn().left).toBeCloseTo(start.right - start.left + BALANCE.chatFloat.stepPx, 1);
    });

    it('counts every arrow press that comes before the last one is drawn (nightly 2026-12-28)', async () => {
        const { largeStepPx } = BALANCE.chatFloat;
        const ui = await setup({ layout: { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 } });
        const start = ui.drawn();
        for (let i = 0; i < 3; i++) ui.key(ui.move()!, 'ArrowLeft', { shiftKey: true });
        ui.key(ui.resize()!, 'ArrowRight', { shiftKey: true });
        ui.key(ui.resize()!, 'ArrowUp', { shiftKey: true });
        await ui.detect();
        const drawn = ui.drawn();
        expect(drawn.left).toBeCloseTo(start.left - 3 * largeStepPx, 0);
        expect(drawn.right - drawn.left).toBeCloseTo(start.right - start.left + largeStepPx, 0);
        expect(drawn.bottom).toBeCloseTo(start.bottom, 0);
        expect(drawn.bottom - drawn.top).toBeCloseTo(start.bottom - start.top + largeStepPx, 0);
    });

    it('never makes it smaller than the BALANCE minimum, and saves the drop clamped', async () => {
        const ui = await setup({ layout: { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 } });
        const handle = ui.resize()!;
        handle.dispatchEvent(pointer('pointerdown', 0, 0));
        handle.dispatchEvent(pointer('pointermove', -2000, 2000));
        handle.dispatchEvent(pointer('pointerup', -2000, 2000));
        await ui.detect();
        const { minSize } = ui.frame();
        expect(ui.drawn().right - ui.drawn().left).toBeCloseTo(minSize.width, 1);
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(minSize.height, 1);
        expect(ui.settings.chatLayout()!.widthEm * 12).toBeCloseTo(chatMinWidth(12), 1);
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(BALANCE.chatFloat.minHeightEm, 3);
    });

    it('grabs on a press: the d-pad moves it, A drops it, B puts it back', async () => {
        const saved: ChatLayout = { x: 0.25, y: 0.5, widthEm: 30, heightEm: 15 };
        const ui = await setup({ layout: saved });
        const start = ui.drawn();
        ui.move()!.click();
        await ui.detect();
        expect(ui.move()!.getAttribute('aria-pressed')).toBe('true');
        expect(ui.pad.press(LibGamepadButton.DPAD_RIGHT)).toBe(true);
        await ui.detect();
        expect(ui.drawn().left).toBeCloseTo(start.left + BALANCE.chatFloat.stepPx, 1);
        // Not saved until it is dropped.
        expect(ui.settings.chatLayout()).toEqual(saved);
        expect(ui.pad.press(LibGamepadButton.B)).toBe(true);
        await ui.detect();
        expect(ui.move()!.getAttribute('aria-pressed')).toBe('false');
        expect(ui.drawn().left).toBeCloseTo(start.left, 1);
        expect(ui.settings.chatLayout()).toEqual(saved);
        expect(ui.announced()).toBe('story.chat.layout.restored');

        ui.move()!.click();
        ui.pad.press(LibGamepadButton.DPAD_DOWN);
        expect(ui.pad.press(LibGamepadButton.A)).toBe(true);
        await ui.detect();
        expect(ui.drawn().top).toBeCloseTo(start.top + BALANCE.chatFloat.stepPx, 1);
        expect(ui.settings.chatLayout()).not.toEqual(saved);
        expect(ui.announced()).toBe('story.chat.layout.moved');
    });

    it('drops on Enter (a second press) and cancels on Escape from the keyboard', async () => {
        const saved: ChatLayout = { x: 0.25, y: 0.5, widthEm: 30, heightEm: 15 };
        const ui = await setup({ layout: saved });
        const start = ui.drawn();
        ui.move()!.click();
        ui.key(ui.move()!, 'ArrowLeft');
        ui.key(ui.move()!, 'Escape');
        await ui.detect();
        expect(ui.drawn().left).toBeCloseTo(start.left, 1);
        expect(ui.settings.chatLayout()).toEqual(saved);

        ui.move()!.click();
        ui.key(ui.move()!, 'ArrowLeft');
        ui.move()!.click();
        await ui.detect();
        expect(ui.drawn().left).toBeCloseTo(start.left - BALANCE.chatFloat.stepPx, 1);
        expect(ui.settings.chatLayout()).not.toEqual(saved);
    });

    it('registers no dock item while it floats', async () => {
        const ui = await setup({ layout: { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 } });
        expect(ui.docked()).toBeNull();
        expect(ui.root.querySelector('app-hud-dock .hud-dock-start')).toBeNull();
        expect(ui.panel()!.classList).toContain('floating');
    });

    it('steps aside for a marked HUD piece while a menu is open, and comes back after; the saved layout stays', async () => {
        const saved: ChatLayout = { x: 0, y: 1, widthEm: 30, heightEm: 15 };
        const ui = await setup({ layout: saved });
        const home = ui.drawn();
        // The move wheel opens over the panel's left half.
        const wheel = document.createElement('div');
        wheel.setAttribute(HUD_OBSTACLE_ATTR, '');
        wheel.setAttribute('data-test-rect', `0,${home.top - 40},${home.left + 200},${VIEW.height}`);
        document.body.append(wheel);
        ui.store.setMoveWheelOpen(true);
        await ui.detect();
        const aside = ui.drawn();
        expect(aside.left).toBeGreaterThanOrEqual(home.left + 200 + BALANCE.chatFloat.marginPx);
        expect(ui.settings.chatLayout()).toEqual(saved);

        wheel.remove();
        ui.store.setMoveWheelOpen(false);
        await ui.detect();
        expect(ui.drawn()).toEqual(home);
        expect(ui.settings.chatLayout()).toEqual(saved);
    });

    it('re-solves on a window resize, holding the saved fractions', async () => {
        const ui = await setup({ layout: { x: 1, y: 1, widthEm: 30, heightEm: 15 } });
        expect(ui.drawn().right).toBeCloseTo(VIEW.width, 1);
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
        window.dispatchEvent(new Event('resize'));
        await ui.flushFrames();
        expect(ui.drawn().right).toBeCloseTo(1000, 1);
    });

    it('goes back to the dock when Settings → Chat resets it, with no reload', async () => {
        const ui = await setup({ layout: { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 } });
        ui.open();
        await ui.detect();
        ui.settings.resetChatLayout();
        await ui.detect();
        expect(ui.settings.chatLayout()).toBeUndefined();
        expect(ui.docked()).not.toBeNull();
    });
});

describe('ChatWidgetComponent — moved and resized, not on a touch layout (#6128 item 5)', () => {
    it('renders no handles and ignores a saved layout', async () => {
        const ui = await setup({ touch: true, layout: { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 } });
        expect(ui.move()).toBeNull();
        expect(ui.resize()).toBeNull();
        expect(ui.root.querySelector('.chat-panel.floating')).toBeNull();
        // Kept, for the desktop: the touch layout only ignores it.
        expect(ui.settings.chatLayout()).toBeDefined();
    });

    it('moves and resizes on a tablet while its touch buttons are hidden, the saved layout on screen (owner 2026-12-23)', async () => {
        const ui = await setup({ touch: true, layout: { x: 1, y: 1, widthEm: 30, heightEm: 15 } });
        ui.settings.setTouchButtonsHidden(true);
        await ui.detect();
        expect(ui.move()).not.toBeNull();
        expect(ui.resize()).not.toBeNull();
        const panel = ui.root.querySelector<HTMLElement>('.chat-panel.floating')!;
        expect(panel).not.toBeNull();
        const left = Number.parseFloat(panel.style.left);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left + Number.parseFloat(panel.style.width)).toBeLessThanOrEqual(window.innerWidth);
        // The buttons back up: docked again, the layout kept for next time.
        ui.settings.setTouchButtonsHidden(false);
        await ui.detect();
        expect(ui.root.querySelector('.chat-panel.floating')).toBeNull();
        expect(ui.settings.chatLayout()).toBeDefined();
    });
});

describe('ChatWidgetComponent — moved and resized while collapsed (#6941 bug 1)', () => {
    const FLOAT: ChatLayout = { x: 0.25, y: 0.5, widthEm: 30, heightEm: 15 };
    const STEP = BALANCE.chatFloat.stepPx;
    type Ui = Awaited<ReturnType<typeof setup>>;
    type Input = 'pointer' | 'keyboard' | 'pad';
    type Place = 'docked' | 'floating';
    type Rest = 'folded' | 'idle';

    afterEach(() => vi.useRealTimers());

    /**
     * The panel folded (and, `idle`, faded to its footer), on a clock the
     * test runs: the fade's timers are faked from here, so every render is a
     * synchronous `tick`.
     */
    async function collapsed(place: Place, rest: Rest) {
        const ui = await setup(place === 'floating' ? { layout: FLOAT } : {});
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const tick = () => {
            ui.fixture.detectChanges();
            ui.fixture.detectChanges();
        };
        ui.settings.toggleDungeonHudFold('log', false);
        tick();
        expect(ui.panel()!.classList).toContain('log-folded');
        if (rest === 'idle') {
            vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
            tick();
            expect(ui.panel()!.classList).toContain('idle');
        }
        const emPx = ui.frame().emPx;
        const expandedHeight = place === 'docked' ? CONTENT_HEIGHT.expanded : FLOAT.heightEm * emPx;
        return { ui, tick, emPx, expandedHeight };
    }

    const PAD_STEP: Record<string, number> = {
        ArrowRight: LibGamepadButton.DPAD_RIGHT,
        ArrowLeft: LibGamepadButton.DPAD_LEFT,
        ArrowUp: LibGamepadButton.DPAD_UP,
        ArrowDown: LibGamepadButton.DPAD_DOWN,
    };

    /** The arrow presses that make `dx`, `dy` in steps. */
    function arrows(dx: number, dy: number): string[] {
        const keys: string[] = [];
        for (let i = 0; i < Math.abs(dx) / STEP; i++) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
        for (let i = 0; i < Math.abs(dy) / STEP; i++) keys.push(dy > 0 ? 'ArrowDown' : 'ArrowUp');
        return keys;
    }

    /**
     * Grab `handle` and take it `dx`, `dy` the way `input` does, stopping
     * before the drop. The keyboard and the pad reach the handle by focus
     * first (Tab, the d-pad); a press (Enter, Space, A) is its click.
     */
    function grabAndDrag(ui: Ui, tick: () => void, handle: HTMLButtonElement, input: Input, dx: number, dy: number): () => void {
        if (input === 'pointer') {
            handle.dispatchEvent(pointer('pointerdown', 500, 500));
            handle.dispatchEvent(pointer('pointermove', 500 + dx, 500 + dy));
            return () => handle.dispatchEvent(pointer('pointerup', 500 + dx, 500 + dy));
        }
        handle.focus();
        handle.click();
        tick();
        expect(handle.getAttribute('aria-pressed')).toBe('true');
        for (const key of arrows(dx, dy)) {
            if (input === 'keyboard') ui.key(handle, key);
            else expect(ui.pad.press(PAD_STEP[key])).toBe(true);
        }
        return input === 'keyboard' ? () => handle.click() : () => ui.pad.press(LibGamepadButton.A);
    }

    /** Each side within a 20th of a px: a saved layout's fractions are rounded. */
    function expectBox(actual: NoticeRect, expected: NoticeRect) {
        for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(actual[side]).toBeCloseTo(expected[side], 1);
    }

    /** As tall as its content, the footer at its foot: no height written that could leave space under it. */
    function expectContentSized(ui: Ui, height: number) {
        const panel = ui.panel()!;
        expect(panel.style.height).toBe('');
        expect(panel.style.minHeight).toBe('');
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(height, 1);
        expect(panel.querySelector('.input-row')).not.toBeNull();
    }

    const CASES = (['docked', 'floating'] as const).flatMap(place =>
        (['folded', 'idle'] as const).flatMap(rest =>
            (['pointer', 'keyboard', 'pad'] as const).map(input => ({ place, rest, input })),
        ),
    );

    it.each(CASES)('moves the $rest $place panel by $input at its own height, foot-anchored, saving the expanded height', async ({ place, rest, input }) => {
        const { ui, tick, emPx, expandedHeight } = await collapsed(place, rest);
        const start = ui.drawn();
        const dx = 2 * STEP;
        const dy = -3 * STEP;
        const drop = grabAndDrag(ui, tick, ui.move()!, input, dx, dy);
        tick();

        // During the drag: woken (never faded), folded, on the dragged foot.
        const panel = ui.panel()!;
        expect(panel.classList).toContain('layout-dragging');
        expect(panel.classList).not.toContain('idle');
        expect(panel.classList).toContain('log-folded');
        expect(ui.drawn().left).toBeCloseTo(start.left + dx, 1);
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom + dy, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        // The fade holds off however long the drag takes.
        vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
        tick();
        expect(ui.panel()!.classList).not.toContain('idle');
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom + dy, 1);

        drop();
        tick();
        expect(ui.panel()!.classList).toContain('floating');
        expect(ui.panel()!.classList).not.toContain('layout-dragging');
        expect(ui.drawn().left).toBeCloseTo(start.left + dx, 1);
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom + dy, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(expandedHeight / emPx, 3);
        expect(ui.announced()).toBe('story.chat.layout.moved');

        // Expanded, it grows up from the same foot to the saved height.
        ui.root.querySelector<HTMLButtonElement>('.chat-panel .log-fold')!.click();
        tick();
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom + dy, 1);
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(expandedHeight, 1);
    });

    it.each(CASES)('resizes the $rest $place panel by $input sideways in width only: left edge, foot and both heights stay', async ({ place, rest, input }) => {
        const { ui, tick, emPx, expandedHeight } = await collapsed(place, rest);
        const start = ui.drawn();
        const dx = 6 * STEP;
        // Down as well: the grip never pulls it shorter than its collapsed self.
        const drop = grabAndDrag(ui, tick, ui.resize()!, input, dx, 2 * STEP);
        tick();
        expect(ui.panel()!.classList).toContain('log-folded');
        expect(ui.drawn().left).toBeCloseTo(start.left, 1);
        expect(ui.drawn().right).toBeCloseTo(start.right + dx, 1);
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);

        drop();
        tick();
        expect(ui.drawn().left).toBeCloseTo(start.left, 1);
        expect(ui.drawn().right - ui.drawn().left).toBeCloseTo(start.right - start.left + dx, 1);
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        const saved = ui.settings.chatLayout()!;
        expect(saved.widthEm).toBeCloseTo((start.right - start.left + dx) / emPx, 3);
        expect(saved.heightEm).toBeCloseTo(expandedHeight / emPx, 3);
        expect(ui.announced()).toBe('story.chat.layout.resized');

        ui.root.querySelector<HTMLButtonElement>('.chat-panel .log-fold')!.click();
        tick();
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(expandedHeight, 1);
    });

    it.each(CASES)('grows the $rest $place panel by $input from its collapsed height, in width and height, and ends expanded at the dragged size (owner 2026-12-17)', async ({ place, rest, input }) => {
        const { ui, tick, emPx } = await collapsed(place, rest);
        const start = ui.drawn();
        // Woken at the grab: the folded panel's two lines are where it grows from.
        const from = CONTENT_HEIGHT.folded;
        const handle = ui.resize()!;
        const dx = 2 * STEP;
        const steps = 4;
        const heights: number[] = [];
        let drop: () => void;
        if (input === 'pointer') {
            handle.dispatchEvent(pointer('pointerdown', 500, 500));
            for (let i = 1; i <= steps; i++) {
                handle.dispatchEvent(pointer('pointermove', 500 + dx, 500 - i * STEP));
                tick();
                heights.push(ui.drawn().bottom - ui.drawn().top);
            }
            drop = () => handle.dispatchEvent(pointer('pointerup', 500 + dx, 500 - steps * STEP));
        } else {
            drop = grabAndDrag(ui, tick, handle, input, dx, 0);
            for (let i = 1; i <= steps; i++) {
                if (input === 'keyboard') ui.key(handle, 'ArrowUp');
                else expect(ui.pad.press(LibGamepadButton.DPAD_UP)).toBe(true);
                tick();
                heights.push(ui.drawn().bottom - ui.drawn().top);
            }
        }

        // Every frame of the drag: one step taller than the last, from the
        // collapsed height, never the saved expanded height.
        heights.forEach((height, i) => expect(height).toBeCloseTo(from + (i + 1) * STEP, 1));
        const grown = from + steps * STEP;
        const panel = ui.panel()!;
        expect(panel.classList).toContain('layout-dragging');
        // Unfolded for the preview: the whole log in the box it is dragged to.
        expect(panel.classList).not.toContain('log-folded');
        expect(panel.classList).not.toContain('idle');
        expect(ui.drawn().left).toBeCloseTo(start.left, 1);
        expect(ui.drawn().right).toBeCloseTo(start.right + dx, 1);
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        // The fade holds off however long the drag takes.
        vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
        tick();
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(grown, 1);

        drop();
        tick();
        // Expanded, at the size it was let go at, on the same left edge and foot: nothing jumps.
        const after = ui.panel()!;
        expect(after.classList).toContain('floating');
        expect(after.classList).not.toContain('layout-dragging');
        expect(after.classList).not.toContain('log-folded');
        expect(ui.root.querySelector('.chat-panel .log-fold')!.getAttribute('aria-expanded')).toBe('true');
        expectBox(ui.drawn(), { left: start.left, top: start.bottom - grown, right: start.right + dx, bottom: start.bottom });
        const saved = ui.settings.chatLayout()!;
        expect(saved.widthEm).toBeCloseTo((start.right - start.left + dx) / emPx, 3);
        expect(saved.heightEm).toBeCloseTo(grown / emPx, 3);
        expect(ui.announced()).toBe('story.chat.layout.resized');

        // Expanded by the player's own drag, it stays expanded however long it is quiet.
        vi.advanceTimersByTime(BALANCE.chatIdleFadeMs * 3);
        tick();
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expect(ui.panel()!.classList).not.toContain('idle');
        expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(grown, 1);

        // Folded again, it collapses onto the same foot.
        ui.root.querySelector<HTMLButtonElement>('.chat-panel .log-fold')!.click();
        tick();
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
    });

    /**
     * The owner's hybrid (2026-12-17, "no abrupt snapping"), where the
     * minimum height is above the folded panel: at a 20px em it is 90px
     * (`BALANCE.chatFloat.minHeightEm`), over the folded 64.
     */
    describe('where the minimum height is above the collapsed panel', () => {
        const EM = 20;
        const MIN = BALANCE.chatFloat.minHeightEm * EM;

        async function tall(place: Place) {
            const at = await collapsed(place, 'folded');
            (at.ui.root.querySelector('app-chat-widget') as HTMLElement).style.fontSize = `${EM}px`;
            expect(at.ui.frame().emPx).toBe(EM);
            DOCKED = dockedAt(EM);
            expect(MIN).toBeGreaterThan(CONTENT_HEIGHT.folded + STEP);
            const expandedHeight = place === 'docked' ? CONTENT_HEIGHT.expanded : FLOAT.heightEm * EM;
            return { ...at, expandedHeight };
        }

        const PLACES = (['docked', 'floating'] as const).map(place => ({ place }));

        it.each(PLACES)('a pointer let go short of the minimum leaves the $place panel collapsed, its width kept: a wobble never expands it', async ({ place }) => {
            const { ui, tick, expandedHeight } = await tall(place);
            const start = ui.drawn();
            const dx = 6 * STEP;
            // Up a little as it goes sideways: shown growing, as it is dragged.
            const drop = grabAndDrag(ui, tick, ui.resize()!, 'pointer', dx, -STEP);
            tick();
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(CONTENT_HEIGHT.folded + STEP, 1);
            expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);

            drop();
            tick();
            expect(ui.panel()!.classList).toContain('log-folded');
            expect(ui.root.querySelector('.chat-panel .log-fold')!.getAttribute('aria-expanded')).toBe('false');
            expect(ui.drawn().left).toBeCloseTo(start.left, 1);
            expect(ui.drawn().right - ui.drawn().left).toBeCloseTo(start.right - start.left + dx, 1);
            expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
            expectContentSized(ui, CONTENT_HEIGHT.folded);
            const saved = ui.settings.chatLayout()!;
            expect(saved.widthEm).toBeCloseTo((start.right - start.left + dx) / EM, 3);
            expect(saved.heightEm).toBeCloseTo(expandedHeight / EM, 3);
        });

        it.each(PLACES)('a pointer let go past the minimum expands the $place panel at the dragged size', async ({ place }) => {
            const { ui, tick } = await tall(place);
            const start = ui.drawn();
            const grown = CONTENT_HEIGHT.folded + 3 * STEP;
            expect(grown).toBeGreaterThan(MIN);
            const drop = grabAndDrag(ui, tick, ui.resize()!, 'pointer', 0, -3 * STEP);
            tick();
            expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(grown, 1);
            drop();
            tick();
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expectBox(ui.drawn(), { left: start.left, top: start.bottom - grown, right: start.right, bottom: start.bottom });
            expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(grown / EM, 3);
        });

        const STEPPED = (['docked', 'floating'] as const).flatMap(place =>
            (['keyboard', 'pad'] as const).map(input => ({ place, input })),
        );

        it.each(STEPPED)('one $input step up expands the $place panel to the minimum, and the next grows it one step more', async ({ place, input }) => {
            const { ui, tick } = await tall(place);
            const start = ui.drawn();
            const handle = ui.resize()!;
            const drop = grabAndDrag(ui, tick, handle, input, 0, -STEP);
            tick();
            // The first step is the expand: the minimum at once, unfolded.
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(MIN, 1);
            expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
            if (input === 'keyboard') ui.key(handle, 'ArrowUp');
            else expect(ui.pad.press(LibGamepadButton.DPAD_UP)).toBe(true);
            tick();
            expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(MIN + STEP, 1);
            drop();
            tick();
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expect(ui.root.querySelector('.chat-panel .log-fold')!.getAttribute('aria-expanded')).toBe('true');
            expectBox(ui.drawn(), { left: start.left, top: start.bottom - MIN - STEP, right: start.right, bottom: start.bottom });
            expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo((MIN + STEP) / EM, 3);
        });

        it('one arrow without a grab expands the docked panel to the minimum', async () => {
            const { ui, tick } = await tall('docked');
            ui.resize()!.focus();
            ui.key(ui.resize()!, 'ArrowUp');
            tick();
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expectBox(ui.drawn(), { ...DOCKED, top: DOCKED.bottom - MIN });
            expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(BALANCE.chatFloat.minHeightEm, 3);
        });

        it('a click that grabs, then the arrows, is a step: a pointer press let go is not a pointer drag', async () => {
            const { ui, tick } = await tall('floating');
            const handle = ui.resize()!;
            handle.dispatchEvent(pointer('pointerdown', 500, 500));
            handle.dispatchEvent(pointer('pointerup', 500, 500));
            handle.click();
            tick();
            expect(handle.getAttribute('aria-pressed')).toBe('true');
            ui.key(handle, 'ArrowUp');
            tick();
            expect(ui.drawn().bottom - ui.drawn().top).toBeCloseTo(MIN, 1);
            handle.click();
            tick();
            expect(ui.panel()!.classList).not.toContain('log-folded');
            expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(BALANCE.chatFloat.minHeightEm, 3);
        });
    });

    it('grows a folded docked panel by an arrow without a grab: one step taller, expanded', async () => {
        const { ui, tick, emPx } = await collapsed('docked', 'folded');
        ui.resize()!.focus();
        ui.key(ui.resize()!, 'ArrowUp');
        tick();
        const grown = CONTENT_HEIGHT.folded + STEP;
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expectBox(ui.drawn(), { ...DOCKED, top: DOCKED.bottom - grown });
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(grown / emPx, 3);
    });

    it('puts a growing folded panel back on Escape: folded, nothing saved, nothing left written', async () => {
        const { ui, tick } = await collapsed('docked', 'folded');
        const handle = ui.resize()!;
        handle.focus();
        handle.click();
        ui.key(handle, 'ArrowUp');
        ui.key(handle, 'ArrowUp');
        // Unfolded with its height, before any render: the docked preview is written at once.
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expect(ui.drawn()).toEqual({ ...DOCKED, top: DOCKED.bottom - CONTENT_HEIGHT.folded - 2 * STEP });
        // Put back before any render either: the fold comes back all the same.
        ui.key(handle, 'Escape');
        expect(ui.panel()!.classList).toContain('log-folded');
        tick();
        expect(ui.settings.chatLayout()).toBeUndefined();
        const panel = ui.docked()!;
        expect(panel.classList).toContain('log-folded');
        expect(panel.style.transform).toBe('');
        expect(panel.style.width).toBe('');
        expect(panel.style.height).toBe('');
        expect(ui.drawn()).toEqual({ ...DOCKED, top: DOCKED.bottom - CONTENT_HEIGHT.folded });
        expect(ui.announced()).toBe('story.chat.layout.restored');
    });

    it('folds the preview again when the grip comes back down to the collapsed height', async () => {
        const { ui, tick, expandedHeight, emPx } = await collapsed('floating', 'folded');
        const start = ui.drawn();
        const handle = ui.resize()!;
        handle.dispatchEvent(pointer('pointerdown', 500, 500));
        handle.dispatchEvent(pointer('pointermove', 500, 500 - 2 * STEP));
        tick();
        expect(ui.panel()!.classList).not.toContain('log-folded');
        handle.dispatchEvent(pointer('pointermove', 500, 500 + STEP));
        tick();
        expect(ui.panel()!.classList).toContain('log-folded');
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        handle.dispatchEvent(pointer('pointerup', 500, 500 + STEP));
        tick();
        expect(ui.panel()!.classList).toContain('log-folded');
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(expandedHeight / emPx, 3);
    });

    it('steps a folded docked panel by an arrow without a grab, at its own height', async () => {
        const { ui, tick, emPx } = await collapsed('docked', 'folded');
        ui.move()!.focus();
        ui.key(ui.move()!, 'ArrowUp');
        tick();
        expect(ui.drawn().bottom).toBeCloseTo(DOCKED.bottom - STEP, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(CONTENT_HEIGHT.expanded / emPx, 3);
    });

    it('puts a folded docked panel back on Escape: nothing saved, nothing left written', async () => {
        const { ui, tick } = await collapsed('docked', 'folded');
        const handle = ui.move()!;
        handle.focus();
        handle.click();
        ui.key(handle, 'ArrowUp');
        ui.key(handle, 'Escape');
        tick();
        expect(ui.settings.chatLayout()).toBeUndefined();
        const panel = ui.docked()!;
        expect(panel.style.transform).toBe('');
        expect(panel.style.width).toBe('');
        expect(panel.style.height).toBe('');
        expect(ui.drawn()).toEqual({ ...DOCKED, top: DOCKED.bottom - CONTENT_HEIGHT.folded });
        expect(ui.announced()).toBe('story.chat.layout.restored');
    });

    it('wakes a faded panel at the grab, before measuring it, so the handle taking focus changes nothing mid-drag', async () => {
        const { ui, tick } = await collapsed('floating', 'idle');
        const start = ui.drawn();
        expect(start.bottom - start.top).toBeCloseTo(CONTENT_HEIGHT.idle, 1);
        const handle = ui.move()!;
        // A mouse click on the faded panel's handle: nothing had focus in
        // it, so the grab comes first and the handle's focus after it.
        handle.click();
        // Woken synchronously, by the grab: the class is gone before any render.
        expect(ui.panel()!.classList).not.toContain('idle');
        expect(handle.ownerDocument.activeElement).toBe(handle);
        tick();
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        ui.pad.press(LibGamepadButton.DPAD_UP);
        tick();
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom - STEP, 1);
        expectContentSized(ui, CONTENT_HEIGHT.folded);
        ui.pad.press(LibGamepadButton.A);
        tick();
        // The drop starts the fade's clock again; focus left, it fades on the same foot.
        handle.blur();
        tick();
        vi.advanceTimersByTime(BALANCE.chatIdleFadeMs + 1);
        tick();
        expect(ui.panel()!.classList).toContain('idle');
        expect(ui.drawn().bottom).toBeCloseTo(start.bottom - STEP, 1);
        expectContentSized(ui, CONTENT_HEIGHT.idle);
    });
});

/** Narrow, and in the corner beside the dungeon's bar (owner 2026-12-31). */
describe('ChatWidgetComponent — made narrow, and put in the corner', () => {
    const EM = 12;
    const NARROW = { x: 0.5, y: 0.2, widthEm: chatMinWidth(EM) / EM, heightEm: 14 };
    const shown = (ui: Awaited<ReturnType<typeof setup>>, selector: string) => ui.root.querySelector(`.chat-panel ${selector}`) !== null;

    it('gives its field up for the button that opens the composer, which is wider than the log until it closes', async () => {
        const ui = await setup({ layout: NARROW });
        await ui.flushFrames();
        expect(ui.panel()!.classList).toContain('narrow');
        expect(['.talk-input', '.send-btn', '.narrow-chat', '.quick-btn'].map(s => shown(ui, s))).toEqual([false, false, true, true]);
        const width = () => ui.drawn().right - ui.drawn().left;
        expect(width()).toBeCloseTo(chatMinWidth(EM), 1);
        ui.root.querySelector<HTMLButtonElement>('.narrow-chat')!.click();
        await ui.detect();
        await ui.flushFrames();
        expect(ui.panel()!.classList).not.toContain('narrow');
        expect(shown(ui, '.talk-input')).toBe(true);
        expect(width()).toBeCloseTo(chatFooterWidth(EM, false), 1);
        ui.chat.panelOpen.set(false);
        await ui.detect();
        await ui.flushFrames();
        expect(width()).toBeCloseTo(chatMinWidth(EM), 1);
        expect(ui.settings.chatLayout(), 'and what was saved stays').toEqual(NARROW);
    });

    it.each([
        ['left wide is squeezed only so far', 30, BALANCE.chatFloat.squeezeWidthEm],
        ['made narrow is not squeezed at all', 9, 9],
    ])('a log the player %s by a HUD piece, then moved aside', async (_, widthEm, leastEm) => {
        const em = 20;
        const ui = await setup({ layout: { x: 0, y: 1, widthEm, heightEm: 10 } });
        ui.root.querySelector<HTMLElement>('app-chat-widget')!.style.fontSize = `${em}px`;
        const piece = document.createElement('div');
        piece.setAttribute(HUD_OBSTACLE_ATTR, '');
        for (const free of [leastEm * em + 1, leastEm * em - 1]) {
            // The bar's row, but for the first `free` px of it.
            piece.setAttribute('data-test-rect', [free + BALANCE.chatFloat.marginPx, VIEW.height - 200, VIEW.width, VIEW.height].join());
            document.body.append(piece);
            window.dispatchEvent(new Event('resize'));
            await ui.flushFrames();
            const { left, right, bottom } = ui.drawn();
            expect(right - left).toBeGreaterThanOrEqual(leastEm * em - 0.1);
            expect(bottom > VIEW.height - 200, `${free}px free`).toBe(free > leastEm * em);
        }
    });

    it('keeps the log\'s own width when its open composer is made taller', async () => {
        const ui = await setup({ layout: NARROW });
        ui.root.querySelector<HTMLButtonElement>('.narrow-chat')!.click();
        await ui.detect();
        await ui.flushFrames();
        ui.key(ui.resize()!, 'ArrowUp');
        await ui.detect();
        expect(ui.settings.chatLayout()!.widthEm).toBeCloseTo(NARROW.widthEm, 3);
        expect(ui.settings.chatLayout()!.heightEm).toBeCloseTo(NARROW.heightEm + BALANCE.chatFloat.stepPx / EM, 2);
    });

    it('dropped near the corner it stands in it, and a step out of it is not pulled back', async () => {
        const ui = await setup({ layout: NARROW });
        await ui.flushFrames();
        const at = ui.drawn();
        const handle = ui.move()!;
        handle.dispatchEvent(pointer('pointerdown', 500, 300));
        handle.dispatchEvent(pointer('pointermove', 500 + 30 - at.left, 300 + VIEW.height - 20 - at.bottom));
        handle.dispatchEvent(pointer('pointerup', 500 + 30 - at.left, 300 + VIEW.height - 20 - at.bottom));
        await ui.detect();
        expect(ui.settings.chatLayout()!.corner).toBe(true);
        expect(ui.drawn().left).toBeCloseTo(DOCKED.left, 1);
        expect(ui.drawn().bottom).toBeCloseTo(DOCKED.bottom, 1);
        ui.key(ui.move()!, 'ArrowRight');
        await ui.detect();
        expect(ui.settings.chatLayout()!.corner).toBeUndefined();
        expect(ui.drawn().left).toBeCloseTo(DOCKED.left + BALANCE.chatFloat.stepPx, 0);
    });
});

describe('ChatWidgetComponent — the log as a piece of the dungeon HUD (doc 116 §8)', () => {
    const SAVED: ChatLayout = { x: 0.5, y: 0.5, widthEm: 30, heightEm: 15 };

    async function onFloor(layout?: ChatLayout) {
        const ui = await setup(layout ? { layout } : {});
        const layoutService = TestBed.inject(PhoneLayoutService);
        ui.store.startDungeon();
        await ui.detect();
        return { ui, hud: layoutService };
    }

    it('says where it wants to stand on a floor, and nothing of it off one or in its dock', async () => {
        const { ui, hud } = await onFloor();
        expect(hud.logPiece()).not.toBeNull();
        expect(hud.logPiece()!.wants(), 'docked, it is where it is drawn').toBeNull();
        ui.settings.setChatLayout({ ...SAVED, corner: true });
        await ui.detect();
        expect(hud.logPiece()!.wants(), 'and in its corner').toBeNull();
        ui.settings.setChatLayout(SAVED);
        await ui.detect();
        const wants = hud.logPiece()!.wants()!;
        const at = layoutToRect(SAVED, ui.frame());
        expect([wants.left, wants.top, wants.right, wants.bottom]).toEqual([at.left, at.top, at.right, at.bottom]);
        ui.store.endDungeon();
        await ui.detect();
        expect(hud.logPiece()).toBeNull();
    });

    it('stands where the HUD stands it, for the place it wants now and no other', async () => {
        const { ui, hud } = await onFloor(SAVED);
        const wants = hud.logPiece()!.wants()!;
        const rect = { left: 40, top: 60, right: 40 + wants.right - wants.left, bottom: 60 + wants.bottom - wants.top };
        hud.logStand.set({ wants, rect });
        await ui.detect();
        expect([ui.drawn().left, ui.drawn().top]).toEqual([expect.closeTo(40, 0), expect.closeTo(60, 0)]);
        expect(ui.settings.chatLayout(), 'never saved').toEqual(SAVED);
        // Moved on, the answer is an old one.
        ui.settings.setChatLayout({ ...SAVED, x: 0.9 });
        await ui.detect();
        expect(ui.drawn().left).toBeCloseTo(layoutToRect({ ...SAVED, x: 0.9 }, ui.frame()).left, 0);
    });

    it('is open and out of reach while the HUD is arranged, and as it was after', async () => {
        const { ui, hud } = await onFloor(SAVED);
        ui.settings.setDungeonHud('log', 'collapsed');
        await ui.detect();
        expect(ui.panel()!.classList).toContain('log-folded');
        expect(hud.logPiece()!.opensTo()).toBeCloseTo(15 * ui.frame().emPx, 1);
        expect(hud.logPiece()!.wants()!.top, 'folded, it wants no more than it takes').toBeGreaterThan(layoutToRect(SAVED, ui.frame()).top);
        TestBed.inject(HudArrangeService).open();
        await ui.detect();
        expect(ui.panel()!.classList).not.toContain('log-folded');
        expect(ui.panel()!.hasAttribute('inert')).toBe(true);
        expect(hud.logPiece()!.opensTo()).toBeNull();
        TestBed.inject(HudArrangeService).close();
        await ui.detect();
        expect(ui.panel()!.classList).toContain('log-folded');
        expect(ui.panel()!.hasAttribute('inert')).toBe(false);
    });

    it('sized on the bar it stays in its dock at that size, and is as it was over a bar with room beside it', async () => {
        const SIZED: ChatLayout = { ...SAVED, widthEm: 20, heightEm: 12, corner: true, overBar: true };
        const { ui, hud } = await onFloor();
        expect(hud.logPiece()!.onBar(), 'beside the bar').toBeNull();
        hud.setHudBox({ width: 1280, height: 720 });
        await ui.detect();
        expect(hud.logPiece()!.onBar()).toEqual({ least: chatFooterWidth(ui.frame().emPx, false), usual: null });
        const style = () => ui.panel()!.getAttribute('style') ?? '';
        // Put in the corner beside another bar, it is its usual size on this one.
        ui.settings.setChatLayout({ ...SIZED, overBar: undefined } as ChatLayout);
        await ui.detect();
        expect(style()).not.toContain('20em');

        ui.settings.setChatLayout(SIZED);
        TestBed.inject(HudArrangeService).open();
        ui.settings.setDungeonHud('log', 'expanded');
        await ui.detect();
        expect(ui.panel()!.classList).not.toContain('floating');
        expect(style()).toContain('20em');
        expect(style()).toContain('12em');
        expect(hud.logPiece()!.wants()).toBeNull();
        const before = style();
        expect(hud.logPiece()!.onBar()!.usual).not.toBeNull();
        expect(style(), 'measured without it, and given back').toBe(before);
    });

    it('open in its dock, keeps to the room the player\'s pieces leave it, and to the dock\'s rule over the usual layout (#8417)', async () => {
        const { ui, hud } = await onFloor();
        const piece = document.createElement('div');
        piece.setAttribute(HUD_OBSTACLE_ATTR, '');
        // Over the left of the docked panel, down to its foot.
        piece.setAttribute('data-test-rect', [0, 300, 60, DOCKED.bottom].join());
        document.body.append(piece);
        expect(hud.logPiece()!.composing()).toBe(false);
        ui.chat.panelOpen.set(true);
        await ui.detect();
        await ui.flushFrames();
        expect(hud.logPiece()!.composing()).toBe(true);
        const { style } = ui.panel()!;
        expect([style.maxWidth, style.translate]).toEqual(['', '']);
        hud.hudArranged.set(true);
        await ui.detect();
        await ui.flushFrames();
        expect(ui.panel()!.classList, 'still the dock\'s').not.toContain('floating');
        expect(px(style.translate)).toBeCloseTo(60 + BALANCE.chatComposerObstacleGapPx - DOCKED.left, -1);
        expect(px(style.maxWidth)).toBeCloseTo(DOCKED.right - 60 - BALANCE.chatComposerObstacleGapPx, -1);
        ui.chat.panelOpen.set(false);
        await ui.detect();
        await ui.flushFrames();
        expect([style.maxWidth, style.translate, style.maxHeight]).toEqual(['', '', '']);
        piece.remove();
    });

    it('open in the corner, keeps off a piece in its box, and is not cut for one beside it (#8417)', async () => {
        const { ui, hud } = await onFloor({ ...SAVED, widthEm: 25, corner: true });
        hud.hudArranged.set(true);
        ui.chat.panelOpen.set(true);
        await ui.detect();
        await ui.flushFrames();
        const free = ui.drawn();
        const piece = document.createElement('div');
        piece.setAttribute(HUD_OBSTACLE_ATTR, '');
        const stands = async (rect: readonly number[]) => {
            piece.setAttribute('data-test-rect', rect.join());
            document.body.append(piece);
            window.dispatchEvent(new Event('resize'));
            await ui.flushFrames();
            await ui.detect();
            return ui.drawn();
        };
        expect(await stands([free.right + 5, free.top, free.right + 200, free.bottom])).toEqual(free);
        const cut = await stands([free.left, free.top - 100, free.right, free.top + 20]);
        expect(cut.top).toBeCloseTo(free.top + 20 + BALANCE.chatFloat.marginPx, 0);
        piece.remove();
    });

    it('made narrow and folded, is no taller than the whole log', async () => {
        const { ui, hud } = await onFloor(SAVED);
        ui.settings.setDungeonHud('log', 'collapsed');
        await ui.detect();
        expect(px(ui.panel()!.style.maxHeight)).toBeCloseTo(15 * ui.frame().emPx, 1);
        expect(ui.panel()!.style.height).toBe('');

        // Nor than the room the HUD has for it, where that is less than its two lines take.
        const wants = hud.logPiece()!.wants()!;
        hud.logStand.set({ wants, rect: { ...wants, top: wants.bottom - 50 } });
        await ui.detect();
        expect(ui.panel()!.style.maxHeight).toBe('50px');
        hud.logStand.set({ wants, rect: wants });
        await ui.detect();
        expect(px(ui.panel()!.style.maxHeight)).toBeCloseTo(15 * ui.frame().emPx, 1);
    });
});
