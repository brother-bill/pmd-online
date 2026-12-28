import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';

import en from '../../../../../../../public/i18n/en.json';
import { NOT_MOVING, type MoveState } from '../../../view-3d/rooms/pack-yard-plot';
import { YardMovesComponent } from './yard-moves.component';

const read = (key: string, params: Record<string, unknown> = {}): string =>
    String(key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], en) ?? key).replace(/{{(\w+)}}/g, (_, name: string) => String(params[name]));

function panel(state: MoveState) {
    TestBed.configureTestingModule({ imports: [YardMovesComponent], providers: [{ provide: TranslationService, useValue: { instant: read } }] });
    const fixture = TestBed.createComponent(YardMovesComponent);
    fixture.componentRef.setInput('state', state);
    const asked: unknown[] = [];
    fixture.componentInstance.picked.subscribe(which => asked.push(which));
    fixture.componentInstance.nudged.subscribe(way => asked.push(way));
    fixture.componentInstance.acted.subscribe(act => asked.push(act));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { host, asked, press: (selector: string) => host.querySelector<HTMLButtonElement>(selector)!.click(), says: () => host.querySelector('[data-testid=yard-move-status]')!.textContent };
}

describe('the yard panel that moves the house and the shop', () => {
    it('offers only the two until one is taken up', () => {
        const { host, asked, press, says } = panel(NOT_MOVING);
        expect(host.querySelectorAll('button')).toHaveLength(2);
        expect(says()).toBe('');
        press('[data-move=shop]');
        expect(asked).toEqual(['shop']);
    });

    it('moves the one in hand, sets it down, sends it home and lets go of it', () => {
        const { host, asked, press, says } = panel({ which: 'house', trouble: null, away: ['house'] });
        expect(host.querySelector('[data-move=house]')!.getAttribute('aria-pressed')).toBe('true');
        expect(says()).toBe('It can stand here.');
        for (const button of ['[data-way=left]', '[data-way=up]', '[data-move-act=down]', '[data-move-act=home]', '[data-move-act=cancel]', '[data-move=house]']) press(button);
        expect(asked).toEqual(['left', 'up', 'down', 'home', 'cancel', null]);
        // Every arrow has a name of its own.
        expect([...host.querySelectorAll('[data-way]')].map(each => each.getAttribute('aria-label'))).toEqual(['Move left', 'Move away from you', 'Move toward you', 'Move right']);
    });

    it.each(['outside', 'blocked', 'near', 'way', 'pieces'] as const)('says why it may not stand there: %s', trouble => {
        const { host, says } = panel({ which: 'shop', trouble, away: ['shop'] });
        expect(says()).not.toContain('packRooms');
        expect(says()).not.toContain('{{');
        expect(host.querySelector('[data-move-act=down]')!.getAttribute('aria-disabled')).toBe('true');
    });
});
