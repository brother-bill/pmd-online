import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOM_ELEMENTS_SCHEMA, ChangeDetectionStrategy, Component, ViewEncapsulation, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { DungeonTurnStore, type DungeonEntitySnapshot } from '../../lib/turn-system';
import {
    HUD_BAR_BLOCK_SIZE_VAR,
    HUD_BAR_INLINE_START_VAR,
    HUD_PARTY_BLOCK_END_VAR,
    HUD_PARTY_INLINE_END_VAR,
    HUD_PILL_BLOCK_END_VAR,
    HUD_PILL_INLINE_START_VAR,
    HUD_SIDE_LOG_END_VAR,
} from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { By } from '@angular/platform-browser';
import { DungeonBarLayoutsComponent } from './dungeon-bar-layouts.component';
import { DungeonHudOverlayComponent, hudKeysLive } from './dungeon-hud-overlay.component';
import { PORTRAIT_QUERY, PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonHudOverlayComponent as Overlay, HUD_FOCUS_PAD } from './dungeon-hud-overlay.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { MoveRestoreRequestService } from '../../services/move-restore/move-restore-request.service';
import { holdPadButton } from '../../../../../testing/hold-pad-button';
import { LibGamepadButton, LibGamepadService, LibToolTipDirective } from '@singularity/ngx-ui';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';

/** The overlay speaks through TranslationService (its announcer): keys stand in for words. */
const TRANSLATE = { provide: TranslationService, useValue: { instant: (key: string) => key } };

/**
 * The dungeon HUD's shell (layout B of #3114, owner 2026-10-29): which
 * region each piece sits in, what folds on a phone, and the chrome partial
 * every panel draws from. The pieces themselves are stubbed (their own
 * specs render them); this is about where they go.
 */
describe('DungeonHudOverlayComponent', () => {
    function setup(phone = false) {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone });
        TestBed.configureTestingModule({ providers: [media.provider(), TRANSLATE] });
        const store = TestBed.inject(DungeonTurnStore);
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        const host = fixture.nativeElement as HTMLElement;
        const render = () => fixture.detectChanges();
        return { media, store, fixture, host, render };
    }

    /** The tag names directly inside `selector`, in order. */
    function piecesIn(host: HTMLElement, selector: string): string[] {
        const region = host.querySelector(selector);
        return region ? Array.from(region.children, el => el.tagName.toLowerCase()) : [];
    }

    // The folds and the map size persist per device: never leak them into
    // the next spec in this worker.
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
    });

    it('keeps the bar in sight on a touch phone on its side, whatever was chosen before (owner 2026-12-27)', () => {
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, dungeonHud: { slimBar: 'collapsed' } }));
        const touch = signal(true);
        TestBed.overrideProvider(TouchDeviceService, { useValue: { isTouchDevice: touch, isPortraitTouch: signal(false) } });
        const { media, store, host, render } = setup(true);
        store.startDungeon();
        render();
        const bar = () => host.querySelector<HTMLElement>('.bottom-bar')!;
        expect(host.querySelector('.hud-frame')!.classList).toContain('sideways');
        expect(bar().hidden).toBe(false);
        expect(piecesIn(host, '.pill-slot')).toEqual(['app-dungeon-vitals', 'app-dungeon-floor-pill']);
        for (const region of ['.party-region', '.map-slot', '.banner-slot', '.requests-slot']) {
            expect(host.querySelector(region)!.classList.contains('folded'), region).toBe(false);
        }
        // The open log takes the requests' room, and gives it back.
        const log = TestBed.inject(PictureLogService);
        log.open.set(true);
        render();
        expect(host.querySelector('.requests-slot')!.classList).toContain('folded');
        log.open.set(false);
        render();
        expect(host.querySelector('.requests-slot')!.classList).not.toContain('folded');
        media.set(PORTRAIT_QUERY, true);
        render();
        expect(bar().hidden).toBe(false);
        media.set(PORTRAIT_QUERY, false);
        touch.set(false);
        render();
        expect(bar().hidden).toBe(false);
    });

    it('keeps the HUD clear of a notch on a phone on its side', () => {
        const css = readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/hud/_dungeon-hud-frame.scss'), 'utf8')
            + readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/hud/dungeon-hud-overlay.component.ts'), 'utf8');
        for (const side of ['left', 'right']) {
            expect(css).toMatch(new RegExp(`\\$safe-${side}: calc\\(env\\(safe-area-inset-${side}, 0px\\) / var\\(--ui-scale, 1\\)\\)`));
            expect(css).toMatch(new RegExp(`\\n\\s+${side}: calc\\([^;]*safe-${side}`));
        }
    });

    // Nightly 2026-12-30: a floor left by a scene change kept the party
    // column's edge on the canvas box, and on a phone on its side the base
    // camp's chat icon stood right of a column that was gone, under the row.
    it('takes every edge it published off the canvas box when it goes with the floor still up', () => {
        vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
        @Component({
            standalone: true,
            imports: [DungeonHudOverlayComponent],
            changeDetection: ChangeDetectionStrategy.OnPush,
            template: `<div id="game-container">@if (up()) {<app-dungeon-hud-overlay />}</div>`,
        })
        class SceneSwitch {
            readonly up = signal(true);
        }
        try {
            const { store } = setup();
            store.startDungeon();
            const fixture = TestBed.createComponent(SceneSwitch);
            fixture.detectChanges();
            const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#game-container')!;
            const edges = [
                HUD_BAR_INLINE_START_VAR,
                HUD_BAR_BLOCK_SIZE_VAR,
                HUD_PARTY_BLOCK_END_VAR,
                HUD_PARTY_INLINE_END_VAR,
                HUD_PILL_INLINE_START_VAR,
                HUD_PILL_BLOCK_END_VAR,
                HUD_SIDE_LOG_END_VAR,
            ];
            // jsdom lays nothing out, so the floor's numbers are written here.
            for (const edge of edges) box.style.setProperty(edge, '261px');
            fixture.componentInstance.up.set(false);
            fixture.detectChanges();
            expect(box.querySelector('app-dungeon-hud-overlay')).toBeNull();
            expect(edges.filter(edge => box.style.getPropertyValue(edge) !== '')).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('puts each piece in its region while a floor is up (doc 69 §3)', () => {
        const { store, host, render } = setup();
        store.startDungeon();
        render();

        const frame = host.querySelector('.hud-frame');
        expect(frame).not.toBeNull();
        expect(Array.from(frame!.children, el => el.classList[1])).toEqual([
            'party-region',
            'pill-slot',
            'banner-slot',
            'map-slot',
            'requests-slot',
            'bar-slot',
        ]);
        // The party panel (2026-11-04 round 2): the rail, the leader, the
        // team, in one panel with its collapse tab on the right edge.
        expect(piecesIn(host, '.party-region')).toEqual(['div']);
        expect(piecesIn(host, '.party-region .side-wrap')).toEqual(['div', 'button']);
        // A queued move's ring stands beside the panel, not in it: it moves no row.
        expect(piecesIn(host, '.side-wrap .side-body')).toEqual(['section', 'app-buffered-action']);
        expect(host.querySelector('.side-wrap')!.getAttribute('data-hud-group')).toBe('party');
        // The rail and the leader are the head, which never scrolls.
        expect(piecesIn(host, '.side-panel')).toEqual(['div']);
        expect(piecesIn(host, '.side-panel .side-head')).toEqual([
            'app-party-sidebar',
            'app-hud-divider',
            'app-dungeon-status-panel',
        ]);
        // HP and Belly left of the floor pill (owner, dec7 review 2026-12-06).
        expect(piecesIn(host, '.pill-slot')).toEqual(['app-dungeon-vitals', 'app-dungeon-floor-pill']);
        expect(piecesIn(host, '.banner-slot')).toEqual(['app-dungeon-floor-banner']);
        expect(piecesIn(host, '.map-slot')).toEqual(['app-dungeon-minimap']);
        expect(piecesIn(host, '.requests-slot')).toEqual(['app-dungeon-mission-tracker']);
        // The Face strip, then the bar: move cards | gem | quick items.
        expect(piecesIn(host, '.bar-slot')).toEqual(['div', 'div']);
        expect(piecesIn(host, '.bar-slot .bar-top')).toEqual(['app-dungeon-hud-toolbar']);
        expect(piecesIn(host, '.bar-slot .bottom-bar')).toEqual([
            'app-dungeon-move-cards',
            'app-hud-divider',
            'app-dungeon-quick-items',
        ]);
        // The ground menu and the damage trace place themselves, outside the frame.
        for (const tag of ['app-dungeon-ground-menu', 'app-dungeon-damage-trace']) {
            expect(host.querySelector(tag)?.parentElement, tag).toBe(host);
        }
        // A HUD over a busy game view takes the strong focus ring.
        expect(frame!.classList.contains('lib-game-focus-strong')).toBe(true);
    });

    it('tells the leader’s row and the team’s whether EXP is earned here: not in a dojo bout, which pays none', () => {
        const { store, host, render } = setup();
        const dojo = signal(false);
        Object.defineProperty(TestBed.inject(DungeonRunService), 'isDojo', { value: dojo });
        store.startDungeon();
        render();
        store.syncEntities([{ id: 'a', isAlly: true, isPlayer: false, stats: { hp: 9, maxHp: 9, level: 5 } } as DungeonEntitySnapshot]);
        render();
        const rows = ['app-dungeon-status-panel', 'app-party-sidebar.team-slot'].map(
            tag => host.querySelector(tag) as HTMLElement & { earnsExp?: boolean },
        );
        expect(rows.map(row => row.earnsExp)).toEqual([true, true]);
        dojo.set(true);
        render();
        expect(rows.map(row => row.earnsExp)).toEqual([false, false]);
    });

    describe('what the player hid (doc 116 §10)', () => {
        const ally = (hp: number) => ({ id: 'a', isAlly: true, isPlayer: false, stats: { hp, maxHp: 20, level: 5 } }) as DungeonEntitySnapshot;
        const PIECES = { party: '.side-wrap', floor: 'app-dungeon-floor-pill', requests: 'app-dungeon-mission-tracker' } as const;

        function hide(phone: boolean, ...ids: (keyof typeof PIECES | 'move-bar')[]) {
            const all = setup(phone);
            const ui = TestBed.inject(UiSettingsService);
            for (const id of ids) ui.setHudHidden(id, true);
            all.store.startDungeon();
            all.render();
            const unseen = () => Object.entries(PIECES).filter(([, selector]) => all.host.querySelector(selector)!.classList.contains('unseen')).map(([id]) => id);
            return { ...all, ui, unseen };
        }
        afterEach(() => localStorage.clear());

        it('is out of sight in its place, and a phone keeps its one layout', () => {
            const { media, render, host, unseen } = hide(false, 'party', 'floor', 'requests', 'move-bar');
            expect(unseen()).toEqual(['party', 'floor', 'requests']);
            expect(host.querySelector('app-dungeon-vitals')!.classList.contains('unseen')).toBe(false);
            const moves = () => host.querySelector<HTMLElement>('app-dungeon-move-cards')!.hidden;
            expect([moves(), host.querySelector<HTMLElement>('app-dungeon-quick-items')!.hidden]).toEqual([true, false]);
            media.set(UI_PHONE_LAYOUT_QUERY, true);
            render();
            expect([unseen(), moves()]).toEqual([[], false]);
        });

        it('brings the party panel back while a teammate is low or down, and keeps it for a bout', () => {
            const { store, render, unseen } = hide(false, 'party');
            store.syncEntities([ally(20)]);
            render();
            expect(unseen()).toEqual(['party']);
            for (const hp of [5, 0]) {
                store.syncEntities([ally(hp)]);
                render();
                expect(unseen(), `${hp} HP`).toEqual([]);
            }
            store.syncEntities([ally(20)]);
            render();
            expect(unseen()).toEqual(['party']);
            TestBed.resetTestingModule();

            const bout = setup();
            Object.defineProperty(TestBed.inject(DungeonRunService), 'isDojo', { value: signal(true) });
            TestBed.inject(UiSettingsService).setHudHidden('party', true);
            bout.store.startDungeon();
            bout.render();
            expect(bout.host.querySelector('.side-wrap')!.classList.contains('unseen')).toBe(false);
        });

        it('leaves the fold of a piece out of sight alone', () => {
            const { fixture, ui } = hide(false, 'party', 'requests');
            fixture.componentInstance.runAction(INPUT_ACTIONS.DUNGEON_FOLD_PARTY);
            fixture.componentInstance.runAction(INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS);
            expect(ui.dungeonHudPrefs(false)).toMatchObject({ partyCards: 'expanded', requests: 'expanded' });
        });
    });

    it('the log key opens and closes the log on an upright phone, and folds it anywhere else', () => {
        const { store, render, fixture } = setup(true);
        const plan = signal<{ place: string } | null>(null);
        Object.defineProperty(TestBed.inject(UprightLayoutService), 'plan', { value: plan });
        store.startDungeon();
        render();
        const log = TestBed.inject(PictureLogService);
        log.live.set(true);
        const fold = vi.spyOn(TestBed.inject(UiSettingsService), 'toggleDungeonHudFold');
        fixture.componentInstance.runAction(INPUT_ACTIONS.DUNGEON_FOLD_LOG);
        expect([log.open(), fold.mock.calls.length]).toEqual([false, 1]);
        plan.set({ place: 'floor' });
        fixture.componentInstance.runAction(INPUT_ACTIONS.DUNGEON_FOLD_LOG);
        expect([log.open(), fold.mock.calls.length]).toEqual([true, 1]);
        fixture.componentInstance.runAction(INPUT_ACTIONS.DUNGEON_FOLD_LOG);
        expect(log.open()).toBe(false);
    });

    it('lays the queued move’s ring over the floor beside the panel, and asks the panel’s own width which form shows', () => {
        const { store, render } = setup();
        store.startDungeon();
        render();
        const css = sheetsContaining('.hud-frame');
        expect(css).toMatch(/\.side-body\[[^\]]+\]\s*\{[^}]*container:\s*dhud-side ?\/ ?inline-size/);
        // Out of the flow, past the panel's right edge.
        const ring = /\n\s*\.queued-ring\[[^\]]+\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(ring).toMatch(/position:\s*absolute/);
        expect(ring).toMatch(/left:\s*calc\(100% \+ 2px\)/);
    });

    it('renders no region when no floor is up, only the loading title', () => {
        const { host, render } = setup();
        render();

        expect(host.querySelector('.hud-frame')).toBeNull();
        expect(host.querySelectorAll('.hud-region')).toHaveLength(0);
        for (const tag of ['app-dungeon-status-panel', 'app-dungeon-minimap', 'app-party-sidebar']) {
            expect(host.querySelector(tag), tag).toBeNull();
        }
        expect(host.querySelector('app-dungeon-floor-card')).not.toBeNull();
    });

    const REGIONS = ['.party-region', '.map-slot', '.requests-slot', '.bar-slot', '.pill-slot', '.banner-slot'];

    it('on a phone a scene folds the cards, the map, the requests and the bar, never the pill or banner', () => {
        const { store, host, render } = setup(true);
        store.startDungeon();
        render();
        const folded = () => REGIONS.map(sel => host.querySelector(sel)!.classList.contains('folded'));
        expect(folded()).toEqual([false, false, false, false, false, false]);

        store.setCutsceneActive(true);
        render();
        expect(folded()).toEqual([true, true, true, true, false, false]);

        store.setCutsceneActive(false);
        render();
        expect(folded()).toEqual([false, false, false, false, false, false]);
    });

    it('off a phone a scene folds only the bar, which the story box would cover', () => {
        const { store, host, render } = setup(false);
        store.startDungeon();
        store.setCutsceneActive(true);
        render();
        expect(Array.from(host.querySelectorAll('.hud-region.folded'), el => el.classList[1])).toEqual(['bar-slot']);
    });

    it('marks the frame .phone for the children to compact on, and follows the screen', () => {
        const { media, store, host, render } = setup(true);
        store.startDungeon();
        render();
        const frame = () => host.querySelector('.hud-frame')!;
        expect(frame().classList.contains('phone')).toBe(true);

        media.set(UI_PHONE_LAYOUT_QUERY, false);
        render();
        expect(frame().classList.contains('phone')).toBe(false);
    });

    it('wraps a long banner between the sides, so it never widens the frame', () => {
        const css = (DungeonBarLayoutsComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles.join('\n');
        const slot = /\.centered:not\(\.sideways\) \.banner-slot\.banner-slot\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(slot).toMatch(/contain:\s*inline-size/);
        expect(slot).toMatch(/grid-template-columns:\s*minmax\([^;]*1fr\) minmax\(0, auto\) minmax\([^;]*1fr\)/);
    });

    it('keeps the frame above the HUD dock and bounds the side columns to it', () => {
        const { store, render } = setup();
        store.startDungeon();
        render();
        const css = sheetsContaining('.hud-frame');
        const rule = (selector: RegExp) => new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

        // The dock's reach is screen px on #game-container; over --ui-scale it is design px.
        const frame = rule(/\.hud-frame\[[^\]]+\]/);
        expect(frame).toMatch(
            /bottom:\s*calc\(16px \+ (?:calc\()?var\(--hud-dock-block-size, 0px\) \/ var\(--ui-scale, 1\)/,
        );
        expect(frame).toMatch(/grid-template-areas:\s*"party pill map"\s*"party banner map"\s*"party \. requests"\s*"bar bar bar"/);
        for (const region of [/\.party-region\[[^\]]+\]/, /\.map-slot\[[^\]]+\]/, /\.requests-slot\[[^\]]+\]/]) {
            const body = rule(region);
            // The party column runs the frame's whole height and gives way
            // to the bottom-left log (doc 69 §3 [F], H8), and to the bar row
            // only where the bar's published start reaches under it
            // (integration pass 2026-11-06).
            expect(body, region.source).toMatch(
                region.source.includes('party')
                    ? /max-height:\s*calc\(100% - max\(0px,[^;]*--hud-dock-start-block-size[^;]*--hud-bar-inline-start/
                    : region.source.includes('requests')
                      ? // and to the log's two lines on an upright phone's picture
                        /max-height:\s*calc\(100% - var\(--dhud-log-strip, 0px\)\)/
                      : /max-height:\s*100%/,
            );
            if (region.source.includes('party')) expect(body).toMatch(/grid-row:\s*1\s*\/\s*-1/);
            // The party column alone lets a queued move's ring past its edge;
            // the panel in it gives way inside the cap by itself.
            expect(body, region.source).toMatch(region.source.includes('party') ? /overflow:\s*visible/ : /overflow:\s*hidden/);
        }
        // Held sideways on a touch screen the dock is top-right: the map starts under it.
        expect(css).toMatch(
            /@media \(hover: ?none\) and \(pointer: ?coarse\) and \(orientation: ?landscape\)\s*\{[^@]*\.map-slot\[[^\]]+\]\s*\{[^}]*margin-top:\s*calc\(var\(--hud-dock-block-size/,
        );
    });

    describe('fits a big party to the room it has (party-fit.ts, owner 2026-12-24)', () => {
        afterEach(() => vi.unstubAllGlobals());

        /**
         * The overlay with `team` allies and a list of 50px cards in `view`,
         * jsdom having no layout: `room` is the region's height, and the
         * list stands in for the stubbed sidebar's.
         */
        function party(team: number, view: number) {
            const size = { room: 400, view };
            let ring = () => {};
            vi.stubGlobal('ResizeObserver', class {
                constructor(callback: () => void) { ring = callback; }
                observe() {}
                unobserve() {}
                disconnect() {}
            });
            const { store, host, render } = setup();
            const member = (id: string, isPlayer: boolean) =>
                ({ id, isPlayer, isAlly: !isPlayer, speciesName: 'Eevee', position: { x: 0, y: 0 }, statuses: [], stats: { hp: 9, maxHp: 9, level: 5 } }) as never;
            const enter = (count: number) =>
                store.syncEntities([member('me', true), ...Array.from({ length: count }, (_, i) => member(`ally-${i}`, false))]);
            const measured = (el: Element, name: string, read: () => number) => Object.defineProperty(el, name, { configurable: true, get: read });
            store.startDungeon();
            enter(team);
            render();
            const list = document.createElement('div');
            list.className = 'team-scroll';
            const cards = document.createElement('div');
            cards.className = 'cards';
            list.append(cards);
            const deal = (count: number) => {
                cards.replaceChildren(...Array.from({ length: count }, (_, i) => {
                    const card = document.createElement('div');
                    measured(card, 'offsetTop', () => i * 50);
                    measured(card, 'offsetHeight', () => 50);
                    return card;
                }));
            };
            deal(team);
            measured(list, 'clientHeight', () => Math.min(size.view, cards.childElementCount * 50));
            measured(list, 'scrollHeight', () => cards.childElementCount * 50);
            host.querySelector('.team-slot')!.append(list);
            measured(host.querySelector('.party-region')!, 'clientHeight', () => size.room);
            const measure = () => {
                ring();
                for (let i = 0; i < 6; i++) render();
            };
            measure();
            return {
                size,
                measure,
                join: (count: number) => { deal(count); enter(count); measure(); },
                fit: () => (host.querySelector('.team-slot') as HTMLElement & { fit: { cards: string; head: string } }).fit,
                head: () => host.querySelector('.side-head app-party-sidebar') as HTMLElement & { fit: object },
                panel: () => host.querySelector('.side-panel')!,
            };
        }

        it('keeps the full cards while they fit, and small ones for more than four whatever the room', () => {
            expect(party(3, 400).fit()).toEqual({ cards: 'full', head: 'full' });
            TestBed.resetTestingModule();
            expect(party(7, 400).fit()).toEqual({ cards: 'small', head: 'full' });
        });

        it('gives the head up for a list too short to use, and hands both halves the same answer', () => {
            const view = party(7, 90);
            expect(view.fit()).toEqual({ cards: 'small', head: 'line' });
            expect(view.head().fit).toEqual(view.fit());
            expect(view.panel().classList).toContain('head-line');
        });

        it('holds its step until the room or the team changes, then fits again from the start', () => {
            const view = party(3, 100);
            expect(view.fit().cards).toBe('small');
            // The list alone has room again (a chip went): nothing flips back
            view.size.view = 400;
            view.measure();
            expect(view.fit().cards).toBe('small');
            // The window grew
            view.size.room = 700;
            view.measure();
            expect(view.fit()).toEqual({ cards: 'full', head: 'full' });
            view.size.view = 100;
            view.measure();
            expect(view.fit().cards).toBe('small');
            // A teammate left, and two full cards fit
            view.join(2);
            expect(view.fit()).toEqual({ cards: 'full', head: 'full' });
        });
    });

    it('passes the remembered minimap size to the map, and M cycles it', () => {
        const { store, host, render, fixture } = setup();
        store.startDungeon();
        render();
        const ui = TestBed.inject(UiSettingsService);
        const size = () => fixture.debugElement.query(By.css('app-dungeon-minimap')).properties['size'];
        expect(size()).toBe('small');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true }));
        render();
        expect(ui.dungeonHudPrefs(false).minimap).toBe('large');
        expect(size()).toBe('large');
        expect(host).toBeTruthy();
    });
});

describe('the HUD keys (doc 69 §6.2)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
    });

    const live = {
        dungeonActive: true,
        dialogOpen: false,
        groundMenuOpen: false,
        moveWheelOpen: false,
        cutscene: false,
    };
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { bubbles: true, ...init });

    it('answer while walking, Shift included (Shift+digit is a quick item)', () => {
        expect(hudKeysLive(key({ key: '1', code: 'Digit1' }), live)).toBe(true);
        expect(hudKeysLive(key({ key: '!', code: 'Digit1', shiftKey: true }), live)).toBe(true);
    });

    it('stand down for anything that owns input, a modifier, a repeat or a text field', () => {
        const press = key({ key: '1', code: 'Digit1' });
        for (const owner of ['dungeonActive', 'dialogOpen', 'groundMenuOpen', 'moveWheelOpen', 'cutscene'] as const) {
            const state = { ...live, [owner]: owner === 'dungeonActive' ? false : true };
            expect(hudKeysLive(press, state), owner).toBe(false);
        }
        expect(hudKeysLive(key({ key: '1', code: 'Digit1', ctrlKey: true }), live)).toBe(false);
        expect(hudKeysLive(key({ key: '1', code: 'Digit1', repeat: true }), live)).toBe(false);
        const input = document.createElement('input');
        document.body.append(input);
        const typed = key({ key: '1', code: 'Digit1' });
        Object.defineProperty(typed, 'target', { value: input });
        expect(hudKeysLive(typed, live)).toBe(false);
        input.remove();
    });

    it('P, J and L fold the team cards, the requests and the log (H8)', () => {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        TestBed.configureTestingModule({
            providers: [new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(), TRANSLATE],
        });
        const store = TestBed.inject(DungeonTurnStore);
        const ui = TestBed.inject(UiSettingsService);
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        store.startDungeon();
        fixture.detectChanges();
        const press = (k: string, code: string) => {
            const event = key({ key: k, code, cancelable: true });
            document.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(press('p', 'KeyP')).toBe(true);
        expect(ui.dungeonHudPrefs(false).partyCards).toBe('collapsed');
        expect(press('j', 'KeyJ')).toBe(true);
        expect(ui.dungeonHudPrefs(false).requests).toBe('collapsed');
        const log = ui.dungeonHudPrefs(false).log;
        expect(press('l', 'KeyL')).toBe(true);
        expect(ui.dungeonHudPrefs(false).log).not.toBe(log);
        // A key the ground menu holds input for does nothing here.
        store.setGroundMenuOpen(true);
        expect(press('p', 'KeyP')).toBe(false);
        expect(ui.dungeonHudPrefs(false).partyCards).toBe('collapsed');
    });
});

describe('the HUD actions on a bound pad button (#6105)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
        localStorage.removeItem('pmd:input-bindings');
    });

    function setup() {
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        TestBed.configureTestingModule({
            providers: [new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(), TRANSLATE],
        });
        const store = TestBed.inject(DungeonTurnStore);
        const ui = TestBed.inject(UiSettingsService);
        const bindings = TestBed.inject(InputBindingsService);
        const gamepad = TestBed.inject(LibGamepadService);
        // Free L3 and R3 of their shipped owners, so each press below is one action.
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_MAP_WALK, { buttons: [] });
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_HUD_FOCUS, { buttons: [] });
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_MOVE_2, { buttons: [LibGamepadButton.B] });
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_ITEM_5, { buttons: [LibGamepadButton.L3] });
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_MINIMAP, { buttons: [LibGamepadButton.R3] });
        const fixture = TestBed.createComponent(DungeonHudOverlayComponent);
        store.startDungeon();
        fixture.detectChanges();
        TestBed.tick();
        const overlay = fixture.componentInstance;
        const ran = vi.spyOn(overlay, 'runAction');
        const press = (button: number) => {
            gamepad.setVirtualButton(button, true);
            gamepad.setVirtualButton(button, false);
        };
        return { store, ui, bindings, overlay, ran, press, fixture };
    }

    it('casts move 2, uses quick item 5 and cycles the minimap', () => {
        const { ui, ran, press } = setup();
        const minimap = ui.dungeonHudPrefs(false).minimap;

        press(LibGamepadButton.B);
        expect(ran).toHaveBeenLastCalledWith(INPUT_ACTIONS.DUNGEON_MOVE_2);
        press(LibGamepadButton.L3);
        expect(ran).toHaveBeenLastCalledWith(INPUT_ACTIONS.DUNGEON_ITEM_5);
        press(LibGamepadButton.R3);
        expect(ran).toHaveBeenLastCalledWith(INPUT_ACTIONS.DUNGEON_MINIMAP);
        expect(ui.dungeonHudPrefs(false).minimap).not.toBe(minimap);
        expect(ran).toHaveBeenCalledTimes(3);
    });

    it('does nothing while the ground menu or a wheel is open', () => {
        const { store, ran, press } = setup();

        store.setGroundMenuOpen(true);
        press(LibGamepadButton.B);
        press(LibGamepadButton.L3);
        store.setGroundMenuOpen(false);
        // The move wheel and the quick-item wheel share the store's one flag.
        store.setMoveWheelOpen(true);
        press(LibGamepadButton.R3);
        press(LibGamepadButton.B);
        expect(ran).not.toHaveBeenCalled();

        store.setMoveWheelOpen(false);
        press(LibGamepadButton.B);
        expect(ran).toHaveBeenCalledExactlyOnceWith(INPUT_ACTIONS.DUNGEON_MOVE_2);
    });

    it("follows a remap, and a saved binding on one of the floor's own buttons gives way to it", () => {
        const { bindings, ran, press, fixture } = setup();

        bindings.setBinding(INPUT_ACTIONS.DUNGEON_MOVE_2, { buttons: [LibGamepadButton.L3] });
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_ITEM_5, { buttons: [] });
        // Saved before the Controls dialog refused it: RT is the item wheel's.
        bindings.setBinding(INPUT_ACTIONS.DUNGEON_ITEM_1, { buttons: [LibGamepadButton.RT] });
        fixture.detectChanges();
        TestBed.tick();

        press(LibGamepadButton.B);
        press(LibGamepadButton.RT);
        expect(ran).not.toHaveBeenCalled();
        press(LibGamepadButton.L3);
        expect(ran).toHaveBeenCalledExactlyOnceWith(INPUT_ACTIONS.DUNGEON_MOVE_2);
    });
});

describe('HUD focus mode and the announcer (doc 69 §6.1-6.2, H7)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
        document.body.innerHTML = '';
    });

    /** The overlay with its pieces stubbed, and real buttons put in two groups. */
    function setup() {
        TestBed.overrideComponent(Overlay, { set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
        TestBed.configureTestingModule({
            providers: [new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(), TRANSLATE],
        });
        const store = TestBed.inject(DungeonTurnStore);
        const fixture = TestBed.createComponent(Overlay);
        document.body.append(fixture.nativeElement);
        store.startDungeon();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const button = (group: string, id: string) => {
            const b = document.createElement('button');
            b.id = id;
            host.querySelector(`[data-hud-group="${group}"]`)!.append(b);
            return b;
        };
        const map = button('toolbar', 'map');
        const team = button('toolbar', 'team');
        team.tabIndex = -1;
        const card = button('moves', 'card');
        const game = document.createElement('canvas');
        game.tabIndex = 0;
        document.body.append(game);
        game.focus();
        const f6 = () => {
            const e = new KeyboardEvent('keydown', { key: 'F6', code: 'F6', bubbles: true, cancelable: true });
            document.dispatchEvent(e);
            return e;
        };
        return { store, fixture, host, map, team, card, game, f6, overlay: fixture.componentInstance };
    }

    it('F6 enters on the toolbar, walks the groups, and hands the game back past the last', () => {
        const { store, host, map, card, game, f6, overlay } = setup();
        expect(f6().defaultPrevented).toBe(true);
        expect(store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(map);
        expect(overlay.activeFocusGroup()).toBe('toolbar');
        f6();
        expect(document.activeElement).toBe(card);
        // The party group always has its collapse tab
        f6();
        expect(document.activeElement).toBe(host.querySelector('.side-collapse'));
        expect(overlay.activeFocusGroup()).toBe('party');
        f6();
        expect(store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(game);
    });

    /**
     * The minimap's walk-to cursor (owner 2026-12-04). The stub minimap gets
     * the plate and button its template draws, so the group can take focus.
     */
    function withMap(view: ReturnType<typeof setup>) {
        const minimap = view.host.querySelector('app-dungeon-minimap')!;
        const plate = document.createElement('div');
        plate.dataset['hudGroup'] = 'map';
        const mapButton = document.createElement('button');
        mapButton.className = 'map-button';
        plate.append(mapButton);
        minimap.append(plate);
        return mapButton;
    }

    it('held R3, L3 and A are one press each: a group, the map and a button\'s own toggle do not flip on and off', () => {
        const view = setup();
        withMap(view);
        const pad = TestBed.inject(LibGamepadService);
        const active = new Set<boolean>();
        holdPadButton(pad, LibGamepadButton.R3, () => active.add(view.store.hudFocusActive()));
        expect([...active]).toEqual([true]);
        expect(document.activeElement).toBe(view.map);

        const clicked = vi.fn();
        view.map.addEventListener('click', clicked);
        holdPadButton(pad, LibGamepadButton.A);
        expect(clicked).toHaveBeenCalledTimes(1);

        view.overlay.leaveFocusMode(true);
        active.clear();
        holdPadButton(pad, LibGamepadButton.L3, () => active.add(view.store.hudFocusActive()));
        expect([...active]).toEqual([true]);
        expect(view.overlay.activeFocusGroup()).toBe('map');
    });

    it('F6 reaches the map second, after the toolbar (owner 2026-12-04)', () => {
        const view = setup();
        const mapButton = withMap(view);
        view.f6();
        expect(view.overlay.activeFocusGroup()).toBe('toolbar');
        view.f6();
        expect(view.overlay.activeFocusGroup()).toBe('map');
        expect(document.activeElement).toBe(mapButton);
        view.f6();
        expect(document.activeElement).toBe(view.card);
    });

    it('Shift+M and the pad\'s L3 go straight to the map, and again hand the game back', () => {
        const view = setup();
        const mapButton = withMap(view);
        const sizeBefore = TestBed.inject(UiSettingsService).dungeonHudPrefs(false).minimap;
        const shiftM = new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', shiftKey: true, bubbles: true, cancelable: true });
        document.dispatchEvent(shiftM);
        expect(shiftM.defaultPrevented).toBe(true);
        expect(view.store.hudFocusActive()).toBe(true);
        expect(view.overlay.activeFocusGroup()).toBe('map');
        expect(document.activeElement).toBe(mapButton);
        // M's map size did not cycle on the same press.
        expect(TestBed.inject(UiSettingsService).dungeonHudPrefs(false).minimap).toBe(sizeBefore);
        view.overlay.onFocusPad(HUD_FOCUS_PAD.MAP);
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(view.game);
        view.overlay.onFocusPad(HUD_FOCUS_PAD.MAP);
        expect(document.activeElement).toBe(mapButton);
        // From another group, it moves to the map rather than leaving.
        view.f6();
        expect(view.overlay.activeFocusGroup()).toBe('moves');
        view.overlay.onFocusPad(HUD_FOCUS_PAD.MAP);
        expect(view.overlay.activeFocusGroup()).toBe('map');
    });

    it('a spot picked on the map asks the scene for the walk and hands the game back', () => {
        const view = setup();
        withMap(view);
        view.overlay.toggleMapFocus();
        expect(view.store.hudFocusActive()).toBe(true);
        // The stub is a plain element, so the binding's $event is the DOM
        // event itself: it carries the tile as the real output's value would.
        view.host.querySelector('app-dungeon-minimap')!.dispatchEvent(Object.assign(new Event('walk'), { x: 7, y: 3 }));
        view.fixture.detectChanges();
        expect(view.store.mapWalkRequest()).toEqual({ x: 7, y: 3 });
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(view.game);
        expect(view.store.takeMapWalkRequest()).toEqual({ x: 7, y: 3 });
        expect(view.store.mapWalkRequest()).toBeNull();
    });

    it('the map is not reached while it cannot take focus (hidden, folded, the leader blinded)', () => {
        const view = setup();
        view.overlay.toggleMapFocus();
        expect(view.store.hudFocusActive()).toBe(false);
    });

    it('F6 lands on Skip tutorial while it is offered, the key its glyph names (R70)', () => {
        const { store, host, map, f6 } = setup();
        // Put after the group's other buttons, so landing on it is the
        // overlay's choice, not document order.
        const skip = document.createElement('button');
        skip.dataset['hudTool'] = 'skip';
        host.querySelector('[data-hud-group="toolbar"]')!.append(skip);
        f6();
        expect(store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(skip);
        // Out past the last group, then in again while a skip is finishing
        // (Skip disabled): the toolbar's own focus takes it.
        f6();
        f6();
        f6();
        expect(store.hudFocusActive()).toBe(false);
        skip.disabled = true;
        f6();
        expect(document.activeElement).toBe(map);
    });

    /**
     * Tab into the HUD (owner 2026-12-09: "I can't tab through the HUD
     * UI"). jsdom has no focus modality, so the overlay's seam stands in for
     * the browser's `:focus-visible`.
     */
    function keyboardFocus(view: ReturnType<typeof setup>, keyboard = true) {
        vi.spyOn(view.overlay as unknown as { focusIsKeyboard: (el: HTMLElement) => boolean }, 'focusIsKeyboard').mockReturnValue(keyboard);
    }

    it('keyboard focus arriving in a group enters the mode there, and Tab out of every group leaves it', () => {
        const view = setup();
        keyboardFocus(view);
        view.card.focus();
        expect(view.store.hudFocusActive(), 'the walker lets go of the arrows').toBe(true);
        expect(view.overlay.activeFocusGroup()).toBe('moves');
        view.map.focus();
        expect(view.overlay.activeFocusGroup()).toBe('toolbar');
        view.game.focus();
        expect(view.store.hudFocusActive()).toBe(false);
    });

    it('pointer focus, the log, an open menu or a dialog do not enter it', () => {
        const view = setup();
        keyboardFocus(view, false);
        view.card.focus();
        expect(view.store.hudFocusActive(), 'a pointer press').toBe(false);
        view.game.focus();

        keyboardFocus(view);
        const chat = document.createElement('section');
        chat.dataset['hudGroup'] = 'log';
        const fold = document.createElement('button');
        chat.append(fold);
        document.body.append(chat);
        fold.focus();
        expect(view.store.hudFocusActive(), 'the chat holds the keys itself').toBe(false);
        view.game.focus();

        view.store.setGroundMenuOpen(true);
        view.card.focus();
        expect(view.store.hudFocusActive(), 'the ground menu is up').toBe(false);
    });

    it('a press on the game ends a Tab-entered mode and lets go of the control', () => {
        const view = setup();
        keyboardFocus(view);
        view.card.focus();
        expect(view.store.hudFocusActive()).toBe(true);
        // A press on the HUD itself is not on the game.
        view.card.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        expect(view.store.hudFocusActive()).toBe(true);
        view.game.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        expect(view.store.hudFocusActive()).toBe(false);
        expect(document.activeElement).not.toBe(view.card);
    });

    it('focus going nowhere in the mode hands the game back once the dispatch is over', async () => {
        const view = setup();
        keyboardFocus(view);
        vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        view.card.focus();
        view.card.blur();
        expect(view.store.hudFocusActive(), 'not inside the dispatch').toBe(true);
        await new Promise(resolve => setTimeout(resolve));
        expect(view.store.hudFocusActive()).toBe(false);
    });

    it('the window losing focus ends the mode, so the player who comes back can walk', () => {
        const { store, game, f6 } = setup();
        f6();
        expect(store.hudFocusActive()).toBe(true);
        window.dispatchEvent(new Event('blur'));
        expect(store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(game);
    });

    it('a toolbar press hands focus back first, so a skip warning closes onto the game, not Skip', () => {
        const { store, host, game, f6, fixture } = setup();
        f6();
        expect(store.hudFocusActive()).toBe(true);
        // The stubbed toolbar's output, as the DOM event the binding hears.
        host.querySelector('app-dungeon-hud-toolbar')!.dispatchEvent(new CustomEvent('activated'));
        fixture.detectChanges();
        expect(store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(game);
    });

    it('collapses the party panel from its tab, saying its state and what it controls', () => {
        const { host, fixture } = setup();
        const tab = host.querySelector<HTMLButtonElement>('.side-collapse')!;
        const panel = host.querySelector('#dhud-side-panel')!;
        expect(tab.getAttribute('aria-controls')).toBe('dhud-side-panel');
        expect(tab.getAttribute('aria-expanded')).toBe('true');
        expect(tab.getAttribute('aria-label')).toBe('dungeon.hud.side.collapse');
        tab.click();
        fixture.detectChanges();
        expect(tab.getAttribute('aria-expanded')).toBe('false');
        expect(tab.getAttribute('aria-label')).toBe('dungeon.hud.side.expand');
        expect(panel.classList.contains('compact')).toBe(true);
        // Remembered per device (DungeonHudPrefs.partyCards)
        expect(TestBed.inject(UiSettingsService).dungeonHudPrefs(false).partyCards).toBe('collapsed');
        tab.click();
        fixture.detectChanges();
        expect(tab.getAttribute('aria-expanded')).toBe('true');
        expect(panel.classList.contains('compact')).toBe(false);
    });

    it('Escape leaves the mode, puts focus back, and is not passed on (the ground menu would open)', () => {
        const { store, game, f6 } = setup();
        f6();
        const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        let reached = false;
        const later = () => (reached = true);
        document.addEventListener('keydown', later);
        document.dispatchEvent(esc);
        document.removeEventListener('keydown', later);
        expect(store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(game);
        expect(reached).toBe(false);
    });

    it('the pad: the toggle steps, the d-pad walks as arrows, A presses, B leaves', () => {
        const { store, map, game, overlay } = setup();
        overlay.onFocusPad(HUD_FOCUS_PAD.TOGGLE);
        expect(document.activeElement).toBe(map);
        const keys: string[] = [];
        map.addEventListener('keydown', e => keys.push(e.key));
        overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        expect(keys).toEqual(['ArrowRight']);
        let clicked = 0;
        map.addEventListener('click', () => clicked++);
        overlay.onFocusPad(HUD_FOCUS_PAD.CONFIRM);
        expect(clicked).toBe(1);
        overlay.onFocusPad(HUD_FOCUS_PAD.BACK);
        expect(store.hudFocusActive()).toBe(false);
        expect(document.activeElement).toBe(game);
    });

    it('the d-pad steps through the party panel’s buttons as Tab would, and leaves an answered arrow alone', () => {
        // Integration pass 2026-11-06: the panel is plain buttons, not a
        // roving widget, so an arrow nobody answered left the pad on its
        // first control (Status) with Co-op, the mutes and the tab out of reach.
        const { host, overlay } = setup();
        const party = host.querySelector('[data-hud-group="party"]')!;
        const status = document.createElement('button');
        const coop = document.createElement('button');
        party.prepend(status, coop);
        const tab = host.querySelector<HTMLButtonElement>('.side-collapse')!;
        overlay.onFocusPad(HUD_FOCUS_PAD.TOGGLE);
        overlay.onFocusPad(HUD_FOCUS_PAD.TOGGLE);
        overlay.onFocusPad(HUD_FOCUS_PAD.TOGGLE);
        expect(overlay.activeFocusGroup()).toBe('party');
        expect(document.activeElement).toBe(status);
        overlay.onFocusPad(HUD_FOCUS_PAD.DOWN);
        expect(document.activeElement).toBe(coop);
        overlay.onFocusPad(HUD_FOCUS_PAD.RIGHT);
        expect(document.activeElement).toBe(tab);
        // The last control: nowhere further, focus stays
        overlay.onFocusPad(HUD_FOCUS_PAD.DOWN);
        expect(document.activeElement).toBe(tab);
        overlay.onFocusPad(HUD_FOCUS_PAD.UP);
        expect(document.activeElement).toBe(coop);
        // A control that answers its own arrow (a roving item) keeps it
        coop.addEventListener('keydown', e => e.preventDefault());
        overlay.onFocusPad(HUD_FOCUS_PAD.UP);
        expect(document.activeElement).toBe(coop);
    });

    /**
     * A quick slot pressed from the mode (Enter, Space or A on the focused
     * slot) opens the ground menu's action list; backing out of it puts the
     * mode back on THAT slot (WCAG 2.4.3). Pressed from the floor, it never
     * held focus, and nothing is handed back. The ground menu is stubbed,
     * so its call is caught here; its own spec drives the real list.
     */
    function withQuickSlots(view: ReturnType<typeof setup>) {
        const group = document.createElement('div');
        group.dataset['hudGroup'] = 'items';
        const slots = [1, 2].map(n => {
            const b = document.createElement('button');
            b.dataset['quickSlot'] = String(n);
            group.append(b);
            return b;
        });
        view.host.querySelector('.bottom-bar')!.append(group);
        const calls: { bagIndex: number; returnFocus?: () => void }[] = [];
        const menu = {
            activateQuickSlot: (bagIndex: number, opts: { returnFocus?: () => void } = {}) =>
                calls.push({ bagIndex, returnFocus: opts.returnFocus }),
        };
        (view.overlay as unknown as { groundMenu: () => unknown }).groundMenu = () => menu;
        return { slots, calls };
    }

    it('a quick slot pressed in the mode opens the list, and backing out hands focus back to that slot', () => {
        const view = setup();
        const { store, game, overlay } = view;
        const { slots, calls } = withQuickSlots(view);
        view.f6();
        slots[1].focus();
        expect(overlay.activeFocusGroup()).toBe('items');
        (overlay as unknown as { onQuickSlot(slot: number, bagIndex: number): void }).onQuickSlot(1, 4);
        expect(store.hudFocusActive()).toBe(false);
        expect(calls).toHaveLength(1);
        expect(calls[0].bagIndex).toBe(4);
        // The menu takes focus, then the player backs out
        game.focus();
        calls[0].returnFocus!();
        expect(store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(slots[1]);
        expect(overlay.activeFocusGroup()).toBe('items');
        // …and the mode still hands the game back where it was before F6
        overlay.leaveFocusMode(true);
        expect(document.activeElement).toBe(game);
    });

    it('a quick slot pressed from the floor (Shift+1, a click) hands nothing back', () => {
        const view = setup();
        const { calls } = withQuickSlots(view);
        (view.overlay as unknown as { onQuickSlot(slot: number, bagIndex: number): void }).onQuickSlot(0, 2);
        expect(calls).toEqual([{ bagIndex: 2, returnFocus: undefined }]);
    });

    it('answers a quick slot pressed from the item wheel with the bar’s own press (#6105)', () => {
        const view = setup();
        const pressed: number[] = [];
        // The bar is stubbed here; its own spec drives press() into the ground menu.
        (view.overlay as unknown as { quickItems: () => unknown }).quickItems = () => ({
            press: (slot: number) => pressed.push(slot),
        });
        TestBed.inject(QuickSlotsService).press(2);
        TestBed.inject(QuickSlotsService).press(7);
        expect(pressed).toEqual([2, 7]);
        view.fixture.destroy();
        TestBed.inject(QuickSlotsService).press(1);
        expect(pressed, 'a destroyed overlay stops answering').toEqual([2, 7]);
    });

    /**
     * A party-panel row (owner 2026-12-06): pressed in the mode, the ground
     * menu opens that member's page, and backing out puts the mode back on
     * THAT row's button; clicked from the floor, nothing is handed back.
     */
    function withMemberRows(view: ReturnType<typeof setup>) {
        const group = view.host.querySelector<HTMLElement>('[data-hud-group="party"]')!;
        const rows = ['player', 'ally-1'].map(id => {
            const b = document.createElement('button');
            b.className = 'member-hit';
            b.dataset['memberId'] = id;
            group.prepend(b);
            return b;
        });
        const calls: { memberId: string; returnFocus?: () => void }[] = [];
        const menu = {
            openMemberFromHud: (memberId: string, opts: { returnFocus?: () => void } = {}) =>
                calls.push({ memberId, returnFocus: opts.returnFocus }),
        };
        (view.overlay as unknown as { groundMenu: () => unknown }).groundMenu = () => menu;
        const press = (id: string) => (view.overlay as unknown as { onMemberRow(id: string): void }).onMemberRow(id);
        return { rows, calls, press };
    }

    it('a member row pressed in the mode opens their page, and backing out hands focus back to that row', () => {
        const view = setup();
        const { store, game, overlay } = view;
        const { rows, calls, press } = withMemberRows(view);
        view.f6();
        rows[1].focus();
        expect(overlay.activeFocusGroup()).toBe('party');
        press('player');
        expect(store.hudFocusActive()).toBe(false);
        expect(calls.map(call => call.memberId)).toEqual(['player']);
        game.focus();
        calls[0].returnFocus!();
        expect(store.hudFocusActive()).toBe(true);
        expect(document.activeElement).toBe(rows.find(row => row.dataset['memberId'] === 'player'));
        expect(overlay.activeFocusGroup()).toBe('party');
        overlay.leaveFocusMode(true);
        expect(document.activeElement).toBe(game);
    });

    it('a member row clicked from the floor hands nothing back', () => {
        const view = setup();
        const { calls, press } = withMemberRows(view);
        press('ally-1');
        expect(calls).toEqual([{ memberId: 'ally-1', returnFocus: undefined }]);
    });

    /**
     * A move out of PP picked on the move wheel (#6373 part 2): the wheel, a
     * canvas sibling, leaves the move in `MoveRestoreRequestService` and
     * holds input until its trigger is released; the overlay opens the
     * restore page only then. The ground menu is stubbed, so its call is
     * caught here.
     */
    function withRestoreMenu(view: ReturnType<typeof setup>) {
        const calls: { moveName: string; returnFocus?: () => void }[] = [];
        const menu = {
            offerMoveRestore: (moveName: string, opts: { returnFocus?: () => void } = {}) => {
                calls.push({ moveName, returnFocus: opts.returnFocus });
                return true;
            },
        };
        (view.overlay as unknown as { groundMenu: () => unknown }).groundMenu = () => menu;
        return { calls, requests: TestBed.inject(MoveRestoreRequestService) };
    }

    it('a wheel spoke on a dry move opens the restore page only once the trigger is released', () => {
        const view = setup();
        const { calls, requests } = withRestoreMenu(view);
        // The trigger is down: the wheel holds the flag and has hidden itself.
        view.store.setMoveWheelOpen(true);
        requests.request('Ember');
        TestBed.tick();
        expect(calls).toEqual([]);
        expect(requests.requested()).toBe('Ember');
        // Released: the page opens, once, with nothing to hand focus back to.
        view.store.setMoveWheelOpen(false);
        TestBed.tick();
        expect(calls).toEqual([{ moveName: 'Ember', returnFocus: undefined }]);
        expect(requests.requested()).toBeNull();
        view.store.setMoveWheelOpen(true);
        view.store.setMoveWheelOpen(false);
        TestBed.tick();
        expect(calls, 'a wheel closed with no request opens nothing').toHaveLength(1);
    });

    it('drops a wheel request its floor did not outlive', () => {
        const view = setup();
        const { calls, requests } = withRestoreMenu(view);
        view.store.setMoveWheelOpen(true);
        requests.request('Ember');
        view.store.endDungeon();
        view.store.setMoveWheelOpen(false);
        TestBed.tick();
        expect(calls).toEqual([]);
        expect(requests.requested()).toBeNull();
    });

    it('focus leaving every group ends the mode; a floor going down ends it too', () => {
        const { store, game, f6, fixture } = setup();
        f6();
        game.focus();
        expect(store.hudFocusActive()).toBe(false);
        f6();
        expect(store.hudFocusActive()).toBe(true);
        store.endDungeon();
        fixture.detectChanges();
        expect(store.hudFocusActive()).toBe(false);
    });

    it('does not enter over the ground menu or a scene', () => {
        const { store, f6 } = setup();
        store.setGroundMenuOpen(true);
        f6();
        expect(store.hudFocusActive()).toBe(false);
        store.setGroundMenuOpen(false);
        store.setCutsceneActive(true);
        f6();
        expect(store.hudFocusActive()).toBe(false);
    });

    it("reads the April Fools' words aloud on April 1, as urgently as the ordinary line (doc 99)", () => {
        const { store, fixture } = setup();
        const today = vi.spyOn(TestBed.inject(GAME_CLOCK), 'gameDay').mockReturnValue('2027-04-01');
        const announce = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce');
        // The reader speaks what is logged after the line it first sees.
        store.addMessage('dungeon.log.floor.passed');
        fixture.detectChanges();
        store.addMessage('dungeon.log.floor.reinforcement');
        fixture.detectChanges();
        expect(announce).toHaveBeenLastCalledWith('dungeon.log.floor.reinforcement-april-fools', { urgent: true });
        today.mockReturnValue('2027-04-02');
        store.addMessage('dungeon.log.floor.reinforcement');
        fixture.detectChanges();
        expect(announce).toHaveBeenLastCalledWith('dungeon.log.floor.reinforcement', { urgent: true });
        today.mockRestore();
    });

    it('reads a folded row aloud once, and the next thing that happens as usual (doc 69 §5.3)', () => {
        const { store, fixture } = setup();
        TestBed.inject(UiSettingsService).setReadLogAloud('everything');
        const announce = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce');
        store.addMessage('dungeon.log.floor.passed');
        fixture.detectChanges();
        const tick = { key: 'dungeon.log.status.burn.hurt', params: { name: 'Zubat', amount: 3 }, tickOf: '1/enemy-0' };
        for (let i = 0; i < 3; i++) {
            store.addMessage(tick);
            fixture.detectChanges();
        }
        const said = () => announce.mock.calls.map(([text]) => text);
        expect(said()).toEqual(['dungeon.log.status.burn.hurt']);
        store.addMessage('dungeon.log.combat.critical');
        store.addMessage(tick);
        fixture.detectChanges();
        expect(said().slice(1)).toEqual(['dungeon.log.combat.critical', 'dungeon.log.status.burn.hurt']);
    });

    it('keeps one polite status region mounted for the announcer', () => {
        const { host } = setup();
        const regions = host.querySelectorAll('[role="status"].hud-announcer');
        expect(regions).toHaveLength(1);
        expect(regions[0].getAttribute('aria-live')).toBe('polite');
        expect(regions[0].classList.contains('sr-only')).toBe(true);
    });
});

/** Every stylesheet Angular has put in the document that mentions `marker`. */
function sheetsContaining(marker: string): string {
    return Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes(marker))
        .join('\n');
}

/**
 * Every mixin in _dungeon-hud-chrome.scss, taken the way a HUD component
 * takes it: a relative @use from inline styles, through the app's own SCSS
 * pipeline. Unencapsulated so the selectors come out as written.
 */
@Component({
    selector: 'app-dhud-chrome-probe',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            .dhud-probe-panel {
                @include chrome.panel-frame;
            }

            .dhud-probe-plate {
                @include chrome.panel-frame(plate);
            }

            .dhud-probe-header {
                @include chrome.header-strip(20px, left);
            }

            .dhud-probe-track {
                @include chrome.bar-track(5px);
            }

            .dhud-probe-fill {
                @include chrome.bar-fill;
            }

            .dhud-probe-fill.warn {
                @include chrome.bar-tone(warn);
            }

            .dhud-probe-fill.low {
                @include chrome.bar-tone(low);
            }

            .dhud-probe-fill.belly {
                @include chrome.bar-tone(belly);
            }

            .dhud-probe-chip {
                @include chrome.condition-chip;
            }

            .dhud-probe-member-hit {
                @include chrome.member-hit;
            }

            .dhud-probe-member-above {
                @include chrome.member-hit-above;
            }
        `,
    ],
})
class ChromeProbeComponent {}

describe('_dungeon-hud-chrome.scss', () => {
    afterEach(() => TestBed.resetTestingModule());

    function emitted(): (selector: string) => string {
        const fixture = TestBed.createComponent(ChromeProbeComponent);
        fixture.detectChanges();
        const css = sheetsContaining('.dhud-probe-panel');
        return selector => {
            const escaped = selector.replace(/[.]/g, '\\.');
            const body = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
            expect(body, `${selector} was emitted`).toBeDefined();
            return body!;
        };
    }

    it('frames a panel from the tokens, and the plate is the lighter fill', () => {
        const rule = emitted();
        const panel = rule('.dhud-probe-panel');
        expect(panel).toMatch(/background:\s*var\(--dhud-panel-bg\)/);
        expect(panel).toMatch(/border:\s*1px solid var\(--dhud-frame-soft\)/);
        expect(panel).toMatch(/border-radius:\s*12px/);
        expect(panel).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-text\)/);
        expect(rule('.dhud-probe-plate')).toMatch(/background:\s*var\(--dhud-plate-bg\)/);
    });

    it('draws a header strip in the header tokens, its font on --ui-font-scale with a unitless line-height', () => {
        const header = emitted()('.dhud-probe-header');
        expect(header).toMatch(/background:\s*var\(--dhud-header-bg\)/);
        expect(header).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-header-text\)/);
        expect(header).toMatch(/font-size:\s*calc\(20px \* var\(--ui-font-scale, 1\)\)/);
        expect(header).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
        // `left`: the strip's first cell, so only its left corners round.
        expect(header).toMatch(/border-radius:\s*11px 0 0 11px/);
    });

    it('draws a track and a fill in every tone from the tokens', () => {
        const rule = emitted();
        const track = rule('.dhud-probe-track');
        expect(track).toMatch(/background:\s*var\(--dhud-track\)/);
        expect(track).toMatch(/border:\s*1px solid var\(--dhud-track-edge\)/);
        expect(track).toMatch(/height:\s*calc\(5px \* var\(--ui-font-scale, 1\)\)/);
        expect(rule('.dhud-probe-fill')).toMatch(/background:\s*var\(--dhud-hp-ok\)/);
        expect(rule('.dhud-probe-fill.warn')).toMatch(/background:\s*var\(--dhud-hp-warn\)/);
        expect(rule('.dhud-probe-fill.low')).toMatch(/background:\s*var\(--dhud-hp-low\)/);
        expect(rule('.dhud-probe-fill.belly')).toMatch(/background:\s*var\(--dhud-belly\)/);
    });

    it('draws a condition chip in the chip tokens', () => {
        const chip = emitted()('.dhud-probe-chip');
        expect(chip).toMatch(/background:\s*var\(--dhud-chip-bg\)/);
        expect(chip).toMatch(/border:\s*1px solid var\(--dhud-chip-edge\)/);
        expect(chip).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-chip-text\)/);
        expect(chip).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
    });

    it('lays a member row’s button over the whole row, under a control of the row (owner 2026-12-06)', () => {
        const rule = emitted();
        const hit = rule('.dhud-probe-member-hit');
        expect(hit).toMatch(/position:\s*absolute/);
        expect(hit).toMatch(/inset:\s*0/);
        // The HUD's hosts are pointer-events: none; the row's button is not
        expect(hit).toMatch(/pointer-events:\s*auto/);
        // Its hover tints the row with the chips' faint fill, a token
        expect(hit).toMatch(/--lib-game-btn-bg-hover:\s*var\(--dhud-chip-bg\)/);
        const z = (body: string) => Number(/z-index:\s*(\d+)/.exec(body)![1]);
        const above = rule('.dhud-probe-member-above');
        expect(above).toMatch(/position:\s*relative/);
        expect(z(above)).toBeGreaterThan(z(hit));
    });

    it('paints no colour of its own: every fill and text colour is a token', () => {
        const rule = emitted();
        for (const selector of [
            '.dhud-probe-panel',
            '.dhud-probe-plate',
            '.dhud-probe-header',
            '.dhud-probe-track',
            '.dhud-probe-fill',
            '.dhud-probe-chip',
        ]) {
            for (const [, property, value] of rule(selector).matchAll(/(?:^|[;\s])(background|color|border):\s*([^;]+)/g)) {
                expect(value, `${selector} ${property}`).toMatch(/var\(--dhud-[a-z-]+\)/);
            }
        }
    });
});

describe('a text size that leaves the HUD short of room (#7763)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem('pmd:ui-settings');
    });

    /** The overlay on a floor whose own box measures `width` x `height` design px. */
    function at(width: number, height: number) {
        TestBed.overrideComponent(Overlay, { set: { imports: [LibToolTipDirective], schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
        TestBed.configureTestingModule({ providers: [new FakeMediaMatcher({}).provider(), TRANSLATE] });
        const store = TestBed.inject(DungeonTurnStore);
        const layout = TestBed.inject(PhoneLayoutService);
        const fixture = TestBed.createComponent(Overlay);
        const host = fixture.nativeElement as HTMLElement;
        Object.defineProperties(host, { clientWidth: { value: width }, clientHeight: { value: height } });
        store.startDungeon();
        const render = () => fixture.detectChanges();
        layout.setHudBox({ width, height });
        render();
        const classes = (selector: string) => Array.from(host.querySelector(selector)!.classList);
        return { store, host, render, classes, ui: TestBed.inject(UiSettingsService) };
    }

    it('lays out as it always has at the normal text size', () => {
        const { store, render, classes } = at(1920, 1080);
        expect(classes('.hud-frame')).not.toContain('low');
        expect(classes('.side-panel')).not.toContain('compact');
        store.setMoveWheelOpen(true);
        render();
        expect(classes('.bar-slot')).not.toContain('under-wheel');
    });

    it('starts the party folded at the largest, and P opens it for that size only', () => {
        const { render, classes, ui } = at(960, 540);
        expect(classes('.hud-frame')).toContain('low');
        expect(classes('.side-panel')).toContain('compact');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true }));
        render();
        expect(classes('.side-panel')).not.toContain('compact');
        expect(ui.dungeonHudChosen()).toEqual({});
    });

    it('takes the bar out of an open quick wheel’s way there', () => {
        const { store, render, classes } = at(960, 540);
        expect(classes('.bar-slot')).not.toContain('under-wheel');
        store.setMoveWheelOpen(true);
        render();
        expect(classes('.bar-slot')).toContain('under-wheel');
    });

    it('gives opened requests the Face strip’s height', () => {
        const { render, classes } = at(960, 540);
        expect(classes('.hud-frame')).not.toContain('requests-open');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', bubbles: true }));
        render();
        expect(classes('.hud-frame')).toContain('requests-open');
    });

    it('keeps the bar’s width out of the frame’s columns', () => {
        at(960, 540);
        const css = sheetsContaining('.hud-frame');
        const rule = /\.hud-frame\.low\[[^\]]+\]\s+\.bar-slot\[[^\]]+\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(rule).toMatch(/contain:\s*inline-size/);
        expect(rule).toMatch(/justify-self:\s*stretch/);
    });
});
