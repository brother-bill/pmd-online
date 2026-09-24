import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantDayCardComponent, type DayCardDialogData } from './restaurant-day-card.component';
import { RestaurantRecordsService } from '../../../../../core/services/restaurant/restaurant-records.service';

/**
 * The day card's two voices, rendered against the REAL en.json. Solo, the
 * card holds the runner and a press starts the countdown, so it says so. A
 * party's countdown runs whatever anyone presses and the scene closes the
 * card when the doors open — so that card must not claim to start anything.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

function render(party: boolean, cafeName: string | null = null): HTMLElement {
    const data: DayCardDialogData = {
        day: 1,
        titleKey: 'story.restaurant.day.1.title',
        ruleKey: 'story.restaurant.day.1.rule',
        icon: 'day-open',
        glyph: '☀',
        tip: null,
        notes: [],
        party,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [RestaurantDayCardComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: TranslationService, useValue: transStub },
            { provide: RestaurantRecordsService, useValue: { cafeName: signal(cafeName) } },
        ],
    });
    const fixture = TestBed.createComponent(RestaurantDayCardComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

const hint = (el: HTMLElement) => el.querySelector('.hint')!.textContent!.trim();
const button = (el: HTMLElement) => el.querySelector('button')!.textContent!.trim();

describe('RestaurantDayCardComponent', () => {
    it('solo: a press starts the day', () => {
        const el = render(false);
        expect(hint(el)).toBe(lookup('story.restaurant.daycard.hint'));
        expect(button(el)).toBe(lookup('story.restaurant.daycard.go'));
    });

    it('heads the card with the café’s name — Spinda’s until the host hangs another (R18)', () => {
        expect(render(false).querySelector('.cafe-name')!.textContent!.trim()).toBe(lookup('story.restaurant.title.name'));
        expect(render(true, 'Marill’s Diner').querySelector('.cafe-name')!.textContent!.trim()).toBe('Marill’s Diner');
    });

    it('a party: says when the doors open, and claims to start nothing', () => {
        const el = render(true);
        expect(hint(el)).toBe(lookup('story.restaurant.daycard.partyHint'));
        expect(button(el)).toBe(lookup('story.restaurant.daycard.partyGo'));
        expect(hint(el)).not.toBe(lookup('story.restaurant.daycard.hint'));
        expect(button(el)).not.toBe(lookup('story.restaurant.daycard.go'));
    });
});
