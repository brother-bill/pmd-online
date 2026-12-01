import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computed, effect, signal, untracked, type Provider, type WritableSignal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from './home-3d-overlay.component';
import { HomeEditorStore } from '../../services/home-editor.store';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from '../../services/home-renderer-preference.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { HomePieceToolbarService, type PieceToolbarItem } from '../../services/home-piece-toolbar.service';
import type { PieceToolbarMode } from '../../config/piece-toolbar.config';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS } from '../../services/view-3d-fallback';
import { PondOverlayService } from '../../../fishing/services/pond-overlay.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { enText } from '../../../../../testing/en-pack';
import { ManualTimer } from '../../../../../testing/fakes/manual-timer';
import type { PlotFacts, PlotSceneSource } from '../../services/camp-3d-walk.service';
import { VIEW_3D_PHONE_MAX_WIDTH_PX, VIEW_3D_PHONE_SIDE_QUERY, VIEW_3D_PHONE_SIDE_SHARE, VIEW_3D_PHONE_WIDTH_QUERY, VIEW_3D_SHEET_FULL_QUERY } from '../../services/view-3d-phone.service';

/**
 * The home in 3D, full view (ticket #1583, step 2): the 3D half of the
 * editor's toggle. These pin the surface — its name, the modal gate that
 * stands the editor down, the pad, the "2D view" mirror and every other way
 * back to 2D, and the one `@defer` door to the three.js chunk — against the
 * real en.json. The room inside it has its own specs (`features/home/view-3d/home`).
 */

const transStub = {
    instant: (key: string) => {
        try {
            return enText(key);
        } catch {
            return key;
        }
    },
};

function fakeDialogs() {
    const claims: DialogInputClaim[] = [];
    const releaseModal = vi.fn();
    return {
        claims,
        releaseModal,
        service: {
            holdModal: vi.fn(() => releaseModal),
            claimInput: vi.fn((claim: DialogInputClaim) => {
                claims.push(claim);
                return () => {
                    const index = claims.indexOf(claim);
                    if (index >= 0) claims.splice(index, 1);
                };
            }),
            drivesInput: () => false,
            hasOpenDialogs: () => true,
            handledPadPress: () => false,
        },
    };
}

/**
 * The editor's room as the overlay reads it (`Home3dOverlayService.dockedView`
 * and `yardCamp`), made writable on the instance: the store and the room
 * scene behind them have their own specs (`home-3d-overlay.service.spec.ts`).
 */
interface DockedRoom {
    view: WritableSignal<'room' | 'camp' | 'none'>;
    camp: WritableSignal<PlotSceneSource | null>;
}

function steerDockedView(home3d: Home3dOverlayService, view: 'room' | 'camp' | 'none' = 'room'): DockedRoom {
    const docked: DockedRoom = { view: signal(view), camp: signal<PlotSceneSource | null>(null) };
    Object.assign(home3d, { dockedView: docked.view.asReadonly(), yardCamp: docked.camp.asReadonly() });
    return docked;
}

const yardCamp = (): PlotSceneSource => ({ facts: () => ({}) as PlotFacts, frame: () => null, garden: () => null });

async function render(deadlineMs = 60_000, steer?: (home3d: Home3dOverlayService) => void, extra: Provider[] = []) {
    const dialogs = fakeDialogs();
    // The mount deadline runs out only when a case advances this timer, never on the wall clock.
    const timer = new ManualTimer();
    await TestBed.configureTestingModule({
        imports: [Home3dOverlayComponent],
        // Manual: the room's chunk is three.js and a WebGL canvas, neither
        // of which this surface's spec is about.
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: DialogService, useValue: dialogs.service },
            { provide: VIEW_3D_MOUNT_DEADLINE_MS, useValue: deadlineMs },
            { provide: VIEW_3D_DEADLINE_TIMER, useValue: timer },
            ...extra,
        ],
    }).compileComponents();
    const home3d = TestBed.inject(Home3dOverlayService);
    steer?.(home3d);
    void home3d.show3d();
    const fixture = TestBed.createComponent(Home3dOverlayComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, dialogs, home3d, timer };
}

describe('The home in 3D — full view', () => {
    let restoreDeferredMetadata: () => void;
    beforeAll(() => (restoreDeferredMetadata = skipDeferredMetadata(Home3dOverlayComponent)));
    afterAll(() => restoreDeferredMetadata());
    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });

    it('is a modal dialog named for the home, its bar the title and Done — not a CDK pane', async () => {
        const { el } = await render();
        const root = el.querySelector<HTMLElement>('.home3d .full-view')!;
        expect(root.getAttribute('role')).toBe('dialog');
        expect(root.getAttribute('aria-modal')).toBe('true');
        expect(el.querySelector(`#${root.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(
            enText('story.home.view3d.title'),
        );
        // Described by the intro, which is off screen since 2026-10-07 (owner
        // playtest: less on screen).
        const intro = el.querySelector<HTMLElement>(`#${root.getAttribute('aria-describedby')}`)!;
        expect(intro.textContent?.trim()).toBe(enText('story.home.view3d.intro'));
        expect(intro.hidden).toBe(true);
        // No "2D view" on the bar (owner 2026-11-20: it was there AND in the
        // editor): its one button is Done (owner playtest 2026-11-21).
        const buttons = el.querySelectorAll<HTMLButtonElement>('.bar button');
        expect(buttons).toHaveLength(1);
        expect(buttons[0].classList).toContain('done');
        expect(el.querySelector('app-pmd-dialog-frame')).toBeNull();
        expect(document.activeElement).toBe(root);
    });

    /**
     * The last resort (owner 2026-11-19): every failure lands in the 2D
     * editor, still open, with the room held in 2D for the session and one
     * notice (`Home3dWalkService.fail`); nothing is stored.
     */
    describe('when the 3D room cannot be drawn', () => {
        const expectFellBack = (home3d: Home3dOverlayService) => {
            const walk = TestBed.inject(Home3dWalkService);
            expect(home3d.isOpen()).toBe(false);
            expect(walk.held()).toBe(true);
            expect(walk.interrupted()).toBe(true);
            // The player's 3D, chosen on the way in, is still their choice.
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
        };

        it('a chunk that will not download falls back by itself', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const { fixture, home3d } = await render();
            const [block] = await fixture.getDeferBlocks();
            await block.render(DeferBlockState.Error);
            await fixture.whenStable();
            expectFellBack(home3d);
        });

        it('a chunk that never arrives falls back at the mount deadline', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const { fixture, home3d, timer } = await render(100);
            const [block] = await fixture.getDeferBlocks();
            await block.render(DeferBlockState.Loading);
            timer.advance(99);
            expect(TestBed.inject(Home3dWalkService).interrupted(), 'not before its time').toBe(false);
            timer.advance(1);
            expectFellBack(home3d);
        });

        it("a view that cannot draw (its lostContext) falls back the same way", async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const { fixture, home3d } = await render();
            // Not awaited: `close()` settles once the shell's @if unmounts this surface, and here nothing does.
            void (fixture.componentInstance as unknown as { failed(reason: string): Promise<void> }).failed('context-lost');
            expectFellBack(home3d);
        });
    });

    it('defers the room so three.js stays out of the main bundle', async () => {
        const { fixture, el } = await render();
        expect(await fixture.getDeferBlocks()).toHaveLength(1);
        expect(el.querySelector('app-home-3d-view')).toBeNull();
    });

    /**
     * Doc 77 §2.1 (A5, owner 2026-11-20): the Yard is edited over its 3D
     * camp, a house room in the room view, one view (and one WebGL context)
     * at a time; a yard with no camp has no 3D editor surface at all.
     */
    describe("the view follows the editor's room", () => {
        async function renderSteered(deadlineMs = 60_000, view: 'room' | 'camp' | 'none' = 'room') {
            let docked!: DockedRoom;
            const ui = await render(deadlineMs, home3d => {
                docked = steerDockedView(home3d, view);
                if (view === 'camp') docked.camp.set(yardCamp());
            });
            const settle = async () => {
                ui.fixture.detectChanges();
                await ui.fixture.whenStable();
                ui.fixture.detectChanges();
            };
            // Spied after the first render: the docked editor's own effect
            // closes the surface over a closed store, as it is in this file,
            // so what is pinned here is what the overlay itself asks for.
            const close = vi.spyOn(ui.home3d, 'close');
            return { ...ui, docked, settle, close, room: () => ui.el.querySelector<HTMLElement>('.room')! };
        }

        it('mounts the camp for a yard over its camp and the room view indoors, each behind its own defer, one at a time', async () => {
            const { fixture, docked, settle, room, close } = await renderSteered();
            expect(room().dataset['view']).toBe('room');
            expect(await fixture.getDeferBlocks()).toHaveLength(1);

            docked.camp.set(yardCamp());
            docked.view.set('camp');
            await settle();
            expect(room().dataset['view']).toBe('camp');
            // The room view's block is gone with its view: one block, the camp's.
            expect(await fixture.getDeferBlocks()).toHaveLength(1);
            expect(close).not.toHaveBeenCalled();
            // The swap shows the overlay's loading line while the camp builds.
            const [camp] = await fixture.getDeferBlocks();
            await camp.render(DeferBlockState.Loading);
            expect(room().querySelector('[role="status"]')?.textContent?.trim()).toBe(enText('story.home.view3d.loading'));

            docked.view.set('room');
            await settle();
            expect(room().dataset['view']).toBe('room');
            expect(await fixture.getDeferBlocks()).toHaveLength(1);
        });

        it('arms the mount deadline again for the view a swap mounts', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const { fixture, docked, settle, timer, close } = await renderSteered(100);
            const walk = TestBed.inject(Home3dWalkService);
            // The room view said it was ready.
            (fixture.componentInstance as unknown as { deadline: { disarm(): void } }).deadline.disarm();
            timer.advance(500);
            expect(walk.interrupted()).toBe(false);

            docked.camp.set(yardCamp());
            docked.view.set('camp');
            await settle();
            timer.advance(99);
            expect(walk.interrupted(), 'not before its time').toBe(false);
            timer.advance(1);
            expect(walk.interrupted()).toBe(true);
            expect(walk.held()).toBe(true);
            expect(close).toHaveBeenCalledOnce();
        });

        it("the camp's chunk failing falls back as the room's does", async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const { fixture, room, close } = await renderSteered(60_000, 'camp');
            expect(room().dataset['view']).toBe('camp');
            const [camp] = await fixture.getDeferBlocks();
            await camp.render(DeferBlockState.Error);
            await fixture.whenStable();
            expect(close).toHaveBeenCalledOnce();
            expect(TestBed.inject(Home3dWalkService).held()).toBe(true);
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
        });

        it('goes down to the 2D editor on a yard with no camp, storing nothing and holding nothing', async () => {
            const { docked, settle, room, close } = await renderSteered();
            const setRenderer = vi.spyOn(TestBed.inject(HomeRendererPreferenceService), 'setRenderer');
            docked.view.set('none');
            await settle();
            expect(room().dataset['view']).toBe('none');
            await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
            expect(setRenderer).not.toHaveBeenCalled();
            expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
            const walk = TestBed.inject(Home3dWalkService);
            expect(walk.held()).toBe(false);
            expect(walk.interrupted()).toBe(false);
        });

        it('never closes on a yard whose camp lands in the same pass', async () => {
            const { docked, settle, close, room } = await renderSteered();
            // The room scene's own effect (PlotScene.syncYardCamp, a root
            // effect on the app's injector) attaches the camp on the switch.
            const scene = TestBed.runInInjectionContext(() => effect(() => {
                if (docked.view() !== 'none') return;
                untracked(() => {
                    docked.camp.set(yardCamp());
                    docked.view.set('camp');
                });
            }));
            docked.view.set('none');
            await settle();
            await settle();
            expect(room().dataset['view']).toBe('camp');
            expect(close).not.toHaveBeenCalled();
            scene.destroy();
        });
    });

    it('holds the "UI is up" gate — the editor and walker stand down — and the pad while it is up', async () => {
        const { fixture, el, dialogs } = await render();
        expect(dialogs.service.holdModal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(1);
        expect(dialogs.claims[0].element).toBe(el.querySelector('.home3d .full-view'));
        expect(dialogs.claims[0].guardConfirm).toBe(true);
        fixture.destroy();
        expect(dialogs.releaseModal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(0);
    });

    it('draws Done as the bar\'s large filled button, named by its words, its key in front of them, outside the room the piece toolbar is clamped in (owner playtest 2026-11-21)', async () => {
        const { el } = await render();
        const done = el.querySelector<HTMLButtonElement>('.bar > button.done')!;
        expect(done).not.toBeNull();
        expect(done.type).toBe('button');
        expect(done.classList.contains('lib-game-btn') || done.hasAttribute('libgamebtn')).toBe(true);
        // The filled call to action: the lib's primary, never the everyday secondary.
        expect(done.getAttribute('data-variant')).toBe('primary');
        expect(done.disabled).toBe(false);
        // Named "Done": the keycap and the glyph (an ngx-ui icon, never CDN art) are hidden from it.
        const bindings = TestBed.inject(InputBindingsService);
        const editorKey = bindings.keysFor(INPUT_ACTIONS.HOME_EDITOR)[0].toUpperCase();
        expect(done.querySelector('.glyph')?.getAttribute('aria-hidden')).toBe('true');
        expect(done.querySelector('.glyph')?.textContent?.trim()).toBe(editorKey);
        expect(done.querySelector('img')).toBeNull();
        expect(done.querySelector('lib-icon svg')?.getAttribute('aria-hidden')).toBe('true');
        const words = [...done.childNodes]
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent ?? '').join('').trim();
        expect(words).toBe(enText('story.home.editor.action.done'));
        expect(done.getAttribute('aria-keyshortcuts')).toBe(editorKey);
        // Not in the room: the piece toolbar's box is the room's.
        expect(done.closest('.room')).toBeNull();
        // No other view control on the surface itself: the docked editor's
        // small "2D view" is the one toggle (home-editor.component.spec.ts).
        expect(el.querySelectorAll('.quick-actions, app-view-3d-toggle')).toHaveLength(0);
    });

    it('sizes Done at least 48 real px tall, the title\'s size on screen through the zoom (owner playtest 2026-11-21)', () => {
        const source = readFileSync(join(process.cwd(), 'src/app/features/home/ui/home-3d/home-3d-overlay.component.ts'), 'utf-8');
        const rule = /\n {12}\.done \{([^}]*)\}/.exec(source)?.[1] ?? '';
        expect(rule, 'the .done rule').not.toBe('');
        expect(rule).toMatch(/min-height: calc\(48px \* var\(--ui-dialog-zoom-inv, 0\.3333\)\);/);
        expect(rule).toMatch(/--lib-game-btn-min-height: calc\(48px \* var\(--ui-dialog-zoom-inv, 0\.3333\)\);/);
        expect(rule).toMatch(/font-size: calc\(max\(var\(--pmd-hud-text-floor, 12px\), calc\(14px \* var\(--ui-magnification, 3\)\)\) \* var\(--ui-dialog-zoom-inv, 0\.3333\)\);/);
        expect(rule).toMatch(/--lib-game-btn-line-height: 1\.25;/);
    });

    it('Done closes the editor, and is held while it saves', async () => {
        const saving = signal(true);
        const { fixture, el } = await render(undefined, () => {
            Object.assign(TestBed.inject(HomeEditorStore), { saving: saving.asReadonly() });
        });
        const close = vi.spyOn(TestBed.inject(HomeEditorStore), 'close');
        const done = el.querySelector<HTMLButtonElement>('.bar > button.done')!;
        expect(done.disabled).toBe(true);
        saving.set(false);
        fixture.detectChanges();
        expect(done.disabled).toBe(false);
        done.click();
        expect(close).toHaveBeenCalledOnce();
    });

    it('draws the piece toolbar over the room, clamped in the room less the docked palette, and hands the room focus back as it goes (#4474)', async () => {
        const mode = signal<PieceToolbarMode | null>('selected');
        const close: PieceToolbarItem = { id: 'close', labelKey: 'story.home.editor.action.close', icon: 'close', disabled: false };
        const toolbar = {
            mode,
            anchor: computed(() => (mode() ? { left: 30, top: 40, right: 50, bottom: 70 } : null)),
            items: computed(() => (mode() ? [close] : [])),
            name: computed(() => (mode() ? { key: 'story.home.editor.toolbar.selected' } : null)),
            focusRequest: signal(0),
            run: vi.fn(async () => {
                mode.set(null);
                return true;
            }),
            attachHost: vi.fn(() => () => undefined),
            backOut: vi.fn(() => false),
        };
        const { fixture, el } = await render(60_000, undefined, [{ provide: HomePieceToolbarService, useValue: toolbar }]);
        const room = el.querySelector<HTMLElement>('.room')!;
        // A canvas standing in for the view's (its chunk is not loaded here).
        const canvas = document.createElement('canvas');
        canvas.tabIndex = 0;
        room.prepend(canvas);
        const box = room.querySelector<HTMLElement>(':scope > app-home-piece-toolbar')!;
        const bar = box.querySelector<HTMLElement>('lib-game-action-bar')!;
        expect(bar.getAttribute('role')).toBe('toolbar');
        const button = bar.querySelector<HTMLButtonElement>('button[data-item="close"]')!;
        expect(button.getAttribute('aria-label')).toBe(enText('story.home.editor.action.close'));

        button.focus();
        button.click();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(toolbar.run).toHaveBeenCalledWith('close');
        expect(box.querySelector('lib-game-action-bar')).toBeNull();
        expect(document.activeElement).toBe(canvas);

        // The box the bar is clamped in is the room less the palette's
        // published inset, and above the palette where a phone docks it below.
        const source = readFileSync(join(process.cwd(), 'src/app/features/home/ui/home-3d/home-3d-overlay.component.ts'), 'utf-8');
        expect(source).toMatch(/\.room > app-home-piece-toolbar \{[^}]*inset: 0 var\(--home3d-dock-inset, 0px\) 0 0;/);
        const dock = /\.room\.bag-open \.editor-dock \{[^}]*flex: 0 0 (calc\([^;]*\));/.exec(source);
        expect(dock, 'the phone dock rule moved: restate the toolbar\'s bottom').not.toBeNull();
        expect(source).toContain(`.room.bag-open > app-home-piece-toolbar {\n                    bottom: ${dock![1]};`);
    });

    it('"2D view" (its key here; its button is the docked editor\'s) goes back to 2D through its own host, and remembers 2D', async () => {
        const { el, home3d } = await render();
        const show2d = vi.spyOn(home3d, 'show2d');
        const pondClose = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');

        const viewKey = TestBed.inject(InputBindingsService).keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        el.querySelector('.full-view')!.dispatchEvent(new KeyboardEvent('keydown', { key: viewKey, bubbles: true, cancelable: true }));
        expect(show2d).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('2d');
        expect(home3d.isOpen()).toBe(false);
        expect(pondClose).not.toHaveBeenCalled();
    });

    it('B and Escape go back to 2D through its own host, and store nothing', async () => {
        const { el, dialogs, home3d } = await render();
        const preference = TestBed.inject(HomeRendererPreferenceService);
        const setRenderer = vi.spyOn(preference, 'setRenderer');
        const close = vi.spyOn(home3d, 'close');
        const pondClose = vi.spyOn(TestBed.inject(PondOverlayService), 'close');

        dialogs.claims[0].cancel();
        expect(close).toHaveBeenCalledTimes(1);
        el.querySelector('.full-view')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        expect(close).toHaveBeenCalledTimes(2);
        expect(setRenderer).not.toHaveBeenCalled();
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');
        expect(home3d.isOpen()).toBe(false);
        expect(pondClose).not.toHaveBeenCalled();
    });

    it('Escape opens a shut Bag before it leaves, as the docked editor\'s B does (#4474 part 3)', async () => {
        const { fixture, home3d } = await render();
        const editor = TestBed.inject(HomeEditorStore);
        const close = vi.spyOn(home3d, 'close').mockResolvedValue();
        vi.spyOn(editor, 'open').mockReturnValue(true);
        const bagOpen = vi.spyOn(editor, 'bagOpen').mockReturnValue(false);
        const openBag = vi.spyOn(editor, 'openBag').mockImplementation(() => {
            bagOpen.mockReturnValue(true);
        });
        await fixture.componentInstance['back']();
        expect(openBag).toHaveBeenCalledTimes(1);
        expect(close).not.toHaveBeenCalled();
        await fixture.componentInstance['back']();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("the toggle's own key comes back to 2D too — but not from a prompt raised over it", async () => {
        const { el, home3d } = await render();
        const show2d = vi.spyOn(home3d, 'show2d');
        const viewKey = TestBed.inject(InputBindingsService).keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        try {
            outside.dispatchEvent(new KeyboardEvent('keydown', { key: viewKey, bubbles: true, cancelable: true }));
            expect(show2d).not.toHaveBeenCalled();
        } finally {
            outside.remove();
        }
        const event = new KeyboardEvent('keydown', { key: viewKey, bubbles: true, cancelable: true });
        el.querySelector('.full-view')!.dispatchEvent(event);
        expect(show2d).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
    });

    it('reports itself mounted, so close() waits for the view to go (and Phaser to wake)', async () => {
        const { fixture, home3d } = await render();
        let settled = false;
        void home3d.close().then(() => (settled = true));
        await Promise.resolve();
        expect(settled).toBe(false);
        fixture.destroy();
        await Promise.resolve();
        await Promise.resolve();
        expect(settled).toBe(true);
    });
    it('publishes the docked palette\'s inset for the view, from the same numbers the docked palette is drawn with', () => {
        // The view frames the room clear of the palette by measuring this
        // property; it never reads the editor. So the two have to agree:
        // the palette's width cap and right margin here are the editor's.
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        const editor = read('src/app/features/home/ui/home-editor/home-editor.component.ts');
        const overlay = read('src/app/features/home/ui/home-3d/home-3d-overlay.component.ts');
        const palette = /\.palette-frame \{[^}]*?right: calc\((\d+)px \+ env\(safe-area-inset-right, 0px\) \/ var\(--ui-scale, 1\)\);[^}]*?width: min\((\d+)px, calc\(var\(--ui-box-w, 1920px\) - (\d+)px\)\);/.exec(editor);
        expect(palette, 'the docked palette rule moved: re-derive --home3d-dock-inset').not.toBeNull();
        const [, right, cap, gutter] = palette!.map(Number);
        // Only while the Bag is open (#4474 part 3): shut, the header row
        // alone floats at the bottom right and the room frames full width.
        expect(overlay).toMatch(/\n\s*\.room \{[^}]*--home3d-dock-inset: 0px;/);
        expect(overlay).toContain('[class.bag-open]="editor.bagOpen()"');
        const inset = /\.room\.bag-open \{\s*--home3d-dock-inset: calc\(\s*\(min\((\d+)px, 100cqw \* var\(--ui-design-font-scale, 3\) - (\d+)px\) \+ (\d+)px\) \/ var\(--ui-design-font-scale, 3\)\s*\);/.exec(overlay);
        expect(inset, '--home3d-dock-inset is not where the view expects it').not.toBeNull();
        const [, insetCap, insetGutter, reach] = inset!.map(Number);
        expect(insetCap).toBe(cap);
        expect(insetGutter).toBe(gutter);
        // The palette's right margin, and as much again of a gap beside it.
        expect(reach).toBe(right * 2);
        // The design font scale the docked editor zooms by.
        expect(editor).toContain('zoom: calc(1 / var(--ui-design-font-scale, 3));');
        // …and a shut Bag's panel is content-sized, off the top, docked.
        expect(editor).toMatch(/:host\(\.docked\) \.palette-frame\.bag-shut \{[^}]*top: auto;/);
    });

    /**
     * The phone sheet (owner 2026-11-30, an iPhone 13 Pro held upright: the
     * decorate browser "should take up the bottom half of the screen").
     * The browser spec measures it at 390x844 (home-3d.spec.ts); these are
     * its rules, which hold at every phone width under the query.
     */
    describe('the decorate browser as a bottom sheet on a phone held upright', () => {
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        const overlay = read('src/app/features/home/ui/home-3d/home-3d-overlay.component.ts');
        const editor = read('src/app/features/home/ui/home-editor/home-editor.component.ts');
        /** The block of `source` under its `@media (max-width: …px)` that mentions `needle`. */
        const phoneBlock = (source: string, needle: string) => {
            const blocks = [...source.matchAll(/@media \(max-width: (\d+)px\) \{([\s\S]*?)\n {12}\}/g)];
            const block = blocks.find(match => match[2].includes(needle));
            expect(block, `no phone block holding ${needle}`).toBeDefined();
            return { width: Number(block![1]), css: block![2] };
        };

        it('is half the screen\'s height, full width, under the room, clear of the home indicator', () => {
            const { width, css } = phoneBlock(overlay, '.editor-dock');
            expect(width).toBe(VIEW_3D_PHONE_MAX_WIDTH_PX);
            // Half the SCREEN, not of the room under the bar: 100dvh through the surface's zoom.
            expect(css).toMatch(/\.room\.bag-open \.editor-dock \{[^}]*flex: 0 0 calc\(50dvh \* var\(--ui-dialog-zoom-inv, 1\)\);/);
            // Below the room in the column (relative, not laid over it), so the room frames in the top half.
            expect(css).toMatch(/\.room\.bag-open \.editor-dock \{[^}]*position: relative;[^}]*inset: auto;/);
            expect(css).toMatch(/\.room\.bag-open \{ --home3d-dock-inset: 0px; \}/);
            // Full width: no gutter, the whole box.
            expect(css).toMatch(/\.room\.bag-open \.editor-dock \{[^}]*--home3d-editor-gutter: 0px;[^}]*--home3d-editor-width: 100%;/);
            expect(editor).toMatch(/@media \(max-width: 600px\) \{\s*:host\(\.docked\) \.palette-frame \{[^}]*max-width: none;/);
            // The piece toolbar stays above it.
            expect(css).toMatch(/\.room\.bag-open > app-home-piece-toolbar \{\s*bottom: calc\(50dvh \* var\(--ui-dialog-zoom-inv, 1\)\);/);
            // The home indicator is the full view's: it pads its content to the safe area.
            expect(css).not.toContain('safe-area-inset');
            expect(editor).toMatch(/:host\(\.docked\) \.palette-frame \{[^}]*bottom: var\(--home3d-editor-gutter, 16px\);/);
        });

        it('its tiles, tabs and buttons are a finger\'s: 64 px tiles with 48 px pictures, 44 px tabs and buttons, 14 px names, nothing under 12 px', () => {
            // The sheets are named once (_finger-sheet.scss), for the editor
            // and its Bag alike: one block for the docked editor's two phone
            // shapes, held upright (the bottom sheet) and on its side (the
            // side sheet, below)…
            const sheets = read('src/app/features/home/ui/home-editor/_finger-sheet.scss');
            const bag = read('src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts');
            const both = /@media \(max-width: (\d+)px\), ([^{]+) \{\s*:host\(\.docked\) \{\s*@content;/.exec(sheets);
            expect(both, 'the docked editor takes the finger sizes in both phone shapes').not.toBeNull();
            expect(Number(both![1])).toBe(VIEW_3D_PHONE_MAX_WIDTH_PX);
            expect(both![2]).toBe(VIEW_3D_PHONE_SIDE_QUERY);
            // …and the 2D editor in its side sheet.
            expect(sheets).toMatch(new RegExp(`@media ${VIEW_3D_PHONE_SIDE_QUERY.replace(/[()]/g, m => `\\${m}`)} \\{\\s*:host\\(:not\\(\\.docked\\)\\) \\{\\s*@content;`));
            // Each component sizes its own part inside the mixin, and the Bag
            // carries the editor's docked class, so :host(.docked) is the
            // same copy in both.
            const part = (source: string, band: string) => {
                const at = source.indexOf(`@include finger.sheets('${band}') {`);
                expect(at, `no finger sizes for ${band}`).toBeGreaterThan(-1);
                return source.slice(at, source.indexOf('\n            }', at));
            };
            const css = part(editor, '.palette-frame.band-sheet') + part(bag, ':host(.band-sheet)');
            expect(bag).toContain("'[class.docked]': 'docked()'");
            expect(editor).toContain('[docked]="docked()"');
            // Real CSS px in the island are design px times --ui-scale, so each is divided by it.
            const px = (rule: string, prop: string) => {
                const match = new RegExp(`\\n\\s*${rule.replace(/[.()[\]]/g, m => `\\${m}`)} \\{[^}]*?${prop}: calc\\((\\d+)px / var\\(--ui-scale, 1\\)\\)`).exec(css);
                expect(match, `${rule} ${prop}`).not.toBeNull();
                return Number(match![1]);
            };
            expect(px('.row-button', 'min-height')).toBeGreaterThanOrEqual(64);
            expect(px('.row-button', 'font-size')).toBeGreaterThanOrEqual(14);
            expect(px('.thumb', 'width')).toBeGreaterThanOrEqual(48);
            expect(px('.thumb', 'height')).toBeGreaterThanOrEqual(48);
            expect(px('.header-row .lib-game-btn', 'min-height')).toBeGreaterThanOrEqual(44);
            expect(px('.header-row .lib-game-btn', 'min-width')).toBeGreaterThanOrEqual(44);
            expect(css).toMatch(/--pmd-tab-min-height: calc\(44px \/ var\(--ui-scale, 1\)\);/);
            for (const size of css.matchAll(/font-size: calc\((\d+)px \/ var\(--ui-scale, 1\)\)/g)) expect(Number(size[1])).toBeGreaterThanOrEqual(12);
            // The list keeps its own paging: no scrollbar is added to it (doc 29).
            expect(css).not.toMatch(/overflow(-y)?: (auto|scroll)/);
        });

        it('the 2D editor held upright is a band sheet under the canvas with the same finger sizes (ticket 5245)', () => {
            // Out of the design box into the band under the canvas, only for
            // the 2D copy on a portrait touch screen, never under the 3D view.
            expect(editor).toContain('<ng-template [appPmdBandSheet]="bandSheet()">');
            expect(editor).toMatch(/bandSheet = computed\(\s*\(\) => !this\.docked\(\) && this\.portraitTouch\(\) && !this\.home3d\.isOpen\(\),\s*\)/);
            // Screen space: --ui-scale is 1 there, so the finger sizes are real px.
            const sheet = /\.palette-frame\.band-sheet \{([^}]*)\}/.exec(editor);
            expect(sheet, 'the band sheet rule').not.toBeNull();
            expect(sheet![1]).toContain('--ui-scale: 1;');
            expect(sheet![1]).toContain('position: fixed;');
            // Under L / START / R, and inside the safe area.
            expect(sheet![1]).toContain('top: calc(100vw / var(--pmd-game-aspect, 1.78) + var(--pmd-touch-shoulder-h, 64px));');
            expect(sheet![1]).toContain('bottom: env(safe-area-inset-bottom, 0px);');
            // The same finger sizes, on the editor's part and on the Bag's.
            const bag = read('src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts');
            expect(editor).toContain("@include finger.sheets('.palette-frame.band-sheet') {");
            expect(editor).toContain('[bandSheet]="bandSheet()"');
            expect(bag).toContain("@include finger.sheets(':host(.band-sheet)') {");
            expect(bag).toContain("'[class.band-sheet]': 'bandSheet()'");
        });

        it('shut, the Bag is the sheet\'s peek, and the Bag button is the way back up', () => {
            const { css } = phoneBlock(overlay, '.editor-dock');
            expect(css).toMatch(/\.room:not\(\.bag-open\) \.editor-dock \{/);
            expect(editor).toContain('[attr.aria-expanded]="store.bagOpen()"');
        });
    });
    /**
     * The landscape pass (owner 2026-11-30, an iPhone 13 Pro held sideways:
     * "Landscape view is even more unusable"): on a phone on its side the
     * decorate browser is a SIDE sheet, about 40% of the width at the full
     * height, the bar its head. The browser spec measures it at 844x390 and
     * 844x300 with the notch on either side (camp-phone-layout.spec.ts).
     */
    describe('the decorate browser as a side sheet on a phone on its side', () => {
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        const overlay = read('src/app/features/home/ui/home-3d/home-3d-overlay.component.ts');
        const editor = read('src/app/features/home/ui/home-editor/home-editor.component.ts');
        const sideBlock = (source: string) => {
            const at = source.indexOf(`@media ${VIEW_3D_PHONE_SIDE_QUERY} {`);
            expect(at, 'no side-sheet block').toBeGreaterThan(-1);
            return source.slice(at, source.indexOf('\n            }', at));
        };

        it('is 40% of the surface at its full height, flush with the safe area', () => {
            const css = sideBlock(overlay);
            const share = `${VIEW_3D_PHONE_SIDE_SHARE * 100}%`;
            expect(css).toMatch(new RegExp(`\\.room\\.bag-open \\.editor-dock \\{[^}]*--home3d-editor-width: ${share};`));
            // The room frames in the rest, and the piece toolbar's box is the
            // rest: a percentage, never cqw, which WebKit resolves unzoomed.
            expect(css).toContain(`.room.bag-open { --home3d-dock-inset: ${share}; }`);
            expect(css).not.toContain('cqw');
            expect(css).toMatch(/\.room \.editor-dock \{[^}]*--home3d-editor-gutter: 0px;/);
            // Square on the screen's edge.
            const shape = sideBlock(editor);
            expect(shape).toMatch(/:host\(\.docked\) \.palette-frame \{[^}]*max-width: none;[^}]*border-top-right-radius: 0;/);
        });

        it('has no bar on either phone sheet: Done is the docked editor\'s, in its header row (owner 2026-12-01)', () => {
            const at = overlay.indexOf(`@media ${VIEW_3D_PHONE_WIDTH_QUERY}, ${VIEW_3D_PHONE_SIDE_QUERY} {`);
            expect(at, 'no phone block').toBeGreaterThan(-1);
            expect(overlay.slice(at, overlay.indexOf('\n            }', at))).toContain('.bar { display: none; }');
            expect(editor).toMatch(/@if \(docked\(\) && phoneShape\.sheet\(\)\) \{\s*<button type="button" libGameBtn class="action done"/);
        });

        it('is full screen where a sheet cannot hold its head, its tabs and two tiles (VIEW_3D_SHEET_FULL_QUERY)', () => {
            const at = overlay.indexOf(`@media ${VIEW_3D_SHEET_FULL_QUERY} {`);
            expect(at, 'no full-screen block').toBeGreaterThan(-1);
            const css = overlay.slice(at, overlay.indexOf('\n            }\n', at));
            expect(css).toMatch(/\.room\.bag-open \.editor-dock \{[^}]*position: absolute;[^}]*inset: 0;[^}]*z-index: 5;[^}]*--home3d-editor-gutter: 0px;[^}]*--home3d-editor-width: 100%;/);
            expect(css).toContain('.room.bag-open { --home3d-dock-inset: 0px; }');
            expect(editor).toContain(`@media ${VIEW_3D_SHEET_FULL_QUERY} {`);
        });

        it('sizes the docked island by percentages, never container units (the WebKit cut-off, 2026-12-01)', () => {
            const host = editor.slice(editor.indexOf(':host(.docked) {'), editor.indexOf('}', editor.indexOf(':host(.docked) {')));
            expect(host).toContain('--ui-box-w: 100%;');
            expect(host).toContain('--ui-box-h: 100%;');
            expect(editor).not.toMatch(/--ui-box-[wh]: \d+cq/);
            expect(editor).toMatch(/:host\(\.docked\) \.palette-frame \{[^}]*max-height: none;[^}]*--pmd-dialog-chrome-max: none;/);
        });

        it('the full view keeps every surface inside the safe area, through its zoom', () => {
            const view = read('src/app/shared/components/overlays/full-view/full-view.component.ts');
            for (const side of ['top', 'right', 'bottom', 'left']) {
                expect(view).toContain(`calc(env(safe-area-inset-${side}, 0px) * var(--ui-dialog-zoom-inv, 1))`);
            }
        });
    });
});
