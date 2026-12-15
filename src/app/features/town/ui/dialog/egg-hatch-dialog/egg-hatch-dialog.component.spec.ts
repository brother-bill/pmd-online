import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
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
});
