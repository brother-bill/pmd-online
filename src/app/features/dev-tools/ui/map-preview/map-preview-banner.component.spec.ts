import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    MAP_PREVIEW_STEP_GROUPS,
    mapPreviewEntry,
    mapPreviewPosition,
    mapPreviewStep,
    previewableInGroup,
} from '../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewGroup } from '../../../../shared/config/maps/map-preview-registry';
import { DebugToolsService } from '../../services/debug-tools.service';
import { MapPreviewService } from '../../services/map-preview.service';
import { MapBrowserDialogComponent } from '../dialog/map-browser-dialog/map-browser-dialog.component';
import { MapPreviewBannerComponent } from './map-preview-banner.component';

/**
 * The map preview's banner as a stepper (owner playtest 2026-11-21: "should
 * be easier to travel to next/previous base camps … its annoying opening up
 * the map browser and finding my spot in the list repeatedly"): the map's
 * name and place in its group, Previous / Next and the bracket keys, a
 * category switcher, the browser, and Return to where you were. The scene
 * work under each press is `map-preview.service.spec.ts`'s.
 */

const CAMPS = previewableInGroup('camps');

function mount(opts: { at?: string | null; dialogsOpen?: boolean; hubOpen?: boolean } = {}) {
    const entryId = signal<string | null>(opts.at === undefined ? CAMPS[3].id : opts.at);
    const preview = {
        active: computed(() => entryId() !== null),
        entry: computed(() => {
            const id = entryId();
            return id === null ? null : (mapPreviewEntry(id) ?? null);
        }),
        position: computed(() => {
            const id = entryId();
            return id === null ? null : mapPreviewPosition(id);
        }),
        step: vi.fn(async (delta: -1 | 1) => {
            const next = mapPreviewStep(entryId()!, delta);
            if (next) entryId.set(next.id);
            return null;
        }),
        switchGroup: vi.fn(async (group: MapPreviewGroup) => {
            entryId.set(previewableInGroup(group)[0].id);
            return null;
        }),
        returnFromPreview: vi.fn(async () => {
            entryId.set(null);
            return true;
        }),
    };
    const dialogs = { hasOpenDialogs: () => opts.dialogsOpen ?? false, open: vi.fn() };
    TestBed.configureTestingModule({
        imports: [MapPreviewBannerComponent],
        providers: [
            { provide: MapPreviewService, useValue: preview },
            { provide: DialogService, useValue: dialogs },
            { provide: DebugToolsService, useValue: { hubOpen: () => opts.hubOpen ?? false } },
            { provide: InputDeviceService, useValue: { device: signal('keyboard'), padGlyph: () => 'L3' } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() },
            },
            { provide: TranslationService, useValue: keyEchoTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(MapPreviewBannerComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, byId, preview, dialogs, entryId, settle };
}

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

describe('the map preview banner: the stepper', () => {
    it('is not there outside a preview', () => {
        expect(mount({ at: null }).byId('map-preview-banner')).toBeNull();
    });

    it("names the map and where it stands in its group, and the neighbours' names on Previous / Next", () => {
        const { byId } = mount();
        expect(byId('map-preview-where')?.textContent).toContain(CAMPS[3].name);
        expect(byId('map-preview-position')?.textContent?.trim()).toBe(
            `devTools.mapPreview.position ${JSON.stringify({ group: 'devTools.mapBrowser.group.camps', index: 4, count: CAMPS.length })}`,
        );
        expect(CAMPS).toHaveLength(7);
        expect(byId('map-preview-previous')?.getAttribute('aria-label')).toContain(CAMPS[2].name);
        expect(byId('map-preview-next')?.getAttribute('aria-label')).toContain(CAMPS[4].name);
        expect(byId('map-preview-previous')?.getAttribute('aria-keyshortcuts')).toBe('[');
        expect(byId('map-preview-next')?.getAttribute('aria-keyshortcuts')).toBe(']');
    });

    it('steps with its buttons, the name following', async () => {
        const { byId, preview, settle } = mount();
        byId('map-preview-next')!.click();
        await settle();
        expect(preview.step).toHaveBeenLastCalledWith(1);
        expect(byId('map-preview-where')?.textContent).toContain(CAMPS[4].name);
        byId('map-preview-previous')!.click();
        await settle();
        expect(preview.step).toHaveBeenLastCalledWith(-1);
        expect(byId('map-preview-where')?.textContent).toContain(CAMPS[3].name);
    });

    it('steps with [ and ], and not on a repeat, a modifier, in a text field, over a dialog or the hub', () => {
        const { preview } = mount();
        expect(press(']').defaultPrevented).toBe(true);
        expect(preview.step).toHaveBeenLastCalledWith(1);
        press('[');
        expect(preview.step).toHaveBeenLastCalledWith(-1);
        expect(preview.step).toHaveBeenCalledTimes(2);

        press(']', { repeat: true });
        press(']', { ctrlKey: true });
        const field = document.body.appendChild(document.createElement('input'));
        press(']', {}, field);
        field.remove();
        expect(preview.step).toHaveBeenCalledTimes(2);

        TestBed.resetTestingModule();
        const overDialog = mount({ dialogsOpen: true });
        press(']');
        expect(overDialog.preview.step).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
        const overHub = mount({ hubOpen: true });
        press(']');
        expect(overHub.preview.step).not.toHaveBeenCalled();
    });

    it('hides Previous / Next for a group of one', () => {
        const single = MAP_PREVIEW_STEP_GROUPS.find(group => previewableInGroup(group).length === 1);
        if (!single) return; // every group has company today
        const { byId } = mount({ at: previewableInGroup(single)[0].id });
        expect(byId('map-preview-previous')).toBeNull();
        expect(byId('map-preview-next')).toBeNull();
    });
});

describe('the map preview banner: category, browser and Return', () => {
    it('folds out every group with a map to show, the current one pressed, and switches', async () => {
        const { byId, el, preview, fixture, settle } = mount();
        const toggle = byId('map-preview-category')!;
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(byId('map-preview-categories')!.hidden).toBe(true);
        toggle.click();
        fixture.detectChanges();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(byId('map-preview-categories')!.hidden).toBe(false);
        const chips = [...el.querySelectorAll<HTMLButtonElement>('[data-testid^="map-preview-category-"]')];
        expect(chips.map(chip => chip.dataset['testid'])).toEqual(MAP_PREVIEW_STEP_GROUPS.map(g => `map-preview-category-${g}`));
        expect(byId('map-preview-category-camps')!.getAttribute('aria-pressed')).toBe('true');
        expect(byId('map-preview-category-friend')!.getAttribute('aria-pressed')).toBe('false');

        byId('map-preview-category-friend')!.click();
        await settle();
        expect(preview.switchGroup).toHaveBeenCalledWith('friend');
        expect(byId('map-preview-categories')!.hidden).toBe(true);
        expect(byId('map-preview-where')?.textContent).toContain(previewableInGroup('friend')[0].name);
    });

    it('opens the browser, and Return to where you were ends the preview', async () => {
        const { byId, dialogs, preview, settle } = mount();
        byId('map-preview-browse')!.click();
        expect(dialogs.open).toHaveBeenCalledWith(MapBrowserDialogComponent);
        expect(byId('map-preview-return')!.textContent?.trim()).toBe('devTools.mapPreview.return');
        byId('map-preview-return')!.click();
        await settle();
        expect(preview.returnFromPreview).toHaveBeenCalled();
        expect(byId('map-preview-banner')).toBeNull();
    });

    it('builds every control from the ngx-ui button', () => {
        const { el } = mount();
        const buttons = [...el.querySelectorAll('button')];
        expect(buttons.length).toBeGreaterThan(4);
        for (const button of buttons) expect(button.classList.contains('lib-game-btn'), button.outerHTML).toBe(true);
    });
});
