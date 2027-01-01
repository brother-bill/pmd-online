import { Component, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PmdTabStripComponent } from './pmd-tab-strip.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { enText } from '../../../../../testing/en-pack';

/**
 * The shared tab strip: the shoulders cycle tabs from anywhere in the
 * dialog, the keyboard pair does the same, and the cue says which.
 *
 * The pad action NAMES are spelled out here rather than imported, on
 * purpose: they are what `LibGamepadService` keys its registry by, so a
 * rename is a silent break for anything already holding the old name. This
 * spec is the thing that notices.
 */
const PAD_PREV = 'pmdTabStripPrev';
const PAD_NEXT = 'pmdTabStripNext';

/** The real en.json, so a missing `story.common.tabs.*` key fails here. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? '')),
};

type Side = 'buy' | 'sell' | 'trade';

@Component({
    standalone: true,
    imports: [PmdTabStripComponent],
    template: `
        <button type="button" class="before">before</button>
        <app-pmd-tab-strip
            #strip="pmdTabStrip"
            [tabs]="tabs"
            [selected]="tab()"
            (selectedChange)="pick($event)"
            [orientation]="vertical() ? 'vertical' : 'horizontal'"
            [overflow]="overflow()"
            ariaLabel="Counters" />
        <div
            class="panel"
            role="tabpanel"
            [id]="strip.panelId(tab())"
            [attr.aria-labelledby]="strip.tabId(tab())">
            <button type="button" class="in-panel">in {{ tab() }}</button>
            <input class="name" type="text" [attr.aria-label]="'Team name on ' + tab()" />
        </div>
    `,
})
class HostComponent {
    readonly tabs = [
        { key: 'buy' as const, label: 'Buy' },
        { key: 'sell' as const, label: 'Sell' },
        { key: 'trade' as const, label: 'Trade', badge: 3, detail: 'Open now', glyph: '✦' },
    ];
    readonly tab = signal<Side>('buy');
    readonly vertical = signal(false);
    readonly overflow = signal<'wrap' | 'scroll'>('wrap');
    readonly picks: Side[] = [];

    pick(next: Side): void {
        this.picks.push(next);
        this.tab.set(next);
    }
}

describe('PmdTabStripComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let pad: Subject<{ type: string; action: string }>;
    let devices: InputDeviceService;
    const walkFocus = vi.fn();
    /** Whether the stub dialog says this strip is the surface being driven. */
    let driven = true;

    beforeEach(async () => {
        pad = new Subject();
        walkFocus.mockReset();
        driven = true;
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                { provide: TranslationService, useValue: transStub },
                {
                    provide: DialogService,
                    useValue: { walkFocus, drivesInput: () => driven },
                },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        // The pad family a lib-game-glyph prints for.
                        deviceFamily: signal('xbox'),
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => pad,
                    },
                },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        // Attached to the document: the strip moves focus, and focus events
        // do not fire on a detached tree.
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        devices = TestBed.inject(InputDeviceService);
        await settle();
    });

    afterEach(() => {
        (fixture.nativeElement as HTMLElement).remove();
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function root(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function tabs(): HTMLButtonElement[] {
        return [...root().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    }

    function selected(): HTMLButtonElement {
        return root().querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
    }

    /** The cues a player can see (not held hidden through touch). */
    function cues(): string[] {
        return [...root().querySelectorAll<HTMLElement>('.cue:not(.held)')].map(el => el.textContent!.trim());
    }

    /** The cues held in place, hidden, on touch: what they would print. */
    function heldCues(): string[] {
        return [...root().querySelectorAll<HTMLElement>('.cue.held')].map(el => el.textContent!.trim());
    }

    async function padPress(action: string): Promise<void> {
        pad.next({ type: 'down', action });
        await settle();
    }

    async function type(key: string, target: Element = document.activeElement ?? document.body) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        await settle();
        return event;
    }

    it('states the roles, one tab stop, and the selected tab as more than colour', () => {
        expect(root().querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe(
            'Counters',
        );
        expect(tabs()).toHaveLength(3);
        // APG's roving tabindex: the strip is ONE stop, and it is the
        // selected tab — three stops is three Tab presses to walk past.
        expect(tabs().filter(t => t.getAttribute('tabindex') === '0')).toHaveLength(1);
        expect(selected().textContent).toContain('Buy');
        // aria-controls only on the tab whose panel actually exists: the
        // others' panels are not rendered, and a dangling reference is worse
        // than an absent one.
        expect(selected().getAttribute('aria-controls')).toBe(
            root().querySelector('.panel')!.id,
        );
        expect(tabs()[1].getAttribute('aria-controls')).toBeNull();
        // A live count rides the tab it belongs to, inside its name.
        expect(tabs()[2].textContent).toContain('3');
    });

    it('cycles with the shoulders, wrapping at both ends', async () => {
        await padPress(PAD_NEXT);
        expect(fixture.componentInstance.tab()).toBe('sell');
        await padPress(PAD_NEXT);
        await padPress(PAD_NEXT);
        // Past the last tab is the first one: the ends are exactly where a
        // cycle earns its keep.
        expect(fixture.componentInstance.tab()).toBe('buy');
        await padPress(PAD_PREV);
        expect(fixture.componentInstance.tab()).toBe('trade');
    });

    it('cycles from the keyboard, from wherever the player actually is', async () => {
        // In the PANEL, not on the strip — that is the whole point of
        // listening on the document rather than on the tablist.
        root().querySelector<HTMLButtonElement>('.in-panel')!.focus();
        const event = await type('e');
        expect(event.defaultPrevented).toBe(true);
        expect(fixture.componentInstance.tab()).toBe('sell');

        // The switch re-homed focus into the rebuilt panel, so the second
        // press comes from there — which is exactly the loop a player is in.
        expect(document.activeElement).toBe(root().querySelector('.in-panel'));
        await type('q');
        expect(fixture.componentInstance.tab()).toBe('buy');
    });

    it('leaves E to a room that says what E does there', async () => {
        const room = root().querySelector<HTMLButtonElement>('.in-panel')!;
        room.setAttribute('data-pmd-interact-owner', '');
        room.focus();
        const event = await type('e');
        expect(event.defaultPrevented).toBe(false);
        expect(fixture.componentInstance.tab()).toBe('buy');
        // The other way is nobody else's.
        await type('q');
        expect(fixture.componentInstance.tab()).not.toBe('buy');
    });

    it('leaves the letter alone in a text field', async () => {
        const field = root().querySelector<HTMLInputElement>('.name')!;
        field.focus();
        const event = await type('e', field);
        // E is a letter of somebody's team name before it is a shortcut.
        expect(event.defaultPrevented).toBe(false);
        expect(fixture.componentInstance.tab()).toBe('buy');
    });

    it('stays inert while another surface is the one being driven', async () => {
        driven = false;
        await padPress(PAD_NEXT);
        await type('e');
        // A dialog under another dialog, or a row menu that has claimed the
        // pad: every strip in the app sees the same global pad action.
        expect(fixture.componentInstance.tab()).toBe('buy');
    });

    it('ignores the shoulders until its inputs are bound, and after it is destroyed (PMD-ONLINE-1F, NG0950)', async () => {
        // The host's strip is out of the way: only the bare one may answer.
        fixture.destroy();
        const errors: unknown[] = [];
        const onError = (event: ErrorEvent) => {
            errors.push(event.error);
            event.preventDefault();
        };
        window.addEventListener('error', onError);
        try {
            // Constructed, `tabs` and `selected` not bound yet: what a keydown
            // landing before the first change detection found.
            const bare = TestBed.createComponent(PmdTabStripComponent<Side>);
            document.body.appendChild(bare.nativeElement as HTMLElement);
            const early = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
            document.body.dispatchEvent(early);
            pad.next({ type: 'down', action: PAD_NEXT });
            expect(early.defaultPrevented).toBe(false);

            // Bound: it answers.
            const picks: Side[] = [];
            bare.componentInstance.selectedChange.subscribe(key => picks.push(key));
            bare.componentRef.setInput('tabs', [
                { key: 'buy', label: 'Buy' },
                { key: 'sell', label: 'Sell' },
            ]);
            bare.componentRef.setInput('selected', 'buy');
            bare.detectChanges();
            const bound = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
            document.body.dispatchEvent(bound);
            expect(bound.defaultPrevented).toBe(true);
            expect(picks).toEqual(['sell']);

            // Destroyed: silent again, pad included.
            (bare.nativeElement as HTMLElement).remove();
            bare.destroy();
            const late = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
            document.body.dispatchEvent(late);
            pad.next({ type: 'down', action: PAD_NEXT });
            expect(late.defaultPrevented).toBe(false);
            expect(picks).toEqual(['sell']);
            await Promise.resolve();
            expect(errors).toEqual([]);
        } finally {
            window.removeEventListener('error', onError);
        }
    });

    it('lands focus in the new panel when the press came from outside the strip', async () => {
        root().querySelector<HTMLButtonElement>('.in-panel')!.focus();
        await padPress(PAD_NEXT);
        // The panel that had focus was destroyed by the switch; without
        // this, focus falls to <body> and the next press does nothing.
        expect(document.activeElement).toBe(root().querySelector('.in-panel'));
    });

    it('select(): a button in the panel switches as the tab would, focus landing in the new panel', async () => {
        // The Trade Post's empty Market goes to Your stall this way.
        root().querySelector<HTMLButtonElement>('.before')!.focus();
        const strip = fixture.debugElement.query(By.directive(PmdTabStripComponent))
            .componentInstance as PmdTabStripComponent<Side>;
        strip.select('trade');
        await settle();
        expect(fixture.componentInstance.picks).toEqual(['trade']);
        expect(selected().textContent).toContain('Trade');
        expect(document.activeElement).toBe(root().querySelector('.in-panel'));
        // The tab already selected is not chosen again.
        strip.select('trade');
        await settle();
        expect(fixture.componentInstance.picks).toEqual(['trade']);
    });

    it('keeps focus on the strip when the press came from the strip', async () => {
        selected().focus();
        await padPress(PAD_NEXT);
        expect(document.activeElement).toBe(selected());
        expect(selected().textContent).toContain('Sell');
    });

    it('walks the strip with Left/Right and hands Up/Down back to the dialog', async () => {
        selected().focus();
        await type('ArrowRight');
        expect(fixture.componentInstance.tab()).toBe('sell');
        await type('ArrowLeft');
        expect(fixture.componentInstance.tab()).toBe('buy');
        await type('End');
        expect(fixture.componentInstance.tab()).toBe('trade');
        await type('Home');
        expect(fixture.componentInstance.tab()).toBe('buy');

        // A strip that clamps AND eats all four arrows is a 2.1.1 keyboard
        // trap on a pad, which has no Tab.
        await type('ArrowDown');
        expect(walkFocus).toHaveBeenCalledWith(1);
        await type('ArrowUp');
        expect(walkFocus).toHaveBeenCalledWith(-1);
    });

    it('as a vertical rail: Up/Down walk the tabs, Left/Right leave it (doc 69 §4 [N])', async () => {
        fixture.componentInstance.vertical.set(true);
        await settle();
        const list = root().querySelector('[role="tablist"]')!;
        expect(list.getAttribute('aria-orientation')).toBe('vertical');

        selected().focus();
        await type('ArrowDown');
        expect(fixture.componentInstance.tab()).toBe('sell');
        await type('ArrowUp');
        expect(fixture.componentInstance.tab()).toBe('buy');
        await type('End');
        expect(fixture.componentInstance.tab()).toBe('trade');

        // Right goes on to the list beside the rail; Left back out of it.
        await type('ArrowRight');
        expect(walkFocus).toHaveBeenCalledWith(1);
        await type('ArrowLeft');
        expect(walkFocus).toHaveBeenCalledWith(-1);
        expect(fixture.componentInstance.tab()).toBe('trade');
    });

    it('prints the state line of a tab in its name and keeps its glyph decorative', async () => {
        const trade = tabs()[2];
        expect(trade.textContent).toContain('Trade');
        expect(trade.textContent).toContain('Open now');
        expect(trade.querySelector('.glyph')?.getAttribute('aria-hidden')).toBe('true');
        // The horizontal strip carries no orientation of its own (the default).
        expect(root().querySelector('[role="tablist"]')!.hasAttribute('aria-orientation')).toBe(false);
    });

    /*
     * Owner, 2026-11-04: the gate rail's icons were "all over the place
     * depending on the text content" — the lib centres a button's content,
     * so a full-width rail tab put its icon wherever the label's width left
     * it, and centred it on the whole two-line block. jsdom has no layout,
     * but it cascades the component's declared styles, which is the contract.
     */
    it('as a vertical rail: the icon sits in a fixed column on the first line, the text left-aligned after it', async () => {
        fixture.componentInstance.vertical.set(true);
        await settle();
        const [buy, , trade] = tabs();
        const tab = getComputedStyle(trade);
        expect(trade.classList).toContain('has-glyph');
        expect(tab.display).toBe('grid');
        expect(tab.gridTemplateColumns).toContain('minmax(0, 1fr)');
        expect(tab.gridTemplateColumns).toContain('--pmd-tab-glyph-column');
        // Top, not centre: the icon follows the first line, not the block.
        expect(tab.alignItems).toBe('start');
        expect(tab.textAlign).toBe('left');
        // The icon box is one label line tall (the tab's 1.1 line-height).
        expect(getComputedStyle(trade.querySelector('.glyph')!).height).toBe('1.1em');
        // A tab with no icon is not indented, and starts at the left edge too.
        expect(buy.classList).not.toContain('has-glyph');
        expect(getComputedStyle(buy).justifyContent).toBe('flex-start');
    });

    it('as a strip: an icon tab keeps the fixed icon column, centred in the tab', () => {
        const trade = tabs()[2];
        const tab = getComputedStyle(trade);
        expect(tab.display).toBe('grid');
        expect(tab.gridTemplateColumns).toContain('minmax(0, max-content)');
        expect(tab.justifyContent).toBe('center');
        expect(tab.alignItems).toBe('start');
    });

    it('overflow="scroll": the one tablist in ngx-ui\'s scroll strip, its keys unchanged (hub UI audit 2026-11-06)', async () => {
        const host = fixture.nativeElement as HTMLElement;
        // Wrapping is the default: no scroller at all.
        expect(host.querySelector('lib-game-scroll-strip')).toBeNull();
        fixture.componentInstance.overflow.set('scroll');
        await settle();
        const scroller = host.querySelector('lib-game-scroll-strip')!;
        expect(scroller).not.toBeNull();
        // Still ONE tablist, now inside the scroller, kept to one line.
        const lists = host.querySelectorAll('[role="tablist"]');
        expect(lists).toHaveLength(1);
        expect(scroller.contains(lists[0])).toBe(true);
        expect(lists[0].classList).toContain('scrolls');
        expect(getComputedStyle(lists[0]).flexWrap).toBe('nowrap');
        // The cues still flank it, outside the scroller.
        expect(scroller.querySelector('lib-game-glyph')).toBeNull();
        // The paging arrows are a pointer's shortcut only: not a stop, not
        // announced, and their tooltips come from the packs.
        const arrows = [...scroller.querySelectorAll<HTMLButtonElement>('.lib-game-scroll-strip__arrow')];
        expect(arrows).toHaveLength(2);
        for (const arrow of arrows) {
            expect(arrow.getAttribute('tabindex')).toBe('-1');
            expect(arrow.getAttribute('aria-hidden')).toBe('true');
        }
        expect(scroller.querySelector('[data-lib-scroll-strip-prev]')!.getAttribute('title')).toBe(
            enText('scroll_strip.back'),
        );
        expect(scroller.querySelector('[data-lib-scroll-strip-next]')!.getAttribute('title')).toBe(
            enText('scroll_strip.on'),
        );
        // The strip's own arrows keep cycling and keep focus on the tab
        // (which is what scrolls it into view).
        tabs()[0].focus();
        tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await settle();
        expect(fixture.componentInstance.tab()).toBe('sell');
        expect(document.activeElement).toBe(tabs()[1]);
        // A rail has a line per tab already: no sideways scroller.
        fixture.componentInstance.vertical.set(true);
        await settle();
        expect(host.querySelector('lib-game-scroll-strip')).toBeNull();
    });

    it('overflow="scroll" on a rail: the tablist scrolls in its own box, and the selected tab is kept in view', async () => {
        const host = fixture.componentInstance;
        host.vertical.set(true);
        await settle();
        const list = () => root().querySelector<HTMLElement>('[role="tablist"]')!;
        // By default a rail is as tall as its tabs.
        expect(list().classList).not.toContain('rail-scrolls');

        // Its own box only: scrollIntoView would take a phone's column with it, off what has focus.
        const original = Element.prototype.scrollIntoView;
        const everyScroller = vi.fn();
        Element.prototype.scrollIntoView = everyScroller;
        const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (this.getAttribute('role') === 'tablist') return new DOMRect(0, 0, 100, 100);
            return this.getAttribute('role') === 'tab' && this.id === selected().id ? new DOMRect(0, 130, 100, 40) : new DOMRect();
        });
        try {
            host.overflow.set('scroll');
            await settle();
            expect(list().classList).toContain('rail-scrolls');
            // The cues stay outside what scrolls.
            expect(list().querySelector('lib-game-glyph')).toBeNull();
            // Picked by the host, with focus nowhere near the strip.
            list().scrollTop = 0;
            host.tab.set('sell');
            await settle();
            expect(list().scrollTop).toBe(70);
            expect(everyScroller).not.toHaveBeenCalled();
            rects.mockRestore();
            list().scrollTop = 0;
            list().dispatchEvent(new Event('scroll'));
            await settle();

            // ▾ while there are tabs past the bottom edge, ▴ past the top:
            // decoration, and outside the tablist, which owns only tabs.
            const cues = () => [...root().querySelectorAll('.rail-more')].map(el => el.textContent!.trim());
            expect(cues()).toEqual([]);
            const scroll = async (scrollTop: number) => {
                for (const [name, value] of Object.entries({ scrollHeight: 200, clientHeight: 100, scrollTop })) {
                    Object.defineProperty(list(), name, { value, configurable: true });
                }
                list().dispatchEvent(new Event('scroll'));
                await settle();
            };
            await scroll(0);
            expect(cues()).toEqual(['▾']);
            await scroll(50);
            expect(cues()).toEqual(['▴', '▾']);
            await scroll(100);
            expect(cues()).toEqual(['▴']);
            expect(root().querySelector('.rail-more')!.getAttribute('aria-hidden')).toBe('true');
            expect(list().querySelector('.rail-more')).toBeNull();
        } finally {
            rects.mockRestore();
            // jsdom has none: put back as undefined, it would still be `in` the
            // prototype for the next spec file in this worker.
            if (original as unknown) Element.prototype.scrollIntoView = original;
            else delete (Element.prototype as Partial<Element>).scrollIntoView;
        }
    });

    it('keeps focus on the selected tab when the strip changes shape under it (nightly e2e 2026-12-08)', async () => {
        // Settings opens as a rail, the CDK focuses its first tab, and only
        // then does the frame's measured width make it a phone's scrolling
        // strip: that move rebuilt every tab and left focus on <body>.
        const host = fixture.componentInstance;
        host.vertical.set(true);
        host.tab.set('sell');
        await settle();
        selected().focus();
        expect(document.activeElement).toBe(selected());

        host.vertical.set(false);
        host.overflow.set('scroll');
        await settle();
        expect(root().querySelector('lib-game-scroll-strip')).not.toBeNull();
        expect(document.activeElement).toBe(selected());
        expect(selected().textContent).toContain('Sell');

        // And back to the rail (a phone turned upright to sideways and back).
        host.vertical.set(true);
        await settle();
        expect(root().querySelector('lib-game-scroll-strip')).toBeNull();
        expect(document.activeElement).toBe(selected());

        // Focus elsewhere is left alone: the switch is not a reason to take it.
        root().querySelector<HTMLButtonElement>('.in-panel')!.focus();
        host.vertical.set(false);
        await settle();
        expect(document.activeElement).toBe(root().querySelector('.in-panel'));
    });

    it('labels the cue for the device in hand, and flips it live', async () => {
        expect(cues()).toEqual(['Q', 'E']);
        const hint = root().querySelector('.sr-only')!.textContent!;
        expect(hint).toBe(enText('story.common.tabs.hint').replace('{{prev}}', 'Q').replace('{{next}}', 'E'));
        expect(root().querySelector('[role="tablist"]')!.getAttribute('aria-describedby')).toBe(
            root().querySelector('.sr-only')!.id,
        );

        // The owner's report is that they switch constantly, mid-session —
        // so the prompt has to follow without reopening the dialog.
        devices.use('gamepad');
        await settle();
        expect(cues()).toEqual(['LB', 'RB']);

        // Touch has no shoulder on the deck, and the tabs are a tap away.
        devices.use('touch');
        await settle();
        expect(cues()).toEqual([]);
        expect(root().querySelector('.sr-only')).toBeNull();
        expect(root().querySelector('[role="tablist"]')!.getAttribute('aria-describedby')).toBeNull();
        // …but the cues it showed keep their room, hidden: the device turns
        // to touch on the pointerdown of a tap, and cues that went then let
        // the tabs rewrap and moved the dialog under the finger (the Trade
        // Post's "Go to Your stall", deploy run 46745527820).
        expect(heldCues()).toEqual(['LB', 'RB']);
        for (const cue of root().querySelectorAll<HTMLElement>('.cue.held')) {
            expect(cue.getAttribute('aria-hidden')).toBe('true');
        }

        // Back on keys: the same room, drawn again.
        devices.use('keyboard');
        await settle();
        expect(cues()).toEqual(['Q', 'E']);
        expect(heldCues()).toEqual([]);
    });

    it('keeps no room for cues on a strip made on touch', async () => {
        (fixture.nativeElement as HTMLElement).remove();
        devices.use('touch');
        fixture = TestBed.createComponent(HostComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        await settle();
        expect(root().querySelectorAll('.cue')).toHaveLength(0);
        // A key pressed later shows them; touch after that holds their room.
        devices.use('keyboard');
        await settle();
        expect(cues()).toEqual(['Q', 'E']);
        devices.use('touch');
        await settle();
        expect(heldCues()).toEqual(['Q', 'E']);
    });
});

/**
 * `owner="overlay"` — the home editor's panes (owner, 2026-09-23: LB/RB
 * there "like the other dialogs"). An overlay over the canvas is never
 * inside a CDK pane, so `drivesInput` is the wrong question; the strip asks
 * "is a dialog open over me?" instead, hands Up/Down back to its host, and
 * leaves a shoulder switch's focus to the host.
 */
@Component({
    standalone: true,
    imports: [PmdTabStripComponent],
    template: `
        <app-pmd-tab-strip
            #strip="pmdTabStrip"
            owner="overlay"
            [tabs]="tabs"
            [selected]="tab()"
            (selectedChange)="tab.set($event)"
            ariaLabel="Panes" />
        <div class="panel" role="tabpanel" [id]="strip.panelId(tab())">
            <button type="button" class="first">first in {{ tab() }}</button>
            <button type="button" class="second">second in {{ tab() }}</button>
        </div>
    `,
})
class OverlayHostComponent {
    readonly tabs = [
        { key: 'palette' as const, label: 'Furniture' },
        { key: 'cursor' as const, label: 'Cursor' },
    ];
    readonly tab = signal<'palette' | 'cursor'>('palette');
}

describe('PmdTabStripComponent — owner="overlay"', () => {
    let fixture: ComponentFixture<OverlayHostComponent>;
    let pad: Subject<{ type: string; action: string }>;
    let dialogOpen = false;
    const walkFocus = vi.fn();
    const drivesInput = vi.fn(() => false);

    beforeEach(async () => {
        pad = new Subject();
        dialogOpen = false;
        walkFocus.mockReset();
        await TestBed.configureTestingModule({
            imports: [OverlayHostComponent],
            providers: [
                { provide: TranslationService, useValue: transStub },
                {
                    provide: DialogService,
                    useValue: { walkFocus, drivesInput, hasOpenDialogs: () => dialogOpen },
                },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        // The pad family a lib-game-glyph prints for.
                        deviceFamily: signal('xbox'),
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => pad,
                    },
                },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(OverlayHostComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    afterEach(() => {
        (fixture.nativeElement as HTMLElement).remove();
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    it('answers the shoulders with no dialog around it, and not under one', async () => {
        pad.next({ type: 'down', action: PAD_NEXT });
        await settle();
        expect(fixture.componentInstance.tab()).toBe('cursor');
        // Never asked the dialog question — there is no pane to be inside.
        expect(drivesInput).not.toHaveBeenCalled();

        dialogOpen = true; // a confirm over the overlay owns the pad now
        pad.next({ type: 'down', action: PAD_NEXT });
        await settle();
        expect(fixture.componentInstance.tab()).toBe('cursor');
    });

    it('leaves focus to the host after a switch from outside the strip', async () => {
        const second = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
            '.second',
        )!;
        second.focus();
        second.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }),
        );
        await settle();
        expect(fixture.componentInstance.tab()).toBe('cursor');
        // In a dialog the strip would have put focus on the panel's FIRST
        // focusable. Here it does not touch it: which row the player
        // belongs on is the host's call, and focusing a roving row moves
        // that list's cursor.
        expect(document.activeElement).toBe(second);
    });

    it('hands Up/Down back to the host instead of the dialog walk', async () => {
        const tab = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
            '[role="tab"]',
        )!;
        tab.focus();
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        tab.dispatchEvent(event);
        expect(walkFocus).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });
});
