import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { pressActivationKey } from '@singularity/ngx-ui';
import { BALANCE } from '../../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { PlantingTimelapseComponent } from './planting-timelapse.component';

/** Keys come back as themselves, with their params, so a caption names its hours. */
const translation = {
    instant: (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key),
};

describe('PlantingTimelapseComponent', () => {
    let sheet: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        sheet = vi.fn(() => null);
        await TestBed.configureTestingModule({
            imports: [PlantingTimelapseComponent],
            providers: [
                { provide: TranslationService, useValue: translation },
                { provide: ParticleLoaderService, useValue: { sheet } },
            ],
        }).compileComponents();
    });

    afterEach(() => {
        vi.useRealTimers();
        setReducedMotionOverride(undefined);
        TestBed.resetTestingModule();
    });

    function render() {
        const fixture = TestBed.createComponent(PlantingTimelapseComponent);
        fixture.detectChanges();
        return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    const caption = (el: HTMLElement) => el.querySelector('.stage .caption')!.textContent!.trim();
    const pause = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.pause')!;

    it('shows one frame at a time, captioned with its stage and hours, and loops all five', () => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        const { fixture, el } = render();
        const seen: string[] = [];
        for (let step = 0; step < 6; step++) {
            expect(el.querySelectorAll('.art')).toHaveLength(1);
            seen.push(caption(el));
            vi.advanceTimersByTime(BALANCE.gardenGuideFrameMs);
            fixture.detectChanges();
        }
        expect(seen).toEqual([
            'story.home.garden.guide.frame.seed.caption {"hours":"0"}',
            'story.home.garden.guide.frame.sprout.caption {"hours":"8"}',
            'story.home.garden.guide.frame.bud.caption {"hours":"16"}',
            'story.home.garden.guide.frame.bloom.caption {"hours":"24"}',
            'story.home.garden.guide.frame.watered.caption {"hours":"6"}',
            'story.home.garden.guide.frame.seed.caption {"hours":"0"}',
        ]);
        // The loop is longer than WCAG 2.2.2's five seconds, which is why it pauses.
        expect(5 * BALANCE.gardenGuideFrameMs).toBeGreaterThan(5000);
    });

    it('names every frame with its own description, as an image', () => {
        setReducedMotionOverride(false);
        const { el } = render();
        const art = el.querySelector('.art')!;
        expect(art.getAttribute('role')).toBe('img');
        expect(art.getAttribute('aria-label')).toBe('story.home.garden.guide.frame.seed.description {"hours":"0"}');
        expect(el.querySelector('figure')!.getAttribute('aria-label')).toBe('story.home.garden.guide.timelapse.label');
    });

    it('draws a frame from the stage strips: the base frame, and tinted petals only once there are petals', () => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        const { fixture, el } = render();
        const base = el.querySelector<HTMLElement>('.layer.base')!;
        expect(base.style.backgroundImage).toContain('objects/');
        expect(base.style.backgroundPositionX).toBe('0%');
        expect(el.querySelector('.layer.petals')).toBeNull();
        for (let step = 0; step < 4; step++) vi.advanceTimersByTime(BALANCE.gardenGuideFrameMs);
        fixture.detectChanges();
        // The watered frame: the bloom's strip frame, dark soil and a sparkle.
        const petals = el.querySelector<HTMLElement>('.layer.petals')!;
        expect(petals.style.backgroundPositionX).toBe('75%');
        expect(petals.style.backgroundColor).not.toBe('');
        expect(el.querySelector('.art.watered .soil')).not.toBeNull();
        // No particle manifest here: the drawn star stands in for the glint.
        expect(el.querySelector('.art.watered .star')).not.toBeNull();
    });

    it("glints with the plot's watered sheet, frame 0, when the particle manifest has it", () => {
        // The plot's watered bed sparkles with `WATERING.sparkleParticle` (#1727).
        sheet.mockReturnValue({ image: 'Screen_Sparkle_RSE.None.png', frames_per_row: 4, rows: 1 });
        setReducedMotionOverride(true);
        const { el } = render();
        const glint = el.querySelector<HTMLElement>('.art.watered .glint')!;
        expect(sheet).toHaveBeenCalledWith('Screen_Sparkle_RSE');
        expect(glint.style.backgroundImage).toContain('particle/Screen_Sparkle_RSE.None.png');
        expect(glint.style.backgroundSize).toBe('400% 100%');
    });

    it('pauses on its Pause button (aria-pressed), and plays on again', () => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        const { fixture, el } = render();
        expect(pause(el).getAttribute('aria-pressed')).toBe('false');
        pause(el).click();
        fixture.detectChanges();
        expect(pause(el).getAttribute('aria-pressed')).toBe('true');
        vi.advanceTimersByTime(BALANCE.gardenGuideFrameMs * 3);
        fixture.detectChanges();
        expect(caption(el)).toContain('frame.seed.caption');
        pause(el).click();
        fixture.detectChanges();
        vi.advanceTimersByTime(BALANCE.gardenGuideFrameMs);
        fixture.detectChanges();
        expect(caption(el)).toContain('frame.sprout.caption');
    });

    it('presses Pause with Enter and with Space', () => {
        setReducedMotionOverride(false);
        const { fixture, el } = render();
        expect(pressActivationKey(pause(el), 'Enter')).toBe(true);
        fixture.detectChanges();
        expect(pause(el).getAttribute('aria-pressed')).toBe('true');
        expect(pressActivationKey(pause(el), ' ')).toBe(true);
        fixture.detectChanges();
        expect(pause(el).getAttribute('aria-pressed')).toBe('false');
    });

    it('goes still under reduced motion: all five frames in one row, captioned, nothing to pause', () => {
        vi.useFakeTimers();
        setReducedMotionOverride(true);
        const { fixture, el } = render();
        expect(el.querySelector('figure')!.classList).toContain('still');
        const frames = [...el.querySelectorAll('.row .frame')];
        expect(frames).toHaveLength(5);
        expect(frames.map(frame => frame.querySelector('.caption')!.textContent!.trim())).toEqual([
            'story.home.garden.guide.frame.seed.caption {"hours":"0"}',
            'story.home.garden.guide.frame.sprout.caption {"hours":"8"}',
            'story.home.garden.guide.frame.bud.caption {"hours":"16"}',
            'story.home.garden.guide.frame.bloom.caption {"hours":"24"}',
            'story.home.garden.guide.frame.watered.caption {"hours":"6"}',
        ]);
        expect(el.querySelector('button.pause')).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(BALANCE.gardenGuideFrameMs * 2);
        fixture.detectChanges();
        expect(el.querySelectorAll('.row .frame')).toHaveLength(5);
    });

    it("follows the game's reduced-motion setting while it is open", () => {
        vi.useFakeTimers();
        setReducedMotionOverride(false);
        const { fixture, el } = render();
        expect(el.querySelector('.stage')).not.toBeNull();
        setReducedMotionOverride(true);
        fixture.detectChanges();
        expect(el.querySelector('.stage')).toBeNull();
        expect(el.querySelectorAll('.row .frame')).toHaveLength(5);
        expect(vi.getTimerCount()).toBe(0);
    });
});
