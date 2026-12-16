import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { EGG_HATCH_FRAMES } from '../../../../../shared/config/egg-art.config';
import { setReducedMotionOverride } from '../../../../../shared/lib/motion/reduced-motion';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { EggHatchService, type EggHatchOutcome } from '../../../services/egg-hatch.service';
import { EggHatchDialogComponent } from './egg-hatch-dialog.component';

/** Key and params, so a line can be read back without the packs. */
function instant(key: string, params?: Record<string, unknown>): string {
    return params ? `${key} ${JSON.stringify(params)}` : key;
}

const PICHU = {
    id: 'pichu-egg-1',
    species: 'Pichu',
    level: 1,
    gender: 'M',
    shiny: false,
    moves: ['Thunder Shock', 'Charm', 'Volt Tackle', 'Wish'],
} as unknown as PmdRosterEntry;

async function render(outcome: EggHatchOutcome) {
    setReducedMotionOverride(true);
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [EggHatchDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: EggHatchService, useValue: { hatch: async () => outcome } },
            { provide: TranslationService, useValue: { instant } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const fixture = TestBed.createComponent(EggHatchDialogComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).not.toContain('story.eggs.hatch.cracking');
    });
    const lines = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.line')].map(line => line.textContent?.trim());
    return { fixture, close, lines };
}

afterEach(() => setReducedMotionOverride(undefined));

describe('EggHatchDialogComponent (doc 91 §4)', () => {
    it('says what hatched in words: the species, gender and level, each egg move, the item and where it went', async () => {
        const { lines } = await render({
            kind: 'hatched',
            pokemon: PICHU,
            eggMoves: ['Volt Tackle', 'Wish'],
            itemId: 'thundershard',
            itemGiven: false,
            registered: false,
        });
        expect(lines).toEqual([
            'story.eggs.hatch.hatched {"species":"Pichu"}',
            'story.eggs.hatch.gender-male {"species":"Pichu","level":1}',
            'story.eggs.hatch.egg-move {"species":"Pichu","move":"Volt Tackle"}',
            'story.eggs.hatch.egg-move {"species":"Pichu","move":"Wish"}',
            'story.eggs.hatch.item {"item":"Thundershard","species":"Pichu"}',
            'story.eggs.hatch.item-later {"item":"Thundershard"}',
            'story.eggs.hatch.storage {"species":"Pichu"}',
        ]);
    });

    it('says a refusal in words, and the Egg waits', async () => {
        expect((await render({ kind: 'roster-full' })).lines[0]).toContain('story.eggs.hatch.roster-full');
        expect((await render({ kind: 'register-unreachable' })).lines).toEqual(['story.eggs.hatch.register-unreachable']);
    });

    it('shows a still Egg under reduced motion, and closes with the outcome once it is told', async () => {
        const outcome: EggHatchOutcome = { kind: 'not-ready' };
        const { fixture, close } = await render(outcome);
        const ok = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ok')!;
        expect(ok.getAttribute('aria-disabled')).toBe('false');
        ok.click();
        expect(close).toHaveBeenCalledWith(outcome);
    });

    it('holds the cracked still frame under reduced motion while the hatch is written', async () => {
        setReducedMotionOverride(true);
        const { fixture } = mount(new Promise<EggHatchOutcome>(() => undefined));
        const strip = stripOf(fixture);
        expect(strip.classList.contains('wobble')).toBe(false);
        expect(strip.style.transform).toBe(`translateX(-${EGG_HATCH_FRAMES.still * 96}px)`);
    });
});

/** A dialog whose hatch answers with `answer`, in full motion unless the test says otherwise. */
function mount(answer: Promise<EggHatchOutcome>) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [EggHatchDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: EggHatchService, useValue: { hatch: () => answer } },
            { provide: TranslationService, useValue: { instant } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const fixture = TestBed.createComponent(EggHatchDialogComponent);
    fixture.detectChanges();
    return { fixture };
}

function stripOf(fixture: ReturnType<typeof mount>['fixture']): HTMLImageElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('img.strip')!;
}

describe('EggHatchDialogComponent, the frames (EG-8)', () => {
    afterEach(() => vi.useRealTimers());

    it('wobbles while the hatch is written, cracks open only once it hatched, then shows the face', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        setReducedMotionOverride(false);
        const { fixture } = mount(
            Promise.resolve({ kind: 'hatched', pokemon: PICHU, eggMoves: [], itemId: null, itemGiven: false, registered: false }),
        );
        expect(stripOf(fixture).classList.contains('wobble')).toBe(true);
        await vi.advanceTimersByTimeAsync(1000);
        fixture.detectChanges();
        expect(stripOf(fixture).classList.contains('open')).toBe(true);
        await vi.advanceTimersByTimeAsync(600);
        fixture.detectChanges();
        expect(stripOf(fixture)).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('.face')).not.toBeNull();
    });

    it('never cracks an Egg that did not hatch: a refusal shows it whole', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        setReducedMotionOverride(false);
        const { fixture } = mount(Promise.resolve({ kind: 'roster-full' }));
        await vi.advanceTimersByTimeAsync(1000);
        fixture.detectChanges();
        const strip = stripOf(fixture);
        expect(strip.classList.contains('open')).toBe(false);
        expect(strip.classList.contains('wobble')).toBe(false);
        expect(strip.style.transform).toBe(`translateX(${EGG_HATCH_FRAMES.wobble[0] * 96}px)`);
    });

    it('draws its own Egg when the strip cannot be loaded', () => {
        setReducedMotionOverride(false);
        const { fixture } = mount(new Promise<EggHatchOutcome>(() => undefined));
        stripOf(fixture).dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(stripOf(fixture)).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('.egg:not(.still) .crack')).not.toBeNull();
    });
});
