import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { Home3dOverlayComponent } from './home-3d-overlay.component';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from '../../services/home-renderer-preference.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS } from '../../services/view-3d-fallback';
import { PondOverlayService } from '../../../fishing/services/pond-overlay.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';
import { enText } from '../../../../../testing/en-pack';
import { ManualTimer } from '../../../../../testing/fakes/manual-timer';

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

async function render(deadlineMs = 60_000) {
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
        ],
    }).compileComponents();
    const home3d = TestBed.inject(Home3dOverlayService);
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

    it('is a modal dialog named for the home, with "2D view" on the bar — not a CDK pane', async () => {
        const { el } = await render();
        const root = el.querySelector<HTMLElement>('.home3d .full-view')!;
        expect(root.getAttribute('role')).toBe('dialog');
        expect(root.getAttribute('aria-modal')).toBe('true');
        expect(el.querySelector(`#${root.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(
            enText('story.home.view3d.title'),
        );
        // Described by the intro, which is off screen since 2026-10-07 (the
        // bar is the title and "2D view"; owner playtest: less on screen).
        const intro = el.querySelector<HTMLElement>(`#${root.getAttribute('aria-describedby')}`)!;
        expect(intro.textContent?.trim()).toBe(enText('story.home.view3d.intro'));
        expect(intro.hidden).toBe(true);
        const buttons = [...el.querySelectorAll<HTMLButtonElement>('.bar button')];
        expect(buttons).toHaveLength(1);
        expect(buttons[0].type).toBe('button');
        // The glyph is hidden from the name, so the name is the words.
        expect(buttons[0].querySelector('.glyph')?.getAttribute('aria-hidden')).toBe('true');
        expect(buttons[0].textContent).toContain(enText('story.home.view3d.to-2d'));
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

    it('"2D view" goes back to 2D through its own host, and remembers 2D', async () => {
        const { el, home3d } = await render();
        const show2d = vi.spyOn(home3d, 'show2d');
        const pondClose = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
        expect(localStorage.getItem(HOME_RENDERER_STORAGE_KEY)).toBe('3d');

        el.querySelector<HTMLButtonElement>('.bar .to-2d')!.click();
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
        const palette = /\.palette-frame \{[^}]*?right: (\d+)px;[^}]*?width: min\((\d+)px, calc\(var\(--ui-box-w, 1920px\) - (\d+)px\)\);/.exec(editor);
        expect(palette, 'the docked palette rule moved: re-derive --home3d-dock-inset').not.toBeNull();
        const [, right, cap, gutter] = palette!.map(Number);
        const inset = /--home3d-dock-inset: calc\(\s*\(min\((\d+)px, 100cqw \* var\(--ui-design-font-scale, 3\) - (\d+)px\) \+ (\d+)px\) \/ var\(--ui-design-font-scale, 3\)\s*\);/.exec(overlay);
        expect(inset, '--home3d-dock-inset is not where the view expects it').not.toBeNull();
        const [, insetCap, insetGutter, reach] = inset!.map(Number);
        expect(insetCap).toBe(cap);
        expect(insetGutter).toBe(gutter);
        // The palette's right margin, and as much again of a gap beside it.
        expect(reach).toBe(right * 2);
        // The design font scale the docked editor zooms by.
        expect(editor).toContain('zoom: calc(1 / var(--ui-design-font-scale, 3));');
    });
});
