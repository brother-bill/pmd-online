import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { campFrame, destroyCamp3dView, renderCamp3dView, type Camp3dViewRig } from '../../../../../testing/camp-3d-view-harness';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { tooltipText } from '../../../../../testing/tooltip-text';

/**
 * The camp's 3D view for a keyboard, a screen reader and a finger (ticket
 * #3303, B3D-10; WCAG 2.2 AA), in the English that ships:
 *
 * - the canvas is an `img` named by the camp, where the leader stands and
 *   the prompt, described by one line of keys, with `aria-keyshortcuts`;
 * - it is never in the tab order and the view never takes focus, so it
 *   traps nothing;
 * - the prompt and chat chips are visual twins, hidden from the tree;
 * - every camera gesture is a named button saying its key (2.5.7, 2.5.3).
 */

describe('Camp 3D view accessibility (ticket #3303, B3D-10)', () => {
    let rig: Camp3dViewRig | undefined;

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class {
            observe = vi.fn();
            disconnect = vi.fn();
        });
    });

    afterEach(() => {
        destroyCamp3dView(rig);
        rig = undefined;
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        localStorage.removeItem('pmd:input-bindings');
    });

    async function mounted(): Promise<Camp3dViewRig> {
        rig = await renderCamp3dView({ translation: enTranslation() });
        await rig.settle();
        return rig;
    }

    const canvasOf = (r: Camp3dViewRig) => r.el.querySelector('canvas')!;

    it('names the canvas by the camp, the leader\'s square and the current prompt — never the camera', async () => {
        const r = await mounted();
        const canvas = canvasOf(r);
        expect(canvas.getAttribute('role')).toBe('img');
        r.draw();
        // The leader stands at plot px (120, 136): square 8, 9 of 16 px.
        expect(canvas.getAttribute('aria-label')).toBe(
            'Forest Clearing in three dimensions, a preview. Leader at column 8, row 9. Current prompt: none.',
        );
        r.frame.set(campFrame({ prompt: { text: '[E] Craft', x: 150, y: 120, lift: 0.25 } }));
        r.draw();
        expect(canvas.getAttribute('aria-label')).toContain('Current prompt: [E] Craft.');
        // A camera turn changes nothing the name says.
        const named = canvas.getAttribute('aria-label');
        r.el.querySelector<HTMLButtonElement>('button[aria-label="Turn camera right"]')!.click();
        r.draw();
        expect(canvas.getAttribute('aria-label')).toBe(named);
    });

    it('describes its keys in one short line, from the bindings, and lists them in aria-keyshortcuts', async () => {
        const r = await mounted();
        const canvas = canvasOf(r);
        const describedBy = canvas.getAttribute('aria-describedby')!;
        const description = r.el.querySelector(`#${describedBy}`)!;
        expect(description.hasAttribute('hidden')).toBe(true);
        expect(description.textContent).toBe(
            'Walk with the arrow keys or W, A, S, D. Use E to interact, and Comma and Full stop to turn the camera.',
        );
        const shortcuts = canvas.getAttribute('aria-keyshortcuts')!.split(' ');
        for (const key of ['ArrowUp', 'W', 'E', ',', '.', '=', '-', 'C']) expect(shortcuts).toContain(key);
        // Nothing here leads to 2D.
        expect(shortcuts).not.toContain('J');
        // A remap re-labels both.
        r.bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { keys: ['['] });
        r.fixture.detectChanges();
        expect(canvas.getAttribute('aria-keyshortcuts')!.split(' ')).toContain('[');
        expect(canvas.getAttribute('aria-keyshortcuts')!.split(' ')).not.toContain(',');
        expect(r.el.querySelector(`#${describedBy}`)!.textContent).toContain('[ and Full stop to turn the camera');
    });

    it('is never in the tab order, and mounting it moves no focus', async () => {
        const before = document.createElement('button');
        document.body.append(before);
        before.focus();
        const r = await mounted();
        // Not focusable at all: the walk's keys are heard on the window.
        expect(canvasOf(r).hasAttribute('tabindex')).toBe(false);
        expect(canvasOf(r).tabIndex).toBe(-1);
        expect(document.activeElement).toBe(before);
        // The only things a Tab reaches are the camera's buttons.
        const tabbable = [...r.el.querySelectorAll<HTMLElement>('button, [tabindex]')].filter(el => el.tabIndex >= 0);
        expect(tabbable.every(el => el.tagName === 'BUTTON')).toBe(true);
        before.remove();
    });

    it('hides the prompt and chat chips from the tree: the canvas and the chat log already say them', async () => {
        const r = await mounted();
        r.frame.set(campFrame({ prompt: { text: '[E] Craft', x: 150, y: 120, lift: 0.25 }, chat: [{ speaker: 'self', text: 'hi' }] }));
        r.draw();
        const chips = [...r.el.querySelectorAll('.prompt-chip, .chat-chip')];
        expect(chips).toHaveLength(2);
        for (const chip of chips) expect(chip.getAttribute('aria-hidden')).toBe('true');
        expect(r.el.querySelector('[aria-live]')).toBeNull();
    });

    it('gives every camera gesture a named button that says its key', async () => {
        const r = await mounted();
        const group = r.el.querySelector('[role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('Camera');
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(button => [button.getAttribute('aria-label') ?? button.textContent?.trim(), button.getAttribute('aria-keyshortcuts')])).toEqual([
            ['Turn camera left', ','],
            ['Turn camera right', '.'],
            ['Zoom in', '='],
            ['Zoom out', '-'],
            ['Recenter camera', 'C'],
            ['[F] Decorate', 'F'],
            ['[M] Home music', 'M'],
        ]);
        for (const button of buttons) {
            expect(button.type).toBe('button');
            expect(button.hasAttribute('libgamebtn')).toBe(true);
        }
        // The icons are decoration; the name is the words, and an icon-only button's title says them too.
        const icons = [...group.querySelectorAll('app-hud-icon, lib-icon')];
        expect(icons).toHaveLength(buttons.length);
        for (const icon of icons) expect(icon.getAttribute('aria-hidden')).toBe('true');
        for (const button of buttons.filter(b => b.hasAttribute('aria-label'))) expect(tooltipText(button)).toBe(button.getAttribute('aria-label'));
    });

    it('a lost context takes no focus with it', async () => {
        const r = await mounted();
        r.scene().options.onContextLost();
        r.fixture.detectChanges();
        expect(r.lost).toHaveBeenCalledOnce();
        expect(r.el.contains(document.activeElement)).toBe(false);
    });
});
