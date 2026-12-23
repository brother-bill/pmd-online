import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import en from '../../../../../public/i18n/en.json';
import { BALANCE } from '../../config/balance.config';
import { MOVE_RANK_MAX, moveDetails, moveRankGains } from '../../lib/pokemon-data';
import { MoveInfoTipComponent } from './move-info-tip.component';

/** The English pack, read the way ngx-translate reads it. */
function text(key: string, params: Record<string, unknown> = {}): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
    return typeof row === 'string' ? row.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name])) : key;
}

const translate = {
    get: (key: string, params?: Record<string, unknown>) => of(text(key, params)),
    stream: (key: string, params?: Record<string, unknown>) => of(text(key, params)),
    onTranslationChange: of(),
    onLangChange: of(),
    onDefaultLangChange: of(),
    onFallbackLangChange: of(),
};

const TOP = BALANCE.moveRanks.thresholds[MOVE_RANK_MAX - 1]!;

/** The "i"'s fields by name, read closed: a screen reader hears them as its description. */
function fields(move: string, points: number): Record<string, string> {
    TestBed.configureTestingModule({ providers: [{ provide: TranslateService, useValue: translate }] });
    const fixture = TestBed.createComponent(MoveInfoTipComponent);
    fixture.componentRef.setInput('move', move);
    fixture.componentRef.setInput('points', points);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('button')!.getAttribute('aria-describedby')).toBe(host.querySelector('[role="tooltip"]')!.id);
    return Object.fromEntries(
        [...host.querySelectorAll<HTMLElement>('[data-field]')].map(field => [
            field.dataset['field']!,
            (field.querySelector('dd') ?? field).textContent!.trim(),
        ]),
    );
}

describe('the "i" beside a move\'s row', () => {
    it('leaves the PP, the rank and an unraised power to the row', () => {
        const shown = fields('Tackle', 0);
        expect(Object.keys(shown)).toEqual(['type', 'category', 'accuracy', 'range', 'target', 'description', 'next-rank']);
        expect(shown['accuracy']).toBe(`${moveDetails('Tackle').accuracy}%`);
        expect(shown['next-rank']).toBe('0 / 15');
    });

    it('says the power and the accuracy a rank raised, each with its bonus', () => {
        const move = 'Hydro Pump';
        const { power, accuracy } = moveRankGains(move, TOP)!;
        const shown = fields(move, TOP);
        expect(shown['power']).toBe(`${power!.value} (+${power!.bonus})`);
        expect(accuracy!.bonus).toBeGreaterThan(0);
        expect(shown['accuracy']).toBe(`${accuracy!.value}% (+${accuracy!.bonus})`);
        expect(shown).not.toHaveProperty('next-rank');
    });

    it('says the percent for a move with no power of its own', () => {
        expect(fields('Present', TOP)['power']).toBe(`+${moveRankGains('Present', TOP)!.powerPercent}%`);
    });

    it('says so for a move that does not rank, and for one that never misses', () => {
        expect(fields('Swords Dance', 0)).toMatchObject({ accuracy: 'Never misses', 'no-rank': "Doesn't rank" });
    });
});
