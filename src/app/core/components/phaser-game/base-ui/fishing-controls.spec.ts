import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FishingOverlayComponent } from '../../../../shared/components/overlays/fishing/fishing-overlay.component';
import { Scenes } from '../../../../shared/enums/scenes';
import { DialogService } from '../../../services/dialog/dialog.service';
import {
    FishingService,
    type FishingCatchView,
    type FishingUiPhase,
} from '../../../services/fishing/fishing.service';
import { InputDeviceService } from '../../../services/input/input-device.service';
import { SceneService } from '../../../services/scene/scene.service';
import { AssetService } from '../../../services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { BaseUiOverlayComponent } from './base-ui-overlay.component';

/**
 * Split a stylesheet into its `@keyframes` blocks by brace matching — the
 * emitted CSS's whitespace is the compiler's business, not this spec's.
 */
function keyframeBlocks(css: string): { name: string; body: string }[] {
    const blocks: { name: string; body: string }[] = [];
    const rule = /@(?:-\w+-)?keyframes\s+([\w-]+)\s*\{/g;
    let match: RegExpExecArray | null;
    while ((match = rule.exec(css)) !== null) {
        let depth = 1;
        let index = rule.lastIndex;
        while (index < css.length && depth > 0) {
            if (css[index] === '{') depth++;
            else if (css[index] === '}') depth--;
            index++;
        }
        blocks.push({ name: match[1], body: css.slice(rule.lastIndex, index - 1) });
    }
    return blocks;
}

// Keep the real scene-switch template and fishing controls. Other scene
// overlays are irrelevant here and bring their own game/save dependencies.
describe('fishing controls in the southern district', () => {
    const phase = signal<FishingUiPhase>('idle');
    const lastCatch = signal<FishingCatchView | null>(null);
    const snapshot = signal({ progress: 0, tension: 0, pulling: false });
    const buttons = new Subject<{ action: string; type: string }>();
    const press = vi.fn();
    const end = vi.fn(() => phase.set('idle'));

    beforeEach(async () => {
        phase.set('bite');
        lastCatch.set(null);
        snapshot.set({ progress: 0, tension: 0, pulling: false });
        press.mockClear();
        end.mockClear();
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            disconnect() {}
        });
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getSceneChanges: () => new BehaviorSubject({ scene: { key: Scenes.DistrictSouth } }) } },
                { provide: FishingService, useValue: {
                    active: () => phase() !== 'idle', pondActive: () => phase() !== 'idle', phase,
                    snapshot: () => snapshot(),
                    rod: () => 'old', lastCatch: () => lastCatch(),
                    simpleReel: () => false, messages: () => [], press,
                    release: vi.fn(), end,
                    // Ends synchronously, like the real one, before it awaits.
                    leave: vi.fn(async () => end()),
                } },
                // The catch card's art resolution is CDN work; the card
                // itself must render from the view model alone.
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `/cdn/${path}` } },
                { provide: PortraitLoaderService, useValue: {
                    getTraitsForVariant: () => Promise.resolve({ variant: null }),
                    buildImageUrl: () => '',
                } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: InputDeviceService, useValue: {
                    choose: (keyboard: string) => keyboard,
                    binding: () => '',
                    shortcut: () => '',
                } },
                { provide: DialogService, useValue: {
                    hasOpenDialogs: () => false,
                    claimInput: () => () => undefined,
                } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                { provide: LibGamepadService, useValue: {
                    registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => buttons,
                } },
            ],
        });
        TestBed.overrideComponent(BaseUiOverlayComponent, {
            set: { imports: [CommonModule, FishingOverlayComponent], schemas: [NO_ERRORS_SCHEMA] },
        });
        // The overlay @defers the café's HUD, which makes its metadata async.
        await TestBed.compileComponents();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
    });

    it('renders the fishing controls where the pond actually lives and accepts the bite', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.fishing')).not.toBeNull();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        expect(press).toHaveBeenCalledOnce();
        expect(fixture.nativeElement.querySelector('.mode-label')?.textContent).toContain('story.fishing.ui.active');
    });

    it('leaves native Space activation available on the focused cancel button', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const leave = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
            .find(button => button.textContent?.includes('story.fishing.ui.leave'))!;
        leave.focus();
        const key = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        leave.dispatchEvent(key);
        expect(document.activeElement).toBe(leave);
        expect(key.defaultPrevented).toBe(false);
        const keyup = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
        leave.dispatchEvent(keyup);
        expect(keyup.defaultPrevented).toBe(false);
        expect(press).not.toHaveBeenCalled();
    });

    // ─── The drawn pond (doc 27 §4.4, rebuilt 2026-09-20) ───

    it('draws the pond scene and tags it with the live phase', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const stage = fixture.nativeElement.querySelector('.pond-stage') as HTMLElement;
        expect(stage).not.toBeNull();
        expect(stage.getAttribute('data-phase')).toBe('bite');
        // Decorative: every word it draws is also in the log's live region.
        expect(stage.getAttribute('aria-hidden')).toBe('true');
        expect(stage.querySelector('svg.tackle .rod-shaft')).not.toBeNull();
        expect(stage.querySelector('.bobber')).not.toBeNull();
        // The bite pops the "!", throws the water and puts something on
        // the hook. The splash and the fast rings are gated in the TEMPLATE
        // rather than by a `[data-phase]` selector — that is what keeps this
        // component inside the 12 kB component-style budget, so the gate is
        // asserted here rather than left to the stylesheet.
        expect(stage.querySelector('.exclaim')).not.toBeNull();
        expect(stage.querySelector('.fish-shadow')).not.toBeNull();
        expect(stage.querySelector('.splash')).not.toBeNull();
        expect(stage.querySelector('.ripples')?.classList).toContain('burst');
    });

    it('has no fish silhouette before anything has bitten', () => {
        phase.set('wait');
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.fish-shadow')).toBeNull();
        expect(fixture.nativeElement.querySelector('.exclaim')).toBeNull();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
        expect(fixture.nativeElement.querySelector('.ripples')?.classList).not.toContain('burst');
    });

    it('straightens the line and bends the rod as tension rises', () => {
        phase.set('reel');
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const line = () => fixture.nativeElement.querySelector('path.line') as SVGPathElement;
        const rod = () => fixture.nativeElement.querySelector('g.rod') as SVGGElement;
        const slackD = line().getAttribute('d')!;
        expect(rod().getAttribute('transform')).toContain('rotate(0.00');

        snapshot.set({ progress: 0.4, tension: 0.9, pulling: true });
        fixture.detectChanges();
        expect(line().getAttribute('d')).not.toBe(slackD);
        expect(line().classList).toContain('taut');
        // A bend is a NEGATIVE rotation about the butt — the tip dips toward
        // the water. Zero would mean tension is not reaching the drawing.
        const angle = Number(rod().getAttribute('transform')!.match(/rotate\((-?[\d.]+)/)![1]);
        expect(angle).toBeLessThan(-5);
    });

    it('reads the reel out in words and numbers, never in colour alone', () => {
        phase.set('reel');
        snapshot.set({ progress: 0.42, tension: 0.81, pulling: true });
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const text = fixture.nativeElement.textContent as string;
        expect(text).toContain('42%');
        expect(text).toContain('81%');
        expect(text).toContain('story.fishing.ui.release');
        // The break band is a hatch element and the strained gauge changes
        // its FILL PATTERN, so both survive a greyscale screen (1.4.1).
        expect(fixture.nativeElement.querySelector('.bar .danger')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('.gauge.strain')).not.toBeNull();
    });

    it('shows the catch on a card with its name, size, rarity and shiny mark', () => {
        phase.set('landed');
        lastCatch.set({
            kind: 'pokemon',
            label: 'Feebas',
            species: 'Feebas',
            shiny: true,
            sizeCm: 61,
            tier: 'rare',
        });
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const card = fixture.nativeElement.querySelector('.catch-card') as HTMLElement;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('Feebas');
        expect(card.textContent).toContain('story.fishing.ui.sizeCm');
        expect(card.textContent).toContain('story.fishing.ui.tier.rare');
        // Shiny is a WORD as well as a glow.
        expect(card.textContent).toContain('story.fishing.ui.shinyBadge');
        // No portrait resolved (the double declines) — the frame still draws.
        expect(card.querySelector('.catch-img')).toBeNull();
    });

    it('falls back to a drawn glyph for junk the CDN has no art for', () => {
        phase.set('landed');
        lastCatch.set({ kind: 'junk', junkKind: 'lines', label: 'A lost line' });
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const art = fixture.nativeElement.querySelector('.catch-art') as HTMLElement;
        expect(art.getAttribute('data-junk')).toBe('lines');
        expect(art.querySelector('.catch-fallback')?.textContent?.trim()).toBe('∿');
    });

    it('keeps the log a scrolling transcript, not a cursor list (doc 29 §8)', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const log = fixture.nativeElement.querySelector('.log') as HTMLElement;
        expect(log.getAttribute('role')).toBe('log');
        expect(log.getAttribute('aria-live')).toBe('polite');
        expect(log.hasAttribute('data-pmd-arrow-owner')).toBe(false);
        expect(log.querySelector('[role="grid"], [role="option"]')).toBeNull();
    });

    it('routes every keyframe offset through --ui-motion-shift (WCAG 2.3.3)', () => {
        const fixture = TestBed.createComponent(BaseUiOverlayComponent);
        fixture.detectChanges();
        const css = Array.from(document.querySelectorAll('style'))
            .map(node => node.textContent ?? '')
            .find(text => text.includes('.pond-stage'));
        expect(css).toBeDefined();
        // Every @keyframes block that moves something routes its travel
        // through the motion token, so `--ui-motion-shift: 0` collapses it
        // to its resting transform. A new animation that forgets the token
        // fails here rather than in a playtest by somebody who asked their
        // OS for less movement.
        const blocks = keyframeBlocks(css!);
        expect(blocks.length).toBeGreaterThan(8);
        const offenders = blocks
            .filter(block => block.body.includes('transform:'))
            .filter(block => !block.body.includes('--ui-motion-shift'))
            .map(block => block.name);
        expect(offenders).toEqual([]);
    });

    for (const state of ['starting', 'wait', 'bite', 'reel', 'landed', 'missed', 'escaped'] as const) {
        for (const input of ['Escape', 'B', 'button'] as const) {
            it(`can leave ${state} using ${input}`, () => {
                phase.set(state);
                const fixture = TestBed.createComponent(BaseUiOverlayComponent);
                fixture.detectChanges();
                if (input === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                else if (input === 'B') buttons.next({ action: 'fishing.leave', type: 'down' });
                else {
                    const leave = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
                        .find(button => button.textContent?.includes('story.fishing.ui.leave'));
                    expect(leave).toBeDefined();
                    leave!.click();
                }
                fixture.detectChanges();
                expect(end).toHaveBeenCalledOnce();
                expect(fixture.nativeElement.querySelector('.fishing')).toBeNull();
            });
        }
    }
});
