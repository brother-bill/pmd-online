import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { UI_PHONE_LAYOUT_QUERY } from '../../../config/ui-scale.config';
import { HudDockComponent, hudDockClearance, hudDockEndInlineReach, hudDockFloorReach, hudDockReach } from './hud-dock.component';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { HudDockItemDirective } from './hud-dock-item.directive';
import { HudDockLaneComponent } from './hud-dock-lane.component';
import {
    HUD_DOCK_BLOCK_SIZE_VAR,
    HUD_DOCK_INLINE_SIZE_VAR,
    HUD_DOCK_START_BLOCK_SIZE_VAR,
    HUD_DOCK_START_INLINE_SIZE_VAR,
    HudDockService,
    type HudDockSide,
    type HudDockView,
    hudBarBlockSize,
    hudBarInlineStart,
    hudBlockEnd,
    hudInlineEnd,
    hudPartyBlockEnd,
} from './hud-dock.service';

/**
 * #3112: three things lived in the bottom-right corner, each placed on its
 * own (the chat pill against the viewport, the house's Decorate/Residents in
 * design space, the 3D walk view's "2D view" in its stage), and they
 * overlapped. These pin the one dock they all render into now.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach `process` via globalThis (the note ui-scale.config.spec.ts carries).
const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const read = (relative: string) => readFileSync(join(appRoot, relative), 'utf8');

/** Two components, each declaring a dock item where its logic lives. */
@Component({
    standalone: true,
    imports: [HudDockComponent, HudDockLaneComponent, HudDockItemDirective],
    template: `
        <app-hud-dock />
        <app-hud-dock-lane class="over" side="view" />
        <app-hud-dock-lane class="next" side="beside" />
        @if (house()) {
        <ng-template appHudDockItem [dockOrder]="20"><span class="item house">house</span></ng-template>
        }
        @if (chat()) {
        <ng-template appHudDockItem [dockOrder]="0" [dockSide]="chatSide()"><span class="item chat">{{ chatText() }}</span></ng-template>
        }
        @if (walk()) {
        <ng-template appHudDockItem [dockOrder]="order()"><span class="item walk">walk</span></ng-template>
        }
        @if (speaker()) {
        <ng-template appHudDockItem [dockOrder]="40" dockSide="float"><span class="item speaker">speaker</span></ng-template>
        }
    `,
})
class DockHost {
    readonly house = signal(true);
    readonly chat = signal(true);
    readonly walk = signal(true);
    readonly speaker = signal(false);
    readonly chatText = signal('chat');
    readonly order = signal(10);
    readonly chatSide = signal<HudDockSide>('end');
}

function setup() {
    TestBed.configureTestingModule({
        imports: [DockHost],
        providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
    });
    const fixture = TestBed.createComponent(DockHost);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const dock = root.querySelector<HTMLElement>('app-hud-dock')!;
    return {
        fixture,
        host: fixture.componentInstance,
        dock,
        service: TestBed.inject(HudDockService),
        order: () => Array.from(dock.querySelectorAll('.item')).map(el => el.classList[1]),
        detect: () => fixture.detectChanges(),
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('HudDockComponent — one dock, every corner item in it', () => {
    it('renders the corner item first and the rest in dockOrder', () => {
        const ui = setup();
        // Flex row-reverse puts the FIRST child in the corner.
        expect(ui.order()).toEqual(['chat', 'walk', 'house']);
        ui.host.order.set(30);
        ui.detect();
        expect(ui.order()).toEqual(['chat', 'house', 'walk']);
    });

    it('comes and goes with the item template’s own @if', () => {
        const ui = setup();
        ui.host.house.set(false);
        ui.detect();
        expect(ui.order()).toEqual(['chat', 'walk']);
        ui.host.house.set(true);
        ui.host.chat.set(false);
        ui.detect();
        expect(ui.order()).toEqual(['walk', 'house']);
        expect(ui.service.items()).toHaveLength(2);
    });

    it('hands an item to a full view\'s lanes and takes it back, one place at a time', () => {
        const ui = setup();
        const root = ui.dock.parentElement!;
        const where = () => ['app-hud-dock', '.over', '.next'].filter(lane => root.querySelector(`${lane} .item.chat`));
        expect(where()).toEqual(['app-hud-dock']);
        for (const [side, lane] of [['view', '.over'], ['beside', '.next'], ['end', 'app-hud-dock']] as const) {
            ui.host.chatSide.set(side);
            ui.detect();
            expect(where(), side).toEqual([lane]);
        }
        // Alone in a lane, it leaves the covered dock with nothing to announce.
        ui.host.house.set(false);
        ui.host.walk.set(false);
        ui.host.chatSide.set('view');
        ui.detect();
        expect(ui.dock.getAttribute('role')).toBeNull();
    });

    it('has one open view, and an old one\'s release leaves a newer one up', () => {
        const { service } = setup();
        const view = (): HudDockView => ({ compact: signal(false), focusBack: () => undefined });
        const [first, second] = [view(), view()];
        expect(service.view()).toBeNull();
        const closeFirst = service.openView(first);
        const closeSecond = service.openView(second);
        closeFirst();
        expect(service.view()).toBe(second);
        closeSecond();
        expect(service.view()).toBeNull();
    });

    it('keeps an item bound to the component that declared it', () => {
        const ui = setup();
        ui.host.chatText.set('two unread');
        ui.detect();
        expect(ui.dock.querySelector('.chat')?.textContent).toBe('two unread');
    });

    it('moves an item to the start lane (the desktop battle log, doc 69 §3 [F], H8) and back', () => {
        const ui = setup();
        ui.host.chatSide.set('start');
        ui.detect();
        const lane = ui.dock.querySelector('.hud-dock-start')!;
        expect(lane).not.toBeNull();
        expect(lane.querySelector('.chat')).not.toBeNull();
        expect(ui.service.endItems().length).toBe(2);
        expect(ui.service.startItems().length).toBe(1);
        expect(ui.order()).toEqual(['walk', 'house', 'chat']);
        ui.host.chatSide.set('end');
        ui.detect();
        expect(ui.dock.querySelector('.hud-dock-start .chat')).toBeNull();
        expect(ui.order()).toEqual(['chat', 'walk', 'house']);
    });

    it('is a named group only while it holds something', () => {
        const ui = setup();
        expect(ui.dock.getAttribute('role')).toBe('group');
        expect(ui.dock.getAttribute('aria-label')).toBe('story.common.hudDock.label');
        ui.host.house.set(false);
        ui.host.chat.set(false);
        ui.host.walk.set(false);
        ui.detect();
        expect(ui.service.items()).toHaveLength(0);
        // An empty group is a stop that announces nothing.
        expect(ui.dock.hasAttribute('role')).toBe(false);
        expect(ui.dock.hasAttribute('aria-label')).toBe(false);
    });

    it('publishes how far it reaches into the game view on its container', async () => {
        const ui = setup();
        await ui.fixture.whenStable();
        const box = ui.dock.parentElement!;
        // jsdom lays nothing out: hand it a 1920x1080 canvas box and a dock
        // 63px tall resting 12px off its bottom edge.
        box.getBoundingClientRect = () => ({ top: 0, bottom: 1080 }) as DOMRect;
        ui.dock.getBoundingClientRect = () => ({ top: 1005, bottom: 1068 }) as DOMRect;
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_BLOCK_SIZE_VAR)).toBe('75px');
        expect(ui.service.blockSize()).toBe(75);

        // Empty, it reserves nothing, wherever its box last measured.
        ui.host.house.set(false);
        ui.host.chat.set(false);
        ui.host.walk.set(false);
        ui.detect();
        await ui.fixture.whenStable();
        expect(box.style.getPropertyValue(HUD_DOCK_BLOCK_SIZE_VAR)).toBe('0px');

        // Gone, it takes the property with it.
        ui.fixture.destroy();
        expect(box.style.getPropertyValue(HUD_DOCK_BLOCK_SIZE_VAR)).toBe('');
        expect(ui.service.blockSize()).toBe(0);
    });
});

describe('the start lane\'s reach — the docked chat, and the chat floating (#6128)', () => {
    it('reaches as far as the docked chat, and nothing once the chat leaves the dock', async () => {
        const ui = setup();
        ui.host.chatSide.set('start');
        ui.detect();
        await ui.fixture.whenStable();
        const box = ui.dock.parentElement!;
        // A 1920x1080 canvas box; the docked chat 468x240 in its bottom-left corner.
        box.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1920, bottom: 1080 }) as DOMRect;
        const lane = ui.dock.querySelector<HTMLElement>('.hud-dock-start')!;
        lane.getBoundingClientRect = () =>
            ({ left: 0, top: 828, right: 468, bottom: 1068, width: 468, height: 240 }) as DOMRect;
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_START_BLOCK_SIZE_VAR)).toBe('252px');
        expect(box.style.getPropertyValue(HUD_DOCK_START_INLINE_SIZE_VAR)).toBe('468px');
        expect(ui.service.startBounds()).not.toBeNull();

        // A docked item narrower than the lane at its floor leaves the lane's reach.
        const chat = lane.querySelector<HTMLElement>('.chat')!;
        chat.getBoundingClientRect = () =>
            ({ left: 10, top: 828, right: 478, bottom: 1068, width: 468, height: 240 }) as DOMRect;
        chat.style.minWidth = '300px';
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_START_INLINE_SIZE_VAR)).toBe('468px');

        // Its floor past the lane is the reach (nightly 2026-12-16: the chat's
        // 140px + 10em floor is 380 CSS px at 1280x720, the lane's 13em 312, and
        // the bar came in under a log that could shrink no further).
        lane.getBoundingClientRect = () =>
            ({ left: 12, top: 549, right: 324, bottom: 708, width: 312, height: 159 }) as DOMRect;
        chat.getBoundingClientRect = () =>
            ({ left: 11, top: 549, right: 391, bottom: 709, width: 380, height: 160 }) as DOMRect;
        chat.style.minWidth = '380px';
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_START_INLINE_SIZE_VAR)).toBe('391px');
        // The block reach and the lane's own bounds stay the lane's.
        expect(ui.service.startBounds()).toEqual({ left: 12, top: 549, right: 324, bottom: 708 });

        // Moved or resized, the chat floats in screen space and registers no
        // dock item: the lane goes, and its reach with it.
        ui.host.chat.set(false);
        ui.detect();
        await ui.fixture.whenStable();
        expect(ui.dock.querySelector('.hud-dock-start')).toBeNull();
        expect(box.style.getPropertyValue(HUD_DOCK_START_BLOCK_SIZE_VAR)).toBe('0px');
        expect(box.style.getPropertyValue(HUD_DOCK_START_INLINE_SIZE_VAR)).toBe('0px');
        expect(ui.service.startBounds()).toBeNull();
    });
});

describe('the start lane is measured again when it alone changes size (#7763)', () => {
    it('watches the lane while it is there, and lets it go with it', async () => {
        const watched = new Set<Element>();
        vi.stubGlobal('ResizeObserver', class {
            observe(el: Element): void { watched.add(el); }
            unobserve(el: Element): void { watched.delete(el); }
            disconnect(): void { watched.clear(); }
        });
        try {
            const ui = setup();
            await ui.fixture.whenStable();
            const lane = () => ui.dock.querySelector('.hud-dock-start');
            expect([...watched].some(el => el.matches('.hud-dock-start'))).toBe(false);
            ui.host.chatSide.set('start');
            ui.detect();
            await ui.fixture.whenStable();
            expect(lane()).not.toBeNull();
            expect(watched.has(lane()!)).toBe(true);
            ui.host.chatSide.set('end');
            ui.detect();
            await ui.fixture.whenStable();
            expect([...watched].some(el => el.matches('.hud-dock-start'))).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('hudDockFloorReach — a start item at its floor, which the dungeon bar keeps clear of', () => {
    const box = { left: 0, right: 1280 };

    it('is the item left edge plus its min-width, from the box left edge, rounded up', () => {
        expect(hudDockFloorReach({ left: 11 }, 380, box)).toBe(391);
        expect(hudDockFloorReach({ left: 10.5 }, 300.2, { left: 0.5, right: 1280 })).toBe(311);
    });

    it('is nothing for an item with no floor', () => {
        expect(hudDockFloorReach({ left: 11 }, 0, box)).toBe(0);
        expect(hudDockFloorReach({ left: 11 }, Number.NaN, box)).toBe(0);
    });

    it('is nothing for an item outside the box', () => {
        expect(hudDockFloorReach({ left: 1300 }, 380, box)).toBe(0);
    });
});

describe('the end row\'s inline reach — where the touch landscape clock stands', () => {
    it('is the box\'s right edge to the leftmost item of the end row', async () => {
        const ui = setup();
        await ui.fixture.whenStable();
        const box = ui.dock.parentElement!;
        // An 844px landscape phone: the chat panel docked top-right, 354px
        // wide, 12px in, and two more items to its left.
        box.getBoundingClientRect = () => ({ top: 0, bottom: 390, left: 0, right: 844 }) as DOMRect;
        ui.dock.getBoundingClientRect = () => ({ top: 12, bottom: 139 }) as DOMRect;
        const place = (cls: string, left: number, right: number) => {
            ui.dock.querySelector<HTMLElement>(`.${cls}`)!.getBoundingClientRect = () =>
                ({ left, right, width: right - left, height: 40 }) as DOMRect;
        };
        place('chat', 478, 832);
        place('walk', 400, 470);
        place('house', 300, 390);
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_INLINE_SIZE_VAR)).toBe('544px');

        // The start lane is not the end row.
        ui.host.house.set(false);
        ui.host.walk.set(false);
        ui.detect();
        await ui.fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_INLINE_SIZE_VAR)).toBe('366px');
        ui.host.chatSide.set('start');
        ui.detect();
        await ui.fixture.whenStable();
        window.dispatchEvent(new Event('resize'));
        expect(box.style.getPropertyValue(HUD_DOCK_INLINE_SIZE_VAR)).toBe('0px');

        ui.fixture.destroy();
        expect(box.style.getPropertyValue(HUD_DOCK_INLINE_SIZE_VAR)).toBe('');
    });

    it('reaches nothing from outside the box', () => {
        const box = { left: 0, right: 844 };
        expect(hudDockEndInlineReach({ left: 478, right: 832 }, box)).toBe(366);
        expect(hudDockEndInlineReach({ left: 900, right: 1000 }, box)).toBe(0);
    });

    it('puts the clock and the online badge left of the row, not under it, in touch landscape', () => {
        // Under it, a chat panel with 44px controls and a growing log pushed
        // the clock onto the deck's R (hub audit 2026-11-06).
        const landscape = /@media \(hover: none\) and \(pointer: coarse\) and \(orientation: landscape\) \{([^@]*)\}/;
        for (const path of [
            'src/app/features/town/ui/hub-clock/hub-clock.component.ts',
            'src/app/features/town/ui/hub-online-badge/hub-online-badge.component.ts',
        ]) {
            const rule = landscape.exec(read(path))?.[1] ?? '';
            expect(rule, path).toMatch(/right:\s*calc\(var\(--hub-clock-edge\) \+ var\(--hud-dock-inline-size, 0px\) \/ var\(--ui-scale, 1\)\)/);
            expect(rule, path).not.toMatch(/--hud-dock-block-size/);
        }
    });
});

describe('HudDockComponent — the float lane takes no room (owner 2026-12-09)', () => {
    // The quick mute's speaker sat in the end row: muting widened the row
    // (the touch landscape clock stepped left) or wrapped it (the dungeon
    // frame and the home editor stepped up). Out of the row it moves nothing.
    const styles = () => read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');

    it('renders a float item in its own lane, out of the end row and the start lane', () => {
        const ui = setup();
        ui.host.speaker.set(true);
        ui.detect();
        const lane = ui.dock.querySelector('.hud-dock-float')!;
        expect(lane.querySelector('.speaker')).not.toBeNull();
        expect(ui.dock.querySelector(':scope > .hud-dock-item .speaker')).toBeNull();
        expect(ui.service.endItems().map(item => item.order())).toEqual([0, 10, 20]);
        expect(ui.service.floatItems()).toHaveLength(1);
        expect(ui.dock.getAttribute('role')).toBe('group');

        ui.host.speaker.set(false);
        ui.detect();
        expect(ui.dock.querySelector('.hud-dock-float')).toBeNull();
    });

    it('is a named group with nothing else docked', () => {
        const ui = setup();
        ui.host.house.set(false);
        ui.host.chat.set(false);
        ui.host.walk.set(false);
        ui.host.speaker.set(true);
        ui.detect();
        expect(ui.dock.getAttribute('role')).toBe('group');
    });

    it('leaves every reach the dock publishes where it was', async () => {
        const ui = setup();
        await ui.fixture.whenStable();
        const box = ui.dock.parentElement!;
        box.getBoundingClientRect = () => ({ top: 0, bottom: 390, left: 0, right: 844 }) as DOMRect;
        ui.dock.getBoundingClientRect = () => ({ top: 12, bottom: 139, left: 12, right: 832, width: 820, height: 127 }) as DOMRect;
        const place = (cls: string, left: number, right: number) => {
            ui.dock.querySelector<HTMLElement>(`.${cls}`)!.getBoundingClientRect = () =>
                ({ left, right, top: 12, bottom: 52, width: right - left, height: 40 }) as DOMRect;
        };
        place('chat', 478, 832);
        place('walk', 400, 470);
        place('house', 300, 390);
        window.dispatchEvent(new Event('resize'));
        const published = () => [
            box.style.getPropertyValue(HUD_DOCK_BLOCK_SIZE_VAR),
            box.style.getPropertyValue(HUD_DOCK_INLINE_SIZE_VAR),
            JSON.stringify(ui.service.clearance()),
            JSON.stringify(ui.service.bounds()),
        ];
        const before = published();

        ui.host.speaker.set(true);
        ui.detect();
        await ui.fixture.whenStable();
        // Far left of the row, where an item in it would have stood.
        place('speaker', 100, 290);
        window.dispatchEvent(new Event('resize'));
        expect(published()).toEqual(before);
    });

    it('is positioned out of the flow, over the end row and over the dungeon bar on a desktop', () => {
        const rule = /\n {12}\.hud-dock-float \{([^}]*)\}/.exec(styles())?.[1] ?? '';
        expect(rule).toMatch(/position:\s*absolute/);
        expect(rule).toMatch(/bottom:\s*max\(calc\(100% \+ 0\.5em\), calc\(var\(--hud-bar-block-size, 0px\) - 12px \+ 0\.5em\)\)/);
    });

    it('goes into the canvas strip on a portrait phone, and under the row, clear of the deck, in landscape', () => {
        const css = styles();
        const portrait = css.slice(css.indexOf('(orientation: portrait) {'), css.indexOf('(orientation: landscape) {'));
        expect(portrait).toMatch(/\.hud-dock-float \{\s*bottom: calc\(100% \+ var\(--pmd-touch-band-gap, var\(--pmd-touch-shoulder-h, 64px\)\) \+ 16px\);/);
        const landscape = css.slice(css.indexOf('(orientation: landscape) {'), css.indexOf('(max-height: 500px)'));
        expect(landscape).toMatch(/\.hud-dock-float \{\s*top: calc\(100% \+ 0\.5em\);/);
        expect(landscape).toContain('var(--pmd-touch-end-band, 0px)');
    });

    it('is where the quick mute docks its speaker', () => {
        expect(read('src/app/features/settings/ui/mute-shortcut/mute-shortcut.component.ts')).toContain(
            'appHudDockItem [dockOrder]="40" dockSide="float"',
        );
    });
});

describe('hudBarBlockSize — how far the dungeon bar reaches up, for the float lane', () => {
    const box = { top: 100, bottom: 1180 };

    it('is the bar top from the box bottom edge, rounded up', () => {
        expect(hudBarBlockSize({ top: 1043.4, bottom: 1164, height: 120.6 }, box)).toBe(137);
    });

    it('is null for a bar with no box or outside the canvas box', () => {
        expect(hudBarBlockSize({ top: 0, bottom: 0, height: 0 }, box)).toBeNull();
        expect(hudBarBlockSize({ top: 1200, bottom: 1300, height: 100 }, box)).toBeNull();
        expect(hudBarBlockSize({ top: 0, bottom: 90, height: 90 }, box)).toBeNull();
    });

    it('stops at the box top for a bar taller than the box', () => {
        expect(hudBarBlockSize({ top: 50, bottom: 1150, height: 1100 }, box)).toBe(1080);
    });
});

describe('hudDockReach — the reserve a design-space panel takes', () => {
    const box = { top: 0, bottom: 1080 };

    it('is the inset plus the height from the bottom edge on a desktop', () => {
        expect(hudDockReach({ top: 1005, bottom: 1068 }, box)).toBe(75);
    });

    it('is measured from the top when the dock is anchored there (touch landscape)', () => {
        expect(hudDockReach({ top: 12, bottom: 75.2 }, box)).toBe(76);
    });

    it('is nothing when the dock sits outside the canvas (a portrait phone)', () => {
        // The canvas strip is 390x219; the dock is under it, over the deck.
        expect(hudDockReach({ top: 289, bottom: 352 }, { top: 0, bottom: 219 })).toBe(0);
    });
});

describe('hudDockClearance — what a panel outside the dock stands clear of', () => {
    const box = { top: 0, bottom: 1440 };

    it('takes the taller of the two bottom corners on a desktop', () => {
        // The end row ("2D view") and the start lane (the chat's log), both 12px off the bottom.
        expect(hudDockClearance([{ top: 1360, bottom: 1428 }, { top: 1345, bottom: 1428 }], box)).toEqual({ bottom: 95, top: 0 });
    });

    it('counts a row anchored at the top toward the top (touch landscape)', () => {
        expect(hudDockClearance([{ top: 12, bottom: 63.4 }], { top: 0, bottom: 390 })).toEqual({ bottom: 0, top: 64 });
    });

    it('counts nothing outside the box (a portrait phone) and nothing with no height', () => {
        expect(hudDockClearance([{ top: 291, bottom: 343 }], { top: 0, bottom: 219 })).toEqual({ bottom: 0, top: 0 });
        expect(hudDockClearance([{ top: 1428, bottom: 1428 }], box)).toEqual({ bottom: 0, top: 0 });
    });
});

describe('HudDockComponent — its sizing and its mount point', () => {
    const source = read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');
    const styles = source.slice(source.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');

    it('magnifies ONE font size off --ui-magnification, by the chat widget’s recipe', () => {
        // The same expression as the chat's host, so the chat's em lengths
        // mean the same in the dock as they did under its own host.
        // Floored by the one HUD text floor (styles.scss), which a touch
        // screen raises to a 12px rendered size of the game font.
        const host = /font-size:\s*max\(var\(--pmd-hud-text-floor, 12px\),\s*calc\(12px \* var\(--ui-magnification, 3\)\)\)/;
        expect(styles).toMatch(host);
        expect(read('src/app/features/multiplayer/ui/chat/chat-widget.component.ts')).toMatch(host);
        expect([...styles.matchAll(/font-size:/g)]).toHaveLength(1);
        expect(styles).not.toMatch(/--ui-font-scale/);
        // No pane mechanism: zoom would multiply the safe-area gutters.
        expect(styles).not.toMatch(/^\s*zoom:/m);
        expect(styles).toMatch(/env\(safe-area-inset/);
    });

    it('states the game font, which a libGameBtn outside a panel never inherited', () => {
        expect(styles).toMatch(/font-family:\s*var\(--ui-font-family\);/);
    });

    it('carries no focus or hover styles of its own', () => {
        expect(styles).not.toMatch(/:focus|:hover|outline:\s*none/);
    });

    it('is mounted once, inside the canvas box, after the HUD overlay', () => {
        const html = read('src/app/shell/phaser-game/phaser-game.component.html');
        expect([...html.matchAll(/<app-hud-dock/g)]).toHaveLength(1);
        const container = html.slice(html.indexOf('<div id="game-container">'), html.indexOf('</div>\n<!-- Virtual gamepad'));
        expect(container).toContain('<app-hud-dock />');
        expect(container.indexOf('<app-hud-dock')).toBeGreaterThan(container.indexOf('<app-ui-overlay'));
        expect(container.indexOf('<app-hud-dock')).toBeGreaterThan(container.indexOf('<app-home-3d-walk-host'));
    });

    it('is where the corner items render, with free orders', () => {
        const orders = [
            ['src/app/features/multiplayer/ui/chat/chat-widget.component.ts', 0],
            ['src/app/features/home/ui/home-3d/home-3d-walk-host.component.ts', 10],
            ['src/app/features/home/ui/home-editor/home-editor.component.ts', 20],
            ['src/app/features/home/ui/home-editor/home-editor.component.ts', 21],
        ] as const;
        for (const [file, order] of orders) {
            expect(read(file), file).toContain(`appHudDockItem [dockOrder]="${order}"`);
        }
        // None of them keeps a corner of its own any more.
        expect(read(orders[1][0])).not.toMatch(/\.walk-toggle \{[^}]*position:\s*absolute/);
        expect(read(orders[2][0])).not.toMatch(/\.(house-dock|dock-button) \{[^}]*position:\s*absolute/);
        // The walk mode's item is its host's, not the lazy view's: there from
        // the first frame of walk mode, while three.js is still loading.
        expect(read('src/app/features/home/view-3d/home/home-3d-view.component.ts')).not.toContain('appHudDockItem');
    });
});

/** A docked button, as the Friends button and the chat's are declared. */
@Component({
    standalone: true,
    imports: [HudDockComponent, HudDockItemDirective, LibGameButtonDirective],
    template: `
        <app-hud-dock />
        <ng-template appHudDockItem [dockOrder]="30">
            <button type="button" libGameBtn variant="secondary" class="docked">Friends</button>
        </ng-template>
    `,
})
class DockedButtonHost {}

describe('HudDockComponent — every docked button is solid over the game (owner 2026-12-06)', () => {
    /** The shared rule in styles.scss: .pmd-hud-btn's resting fills, declared on the dock's host too. */
    const globalStyles = read('src/styles.scss').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const fillRule = /^\.pmd-hud-btn,[^{]*\bapp-hud-dock\b[^{]*\{([^}]*)\}/m.exec(globalStyles)?.[1];

    /**
     * The value an element INHERITS for a custom property: the nearest
     * element, itself first, whose computed style declares it. jsdom
     * computes declared values but does not inherit custom properties, so
     * the walk is the cascade's last step done by hand.
     */
    function inherited(element: Element, name: string): { value: string; from: Element } | null {
        for (let node: Element | null = element; node; node = node.parentElement) {
            const value = getComputedStyle(node).getPropertyValue(name).trim();
            if (value) return { value, from: node };
        }
        return null;
    }

    /** WCAG 2.x contrast of two #rrggbb colors. */
    function contrast(a: string, b: string): number {
        const lum = (hex: string) => {
            const [r, g, bl] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        };
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    }

    let style: HTMLStyleElement | undefined;
    afterEach(() => style?.remove());

    it('declares the HUD button fills on the dock host in styles.scss', () => {
        expect(fillRule, 'styles.scss shares .pmd-hud-btn\'s fills with app-hud-dock').toBeDefined();
        expect(fillRule).toMatch(/--lib-game-btn-bg:\s*#[0-9a-f]{6};/i);
        expect(fillRule).toMatch(/--lib-game-btn-color:\s*#(?:fff|ffffff);/i);
    });

    it('renders a docked libGameBtn on a solid fill, its label at 4.5:1 or better', () => {
        style = document.createElement('style');
        style.textContent = `app-hud-dock {${fillRule ?? ''}}`;
        document.head.append(style);
        TestBed.configureTestingModule({
            imports: [DockedButtonHost],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const fixture = TestBed.createComponent(DockedButtonHost);
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const dock = root.querySelector('app-hud-dock')!;
        const button = dock.querySelector<HTMLButtonElement>('button.docked');
        expect(button, 'the item renders inside the dock').not.toBeNull();
        expect(button!.classList).toContain('lib-game-btn');
        // No class of its own: the fill reaches it from the dock's host.
        expect(button!.classList).not.toContain('pmd-hud-btn');

        const bg = inherited(button!, '--lib-game-btn-bg');
        const color = inherited(button!, '--lib-game-btn-color');
        expect(bg?.from).toBe(dock);
        expect(color?.from).toBe(dock);
        // Solid: a six-digit hex, never the lib's translucent wash.
        expect(bg!.value).toMatch(/^#[0-9a-f]{6}$/i);
        const label = color!.value.length === 4 ? `#${[...color!.value.slice(1)].map(d => d + d).join('')}` : color!.value;
        expect(contrast(label, bg!.value)).toBeGreaterThanOrEqual(4.5);
        // Hover and pressed stay solid too.
        for (const name of ['--lib-game-btn-bg-hover', '--lib-game-btn-bg-active']) {
            const fill = inherited(button!, name);
            expect(fill?.from, name).toBe(dock);
            expect(fill!.value, name).toMatch(/^#[0-9a-f]{6}$/i);
            expect(contrast(label, fill!.value), name).toBeGreaterThanOrEqual(4.5);
        }
    });
});

describe('HudDockComponent — every docked button has the neighbors’ box (owner 2026-12-10)', () => {
    const globalStyles = read('src/styles.scss').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    /** The dock's own geometry rule, its and its full-view lane's, apart from the shared fills. */
    const geometryRule = /(?<!,\s*)^app-hud-dock,\s*app-hud-dock-lane \{([^}]*)\}/m.exec(globalStyles)?.[1] ?? '';
    const token = (name: string) => new RegExp(`--lib-game-btn-${name}:\\s*([^;]+);`).exec(geometryRule)?.[1].trim();

    /** A rule's body in a component's styles, by its exact selector. */
    function ruleIn(file: string, selector: string): string {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const body = new RegExp(`^\\s*${escaped} \\{([^}]*)\\}`, 'm').exec(read(file))?.[1];
        expect(body, `${file} still has ${selector}`).toBeDefined();
        return body!;
    }
    const prop = (body: string, name: string) => new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`).exec(body)?.[1].trim();

    it('sets the corner, padding and edge in em on the dock host, never the generated px', () => {
        expect(token('radius')).toBe('0.25em');
        expect(token('padding')).toBe('0.3em 0.7em');
        // The edge's 1px is a floor, so a hairline never vanishes.
        expect(token('border-width')).toBe('max(1px, 0.03em)');
        expect(geometryRule).not.toMatch(/--ui-chrome/);
    });

    it('is the box the chat and the 2D/3D switch restate, which also stand outside the dock', () => {
        const chat = ruleIn('src/app/features/multiplayer/ui/chat/chat-widget.component.ts', '.chat-panel .lib-game-btn');
        const toggle = ruleIn('src/app/features/home/ui/view-3d-hint/view-3d-toggle.component.ts', '.walk-toggle');
        for (const [label, body] of [['chat', chat], ['2D/3D switch', toggle]] as const) {
            expect(prop(body, 'border-radius'), label).toBe(token('radius'));
            expect(prop(body, 'padding'), label).toBe(token('padding'));
            expect(prop(body, 'border-width'), label).toBe(token('border-width'));
        }
    });

    it('reaches the Friends, Decorate and mute buttons with no box of their own', () => {
        const friends = ruleIn('src/app/features/town/ui/hub-menu/hub-menu.component.ts', '.dock-friends');
        const decorate = ruleIn('src/app/features/home/ui/home-editor/home-editor.component.ts', '.dock-button');
        const mute = ruleIn('src/app/features/settings/ui/mute-shortcut/mute-shortcut.component.ts', '.mute-indicator');
        for (const [label, body] of [['Friends', friends], ['Decorate', decorate], ['mute', mute]] as const) {
            expect(body, label).not.toMatch(/border-radius|padding|border-width|--lib-game-btn-(radius|padding|border-width)/);
        }
    });

    it('is inherited by a docked libGameBtn from the dock host', () => {
        const style = document.createElement('style');
        style.textContent = `app-hud-dock {${geometryRule}}`;
        document.head.append(style);
        try {
            TestBed.configureTestingModule({
                imports: [DockedButtonHost],
                providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
            });
            const fixture = TestBed.createComponent(DockedButtonHost);
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            const dock = root.querySelector('app-hud-dock')!;
            const button = dock.querySelector<HTMLButtonElement>('button.docked')!;
            for (const name of ['radius', 'padding', 'border-width']) {
                // jsdom computes declared custom properties but does not inherit them.
                let node: Element | null = button;
                while (node && !getComputedStyle(node).getPropertyValue(`--lib-game-btn-${name}`).trim()) node = node.parentElement;
                expect(node, name).toBe(dock);
                expect(getComputedStyle(node!).getPropertyValue(`--lib-game-btn-${name}`).trim(), name).toBe(token(name));
            }
        } finally {
            style.remove();
        }
    });
});

describe('HudDockComponent — a phone held upright (owner 2026-12-27)', () => {
    it('draws the floor\'s log out of every row, and never measures it', () => {
        const ui = setup();
        ui.host.house.set(false);
        ui.host.walk.set(false);
        ui.host.chatSide.set('picture');
        ui.detect();
        expect(ui.dock.querySelector('.hud-dock-picture .chat')).not.toBeNull();
        expect(ui.dock.querySelector(':scope > .hud-dock-item .chat, .hud-dock-start .chat')).toBeNull();
        expect(ui.service.bounds()).toBeNull();
        expect(ui.dock.getAttribute('role')).toBe('group');
    });

    it('measures itself again when the row of buttons moves from over it to under it, with nothing resized', () => {
        const plan = signal<{ rowLow: boolean } | null>({ rowLow: false });
        TestBed.overrideProvider(UprightLayoutService, { useValue: { plan } });
        const ui = setup();
        let top = 291;
        vi.spyOn(ui.dock, 'getBoundingClientRect').mockImplementation(() => new DOMRect(8, top, 374, 128));
        window.dispatchEvent(new Event('resize'));
        expect(ui.service.bounds()?.top).toBe(291);
        top = 227;
        plan.set({ rowLow: true });
        ui.detect();
        expect(ui.service.bounds()?.top).toBe(227);
    });
});

describe('hudBarInlineStart — where the dungeon bar starts, for the floor log (owner 2026-11-04)', () => {
    const box = { left: 100, right: 2020 };

    it('is the bar left edge from the box left edge, floored', () => {
        expect(hudBarInlineStart({ left: 809.6, right: 2004, width: 1194.4 }, box)).toBe(709);
    });

    it('is null for a bar with no box or outside the canvas box', () => {
        expect(hudBarInlineStart({ left: 0, right: 0, width: 0 }, box)).toBeNull();
        expect(hudBarInlineStart({ left: 2100, right: 2300, width: 200 }, box)).toBeNull();
        expect(hudBarInlineStart({ left: -300, right: 50, width: 350 }, box)).toBeNull();
    });

    it('never goes negative for a bar that starts left of the box', () => {
        expect(hudBarInlineStart({ left: 60, right: 900, width: 840 }, box)).toBe(0);
    });
});

describe('hudPartyBlockEnd — where the party column would end, for the floor log (owner 2026-12-06)', () => {
    const box = { top: 0, bottom: 1440 };

    it('is the column’s rendered top plus its natural height, in screen px', () => {
        // 2560x1440: the overlay draws at 1.1547; a leader and a partner
        // (278 design px), standing whole: offset = scroll + borders.
        const rect = { top: 18.5, height: 278 * 1.1547 };
        expect(hudPartyBlockEnd(rect, { offsetHeight: 278, clientHeight: 276, scrollHeight: 276 }, box)).toBe(340);
    });

    it('counts what a capped column holds past its clipped foot', () => {
        // A full team, 863 design px of content in a column capped at 794.
        const rect = { top: 16, height: 794 };
        expect(hudPartyBlockEnd(rect, { offsetHeight: 794, clientHeight: 792, scrollHeight: 861 }, { top: 0, bottom: 1080 })).toBe(879);
    });

    it('is null for a column with no box or below the canvas box', () => {
        expect(hudPartyBlockEnd({ top: 16, height: 0 }, { offsetHeight: 0, clientHeight: 0, scrollHeight: 0 }, box)).toBeNull();
        expect(hudPartyBlockEnd({ top: 1500, height: 80 }, { offsetHeight: 80, clientHeight: 80, scrollHeight: 80 }, box)).toBeNull();
    });
});

/*
 * Owner 2026-12-09: on a phone on its side the floor's log sat top-right,
 * over the minimap, and pushed it down. It docks in the start lane there,
 * which this rule places top-left: between the party column and HP / Belly,
 * whose edges the dungeon HUD publishes, and under the pill's row when that
 * gap is too narrow. Its height cap is the chat panel's (the deck's room
 * under the lane, touch-deck-band.ts).
 */
describe('HudDockComponent — the start lane on a touch screen on its side (owner 2026-12-09)', () => {
    const source = read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');
    const styles = source.slice(source.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');
    const landscapeAt = styles.indexOf('@media (hover: none) and (pointer: coarse) and (orientation: landscape) {');
    const landscape = styles.slice(landscapeAt, styles.indexOf('\n            }\n', landscapeAt));
    const lane = landscape.slice(landscape.indexOf('.hud-dock-start {'), landscape.indexOf('\n                }', landscape.indexOf('.hud-dock-start {')));

    it('is placed top-left, out of the end row, never in the minimap\'s corner', () => {
        expect(landscapeAt).toBeGreaterThan(-1);
        expect(lane).toMatch(/position:\s*absolute;/);
        expect(lane).toMatch(/bottom:\s*auto;/);
        expect(lane).toMatch(/\bleft:/);
        expect(lane).not.toMatch(/\bright:/);
        // At most the left 42% of the screen: the minimap's column is the right.
        expect(lane).toMatch(/max-width:\s*42vw;/);
    });

    it('starts right of the party column and stops short of HP / Belly', () => {
        expect(lane).toMatch(/--lane-left:\s*max\(var\(--hud-dock-host-left\),\s*calc\(var\(--hud-party-inline-end, 0px\) \+ 8px\)\);/);
        expect(lane).toMatch(/--lane-gap:\s*calc\(var\(--hud-pill-inline-start, 40vw\) - 8px - var\(--lane-left\)\);/);
        expect(lane).toMatch(/width:\s*max\(9em, var\(--lane-gap\)\);/);
    });

    it('drops under the pill\'s row when the gap is narrower than its floor width', () => {
        // The same 9em as the width's floor: a lane that took its floor is one
        // that dropped.
        expect(lane).toMatch(/top:\s*clamp\(\s*0px,\s*\(9em - var\(--lane-gap\)\) \* 1000,\s*max\(0px, calc\(var\(--hud-pill-block-end, 0px\) \+ 8px - var\(--hud-dock-host-top\)\)\)\s*\);/);
    });

    it('takes its host offsets from the host\'s own inset', () => {
        expect(landscape).toMatch(/--hud-dock-host-left:\s*calc\(12px \+ env\(safe-area-inset-left\)\);/);
        expect(landscape).toMatch(
            /--hud-dock-host-top:\s*calc\(12px \+ env\(safe-area-inset-top\) \+ var\(--pmd-hud-top-reserve, 0px\)\);/,
        );
    });
});

describe('hudInlineEnd / hudBlockEnd — the edges the floor log docks between (owner 2026-12-09)', () => {
    const box = { left: 0, right: 844, top: 0, bottom: 390 };

    it('is the piece\'s right (bottom) edge from the box\'s left (top) edge, rounded up', () => {
        expect(hudInlineEnd({ left: 3, right: 62.2, width: 59.2 }, box)).toBe(63);
        expect(hudBlockEnd({ top: 3, bottom: 25.4, height: 22.4 }, box)).toBe(26);
    });

    it('is null for a piece with no box or outside the canvas box', () => {
        expect(hudInlineEnd({ left: 0, right: 0, width: 0 }, box)).toBeNull();
        expect(hudInlineEnd({ left: 900, right: 990, width: 90 }, box)).toBeNull();
        expect(hudBlockEnd({ top: 0, bottom: 0, height: 0 }, box)).toBeNull();
        expect(hudBlockEnd({ top: 400, bottom: 430, height: 30 }, box)).toBeNull();
    });
});

describe('HudDockComponent — a long label on a phone (nightly 2026-12-30)', () => {
    const globalStyles = read('src/styles.scss').replace(/^\s*\/\/.*$/gm, '');
    const rule = /@media ([^{]+)\{\s*app-hud-dock > \.hud-dock-item > \.lib-game-btn:not\(\.chat-icon\) \{([^}]*)\}/.exec(globalStyles);

    it('cuts any docked button\'s label on one line, at a width of its own or the row\'s', () => {
        expect(rule, 'styles.scss has the dock\'s rule for a long label').not.toBeNull();
        expect(rule![2]).toMatch(/max-width:\s*min\(\d+em, 100%\);/);
        expect(rule![2]).toMatch(/overflow:\s*hidden;/);
        expect(rule![2]).toMatch(/text-overflow:\s*ellipsis;/);
        expect(rule![2]).toMatch(/white-space:\s*nowrap;/);
    });

    it('is a phone\'s alone: a desktop, a tablet and a small window keep the whole label', () => {
        const queries = rule![1].split(',').map(query => query.trim());
        expect(queries.map(query => query.replace('(hover: none) and (pointer: coarse) and ', '')).join(', ')).toBe(UI_PHONE_LAYOUT_QUERY);
        for (const query of queries) expect(query).toMatch(/^\(hover: none\) and \(pointer: coarse\) and /);
    });

    it('keeps the end row out of the chat icon\'s corner on a screen on its side', () => {
        const source = read('src/app/shared/components/overlays/hud-dock/hud-dock.component.ts');
        const styles = source.slice(source.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');
        expect(styles).toMatch(
            /@media \(hover: none\) and \(pointer: coarse\) and \(orientation: landscape\) \{\s*:host\(:has\(\.hud-dock-start \.chat-icon\)\) \{\s*padding-left:\s*calc\(44px \+ 0\.5em\);/,
        );
        // The icon's own width, which the padding stands for.
        expect(styles).toMatch(/\.hud-dock-start:has\(\.chat-icon\) \{\s*width:\s*44px;/);
    });
});
