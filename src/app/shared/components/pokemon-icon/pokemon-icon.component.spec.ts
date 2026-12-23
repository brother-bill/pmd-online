import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { beforeEach, describe, expect, it } from 'vitest';
import { PokemonIconComponent } from './pokemon-icon.component';
import type { PokemonIconHeld } from './pokemon-icon.component';

/**
 * A box cell's face (doc 29 §6f). The facts on it are the cell's accessible
 * name drawn as glyphs, so what is fenced here is the two rules that keep
 * that honest: every marker is a SHAPE or a word (never a tint alone), and
 * the whole face is hidden from the accessibility tree, because the button
 * around it already says all of it once.
 */
@Component({
    standalone: true,
    imports: [PokemonIconComponent],
    template: `
        <app-pokemon-icon
            [portraitUrl]="url()"
            [level]="level()"
            [shiny]="shiny()"
            [held]="held()"
            [heldItem]="heldItem()"
            [registered]="registered()"
            [favorite]="favorite()"
            [copies]="copies()"
            [slot]="slot()"
            [selected]="selected()"
            [anchored]="anchored()" />
    `,
})
class HostComponent {
    readonly url = signal<string | undefined>(undefined);
    readonly level = signal<number | null>(12);
    readonly shiny = signal(false);
    readonly held = signal<PokemonIconHeld>('none');
    readonly heldItem = signal<string | null>(null);
    readonly registered = signal(false);
    readonly favorite = signal(false);
    readonly copies = signal<number | null>(null);
    readonly slot = signal('');
    readonly selected = signal(false);
    readonly anchored = signal(false);
}

describe('PokemonIconComponent', () => {
    let host: HostComponent;
    let face: HTMLElement;
    let render: () => void;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [{ provide: TranslationService, useValue: enTranslation() }],
        });
        const fixture = TestBed.createComponent(HostComponent);
        render = () => fixture.detectChanges();
        render();
        host = fixture.componentInstance;
        face = (fixture.nativeElement as HTMLElement).querySelector('app-pokemon-icon')!;
    });

    it('is hidden from the accessibility tree — the cell names itself', () => {
        expect(face.getAttribute('aria-hidden')).toBe('true');
    });

    it('draws a placeholder until the portrait arrives, then the portrait', () => {
        expect(face.querySelector('img')).toBeNull();
        expect(face.querySelector('.placeholder')!.textContent).toContain('?');
        host.url.set('https://cdn.example/portrait.png');
        render();
        expect(face.querySelector('img')!.getAttribute('src')).toBe(
            'https://cdn.example/portrait.png',
        );
        expect(face.querySelector('.placeholder')).toBeNull();
    });

    it('carries the level as a badge when given one', () => {
        expect(face.querySelector('.level')!.textContent!.trim()).toBe('Lv12');
    });

    it('draws no badge without a level, so the portrait is whole', () => {
        host.level.set(null);
        render();
        expect(face.querySelector('.level')).toBeNull();
    });

    it('draws a box Pokémon with no markers at all', () => {
        expect(face.querySelector('.corner')).toBeNull();
        expect(face.querySelector('.check')).toBeNull();
    });

    it('marks shiny, party slot, held, stuck and sealed with shapes and words', () => {
        host.shiny.set(true);
        host.slot.set('LEAD');
        host.held.set('held');
        host.registered.set(true);
        render();
        expect(face.querySelector('.slot')!.textContent).toContain('LEAD');
        expect(face.querySelector('.shiny')!.textContent).toContain('✨');
        expect(face.querySelector('.held svg.gem')).not.toBeNull();
        // The rosette, without the word that would not fit the cell.
        const seal = face.querySelector('app-registered-seal')!;
        expect(seal.querySelector('svg circle')).not.toBeNull();
        expect(seal.querySelector('.label')).toBeNull();

        host.held.set('stuck');
        render();
        // The bag's own marker for a stuck item, not the gem in a new colour.
        expect(face.querySelector('.held.stuck')!.textContent).toContain('🔒');
        expect(face.querySelector('.held svg.gem')).toBeNull();
    });

    it('draws the held item itself when told which, with the lock over it when it is stuck', () => {
        host.held.set('held');
        host.heldItem.set('oran_berry');
        render();
        expect(face.querySelectorAll('.held app-item-icon')).toHaveLength(1);
        expect(face.querySelector('.held svg.gem')).toBeNull();
        expect(face.querySelector('.held')!.textContent).not.toContain('🔒');

        host.held.set('stuck');
        render();
        expect([...face.querySelector('.held.stuck')!.children].map(el => el.className)).toEqual(['lock', 'held-art']);
    });

    it('falls back to the gem when the picture will not load, and tries again for another item', () => {
        host.held.set('held');
        host.heldItem.set('oran_berry');
        render();
        face.querySelector('app-item-icon img')!.dispatchEvent(new Event('error'));
        render();
        expect(face.querySelector('app-item-icon')).toBeNull();
        expect(face.querySelector('.held svg.gem')).not.toBeNull();

        host.heldItem.set('power_band');
        render();
        expect(face.querySelector('app-item-icon')).not.toBeNull();
        // No picture to ask for at all: the gem from the start.
        host.heldItem.set('not_a_real_item');
        render();
        expect(face.querySelector('app-item-icon')).toBeNull();
        expect(face.querySelector('.held svg.gem')).not.toBeNull();
    });

    it('stars a favorite in the top-left corner, alone or beside the slot chip', () => {
        host.favorite.set(true);
        render();
        expect(face.querySelector('.corner.top-left .favorite')!.textContent).toContain('★');
        expect(face.querySelector('.slot')).toBeNull();

        host.slot.set('P1');
        host.shiny.set(true);
        render();
        const corner = face.querySelector('.corner.top-left')!;
        expect([...corner.children].map(el => el.className)).toEqual(['slot', 'shiny', 'favorite']);
    });

    it('prints ×N for two or more copies, and nothing by default or for the only one', () => {
        expect(face.querySelector('.copies')).toBeNull();
        host.copies.set(1);
        render();
        expect(face.querySelector('.copies')).toBeNull();
        host.copies.set(3);
        render();
        expect(face.querySelector('.copies')!.textContent!.trim()).toBe('×3');
        // On an edge of its own, not inside one of the four corners.
        expect(face.querySelector('.corner')).toBeNull();
        expect(face.querySelector('.copies')!.closest('[aria-hidden="true"]')).toBe(face);
    });

    it('shows a selected Pokémon with a check AND a frame, never colour alone', () => {
        host.selected.set(true);
        render();
        expect(face.querySelector('.check')!.textContent).toContain('✓');
        expect(face.classList.contains('selected')).toBe(true);
    });

    it('shows an anchor that cannot be selected with a glyph of its own', () => {
        host.anchored.set(true);
        render();
        expect(face.querySelector('.check.anchor')!.textContent).toContain('⚓');
        expect(face.classList.contains('selected')).toBe(false);
    });
});
