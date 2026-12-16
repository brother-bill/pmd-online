import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../../testing/en-pack';
import { BattleSfxService } from '../../../../../core/services/battle-sfx/battle-sfx.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { fakeSpriteResponse } from '../../../../dungeon/lib/dungeon-player/sprite-still.testing';
import {
    EVOLUTION_SCENE_SOUNDS,
    EvolutionSceneDialogComponent,
    type EvolutionSceneData,
} from './evolution-scene-dialog.component';

const DATA: EvolutionSceneData = {
    from: { species: 'Bulbasaur', variant: { shiny: true } },
    to: { species: 'Ivysaur', variant: { shiny: true } },
};

/**
 * The scene's own clock, driven by fake timers: completion, every way to
 * skip, the presses it must NOT take, reduced motion, and the skip hint.
 * The sprites come from a pretend CDN behind `fetch`
 * (`sprite-still.testing.ts`); the sounds are spies.
 */
describe('EvolutionSceneDialogComponent', () => {
    let fixture: ComponentFixture<EvolutionSceneDialogComponent>;
    let close: ReturnType<typeof vi.fn>;
    let sfx: { play: ReturnType<typeof vi.fn>; playAsset: ReturnType<typeof vi.fn> };

    function host(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }
    function phase(): string | null {
        return host().getAttribute('data-evolution-phase');
    }
    function line(): string {
        return host().querySelector('.line')?.textContent?.trim() ?? '';
    }
    function button(): HTMLButtonElement {
        return host().querySelector<HTMLButtonElement>('[data-evolution-advance]')!;
    }
    async function wait(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
        fixture.detectChanges();
    }
    function key(name: string): void {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true }));
    }

    async function open(reduced = false, data: EvolutionSceneData = DATA): Promise<void> {
        close = vi.fn();
        sfx = { play: vi.fn(async () => undefined), playAsset: vi.fn(async () => undefined) };
        TestBed.configureTestingModule({
            imports: [EvolutionSceneDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close } },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: BattleSfxService, useValue: sfx },
                { provide: UiSettingsService, useValue: { reduceMotion: signal(reduced) } },
            ],
        });
        fixture = TestBed.createComponent(EvolutionSceneDialogComponent);
        fixture.detectChanges();
        // The stills load (two fetches each) before the clock starts.
        await wait(0);
        await wait(0);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('fetch', vi.fn(fakeSpriteResponse));
    });

    afterEach(() => {
        fixture?.destroy();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('plays intro, glow, pulse, burst and reveal in about five seconds, then waits for Continue', async () => {
        await open();
        expect(phase()).toBe('intro');
        expect(line()).toBe('What? Bulbasaur is evolving!');
        expect(button().textContent).toContain('Skip');
        // Both forms are drawn from their own sheets, in the coat they wear.
        const sprites = [...host().querySelectorAll<HTMLElement>('.sprite')].map(el => el.style.backgroundImage);
        expect(sprites[0]).toContain('sprites/0001/0000_0001/Idle-Anim.png');
        expect(sprites[1]).toContain('sprites/0002/0000_0001/Walk-Anim.png');

        await wait(BALANCE.evolutionScene.introMs);
        expect(phase()).toBe('glow');
        expect(host().querySelector('.form.from.white.shown')).not.toBeNull();
        expect(sfx.play).toHaveBeenCalledWith(EVOLUTION_SCENE_SOUNDS.start.key);

        await wait(BALANCE.evolutionScene.glowMs);
        expect(phase()).toBe('pulse');
        const seen = new Set<string>();
        for (let t = 0; t < BALANCE.evolutionScene.pulseMs - 20; t += 20) {
            seen.add(host().querySelector('.form.shown')!.classList.contains('to') ? 'to' : 'from');
            expect(host().querySelectorAll('.form.white')).toHaveLength(2);
            await wait(20);
        }
        expect([...seen].sort()).toEqual(['from', 'to']);

        await wait(20);
        expect(phase()).toBe('burst');
        expect(host().querySelector('.burst')).not.toBeNull();
        expect(host().querySelector('.form.to.shown')).not.toBeNull();

        await wait(BALANCE.evolutionScene.burstMs);
        expect(phase()).toBe('reveal');
        expect(host().querySelector('.form.white')).toBeNull();
        expect(host().querySelectorAll('.sparkle').length).toBeGreaterThan(0);
        expect(sfx.playAsset).toHaveBeenCalledWith(
            EVOLUTION_SCENE_SOUNDS.jingle.key,
            EVOLUTION_SCENE_SOUNDS.jingle.path,
            { volume: EVOLUTION_SCENE_SOUNDS.jingle.volume },
        );

        await wait(BALANCE.evolutionScene.revealMs);
        expect(phase()).toBe('done');
        expect(line()).toBe('Congratulations! Bulbasaur evolved into Ivysaur!');
        expect(button().textContent).toContain('Continue');
        expect(close).not.toHaveBeenCalled();

        // Done waits for the player, however long they take.
        await wait(10_000);
        expect(close).not.toHaveBeenCalled();
        key('Enter');
        expect(close).toHaveBeenCalledWith('watched');
        expect(sfx.playAsset).toHaveBeenCalledTimes(1);
    });

    // #6651: a Lycanroc taking the form of the hour at the Spring.
    it("words a change of form as one, and an evolution by default", async () => {
        await open(false, {
            from: { species: 'Lycanroc' },
            to: { species: 'Lycanroc-Midnight' },
            kind: 'form',
        });
        expect(line()).toBe('Lycanroc is changing form!');
        await wait(BALANCE.confirmGraceMs + 50);
        key('Enter');
        fixture.detectChanges();
        expect(line()).toBe('Lycanroc changed into Lycanroc-Midnight!');
        fixture.destroy();
        TestBed.resetTestingModule();

        await open(false, { ...DATA, kind: 'evolution' });
        expect(line()).toBe('What? Bulbasaur is evolving!');
    });

    it('skips to the last line on Enter, and the next press closes it only after the grace', async () => {
        await open();
        await wait(BALANCE.confirmGraceMs + 50);
        key('Enter');
        fixture.detectChanges();
        expect(phase()).toBe('done');
        expect(line()).toBe('Congratulations! Bulbasaur evolved into Ivysaur!');
        // Skipped during the intro: no glow sound, and the jingle still lands.
        expect(sfx.play).not.toHaveBeenCalled();
        expect(sfx.playAsset).toHaveBeenCalledTimes(1);

        // A mash straight after the skip is not a Continue…
        key('Enter');
        expect(close).not.toHaveBeenCalled();
        // …and nothing left on the old clock fires.
        await wait(6_000);
        expect(phase()).toBe('done');
        expect(host().querySelector('.sparkle')).toBeNull();

        key('Enter');
        expect(close).toHaveBeenCalledWith('skipped');
    });

    it('hides the stage while the sprites load, and a skip in that wait still stands the new form up', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
        await open();
        const stage = () => host().querySelector('.stage')!;
        expect(stage().classList).not.toContain('ready');

        await wait(BALANCE.confirmGraceMs);
        key('Enter');
        fixture.detectChanges();
        expect(phase()).toBe('done');
        expect(stage().classList).toContain('ready');
        expect(host().querySelector('.form.to.shown')).not.toBeNull();
    });

    it.each([
        ['Space', () => key(' ')],
        ['Escape', () => key('Escape')],
        ['a pad button (B)', () => {
            const pad = TestBed.inject(LibGamepadService);
            pad.setVirtualButton(LibGamepadButton.B, true);
            pad.setVirtualButton(LibGamepadButton.B, false);
        }],
        ['a tap anywhere', () => document.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
        ['a click on Skip', () => button().click()],
    ])('skips on %s', async (_name, press) => {
        await open();
        await wait(BALANCE.evolutionScene.introMs + BALANCE.evolutionScene.glowMs + 300);
        expect(phase()).toBe('pulse');
        press();
        fixture.detectChanges();
        expect(phase()).toBe('done');
        await wait(BALANCE.confirmGraceMs);
        press();
        expect(close).toHaveBeenCalledWith('skipped');
    });

    it('does not take the press that chose the evolution, nor keys that are not confirm or cancel', async () => {
        // Enter is held from the spring's button as the scene opens: its repeats are not a press.
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await open();
        for (let i = 0; i < 5; i++) {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true }));
        }
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
        // A fresh press inside the grace window is aimed at what came before.
        key('Enter');
        await wait(BALANCE.confirmGraceMs);
        key('Tab');
        key('ArrowDown');
        key('w');
        fixture.detectChanges();
        expect(phase()).toBe('intro');
        expect(line()).toBe('What? Bulbasaur is evolving!');
        expect(close).not.toHaveBeenCalled();
    });

    it('cross-fades under reduced motion: no glow, pulse, burst or sparkles; the jingle still plays', async () => {
        await open(true);
        expect(host().classList).toContain('reduced');
        const phases: string[] = [];
        for (let t = 0; t <= 2_000; t += 50) {
            const now = phase()!;
            if (phases[phases.length - 1] !== now) phases.push(now);
            expect(host().querySelector('.form.white, .burst, .sparkle')).toBeNull();
            await wait(50);
        }
        expect(phases).toEqual(['intro', 'fade', 'done']);
        expect(sfx.play).not.toHaveBeenCalled();
        expect(sfx.playAsset).toHaveBeenCalledTimes(1);
        expect(line()).toBe('Congratulations! Bulbasaur evolved into Ivysaur!');
        key('Escape');
        expect(close).toHaveBeenCalledWith('watched');
    });

    it("shows the skip hint for the last-used device only: Enter's cap, the pad's A, or words on touch", async () => {
        await open();
        const device = TestBed.inject(InputDeviceService);
        const glyph = () => host().querySelector<HTMLElement>('lib-game-glyph')!;

        device.use('keyboard');
        fixture.detectChanges();
        expect(glyph().getAttribute('data-kind')).toBe('key');
        expect(glyph().textContent?.trim()).toBe('Enter');
        expect(button().textContent?.trim()).toMatch(/Skip$/);

        device.use('gamepad');
        fixture.detectChanges();
        // The bottom face button, as the pad in hand prints it (no pad is
        // connected in jsdom, so here it is the unknown pad's diamond).
        expect(glyph().getAttribute('data-kind')).toBe('face');
        expect(glyph().getAttribute('data-face')).toBe('south');
        expect(glyph().hidden).toBe(false);

        device.use('touch');
        fixture.detectChanges();
        expect(glyph().hidden).toBe(true);
        expect(glyph().hasAttribute('data-kind')).toBe(false);
        expect(button().textContent?.trim()).toBe('Tap to skip');
        expect(button().getAttribute('aria-keyshortcuts')).toBe('Enter Space Escape');
    });
});
