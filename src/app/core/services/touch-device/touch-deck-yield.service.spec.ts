import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { TouchDeckYieldService } from './touch-deck-yield.service';

/**
 * The landscape deck's end cluster (R and the face buttons) steps aside for a
 * sheet docked to the screen's right edge (the 2D decorate browser's side
 * sheet, the landscape pass of 2026-11-30). The browser half, that nothing is
 * left under the sheet at 844x390 and 844x300, is
 * `e2e/tests/camp-phone-layout.spec.ts`.
 */
describe('TouchDeckYieldService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('yields while any holder holds, and comes back when the last lets go', () => {
        const deck = TestBed.inject(TouchDeckYieldService);
        expect(deck.endYielded()).toBe(false);
        deck.holdEnd('a', true);
        deck.holdEnd('b', true);
        expect(deck.endYielded()).toBe(true);
        deck.holdEnd('a', false);
        expect(deck.endYielded()).toBe(true);
        deck.holdEnd('b', false);
        expect(deck.endYielded()).toBe(false);
    });

    it('is idempotent per holder: a second hold is one, a release of nothing changes nothing', () => {
        const deck = TestBed.inject(TouchDeckYieldService);
        deck.holdEnd('a', true);
        deck.holdEnd('a', true);
        deck.holdEnd('a', false);
        expect(deck.endYielded()).toBe(false);
        deck.holdEnd('never', false);
        expect(deck.endYielded()).toBe(false);
    });

    it('holds the START pair apart from the end cluster, by the same rules', () => {
        const deck = TestBed.inject(TouchDeckYieldService);
        deck.holdStart('a', true);
        deck.holdStart('a', true);
        deck.holdStart('b', true);
        expect([deck.startYielded(), deck.endYielded()]).toEqual([true, false]);
        deck.holdStart('a', false);
        expect(deck.startYielded()).toBe(true);
        deck.holdEnd('b', true);
        deck.holdStart('b', false);
        expect([deck.startYielded(), deck.endYielded()]).toEqual([false, true]);
    });

    it('holds the stick and L apart from the other two, by the same rules', () => {
        const deck = TestBed.inject(TouchDeckYieldService);
        const held = () => [deck.stickYielded(), deck.endYielded(), deck.startYielded()];
        deck.holdStick('a', true);
        deck.holdStick('a', true);
        deck.holdStick('b', true);
        expect(held()).toEqual([true, false, false]);
        deck.holdStick('a', false);
        expect(held()).toEqual([true, false, false]);
        deck.holdEnd('b', true);
        deck.holdStart('b', true);
        deck.holdStick('b', false);
        expect(held()).toEqual([false, true, true]);
        deck.holdStick('never', false);
        expect(deck.stickYielded()).toBe(false);
    });

    it('keeps one box a holder, the latest, and says nothing new when it has not moved', () => {
        const deck = TestBed.inject(TouchDeckYieldService);
        const box = { left: 12, top: 12, right: 832, bottom: 194 };
        deck.cover('never', null);
        expect(deck.covers()).toEqual([]);
        deck.cover('a', box);
        const said = deck.covers();
        deck.cover('a', { ...box });
        expect(deck.covers()).toBe(said);
        deck.cover('a', { ...box, bottom: 378 });
        deck.cover('b', box);
        expect(deck.covers()).toEqual([{ ...box, bottom: 378 }, box]);
        deck.cover('a', null);
        expect(deck.covers()).toEqual([box]);
        expect([deck.endYielded(), deck.startYielded(), deck.stickYielded()], 'a box holds no part by name').toEqual([false, false, false]);
    });

    it.each([
        ['START and !', 'start-yielded', 'startYielded', '.start, .report'],
        ['the stick and L', 'stick-yielded', 'stickYielded', '.shoulder-l, .stick-base'],
    ])('the deck hides %s in landscape only while they are held', (_, name, signal, parts) => {
        const deck = readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts'), 'utf-8');
        expect(deck).toContain(`[class.${name}]="deckYield.${signal}()"`);
        const rule = `.deck.${name} :is(${parts}) {`;
        expect(deck.split(rule)).toHaveLength(2);
        const at = deck.indexOf(rule);
        expect(at).toBeGreaterThan(deck.lastIndexOf('@media (orientation: landscape) {'));
        expect(deck.lastIndexOf('@media (orientation: landscape) {')).toBeGreaterThan(deck.lastIndexOf('@media (orientation: portrait) {'));
        expect(deck.slice(at, deck.indexOf('}', at))).toContain('visibility: hidden;');
    });

    it('the deck hides R and the diamond, in landscape only, while yielded; the 2D editor holds it for its side sheet', () => {
        const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
        const deck = read('src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts');
        expect(deck).toContain('[class.end-yielded]="deckYield.endYielded()"');
        const at = deck.indexOf('.deck.end-yielded :is(.shoulder-r, .diamond) {');
        expect(at).toBeGreaterThan(deck.lastIndexOf('@media (orientation: landscape) {', at));
        expect(deck.lastIndexOf('@media (orientation: landscape) {', at)).toBeGreaterThan(-1);
        expect(deck.slice(at, deck.indexOf('}', at))).toContain('visibility: hidden;');
        const editor = read('src/app/features/home/ui/home-editor/home-editor.component.ts');
        expect(editor).toMatch(/this\.store\.open\(\) && this\.store\.bagOpen\(\) && this\.phoneShape\.sideSheet\(\) && !this\.home3d\.isOpen\(\)/);
        expect(editor).toContain("this.deckYield.holdEnd('home-editor-2d', held)");
        expect(editor).toContain("this.deckYield.holdEnd('home-editor-2d', false)");
    });
});
