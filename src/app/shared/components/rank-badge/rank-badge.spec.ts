import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AssetService } from '../../../core/services/asset.service';
import { RANK_TIERS, rankBadgeView } from '../../config/rank.config';
import type { RankBadgeView } from '../../config/rank.config';
import { RankBadgeComponent } from './rank-badge.component';

/**
 * The rank ladder's badges. Each tier either names its own `item/` image or
 * none and draws its glyph — both states are first-class, so this pins the
 * INVARIANT rather than which tiers have art today: a tier that gains art
 * goes green the moment it names the right key. The image key is held to
 * the tier's NAME here (a Gold badge on the Silver row is the mistake a
 * reorder makes); whether the file is really on the CDN is
 * `pnpm run audit:items`, which HEAD-checks every key this table names.
 */

describe('rank badge metadata (doc 04 §Badges)', () => {
    it('gives every tier its own image, or a glyph and no image', () => {
        for (const tier of RANK_TIERS) {
            const { image, glyph } = tier.badge;
            if (image === null) {
                expect(glyph, tier.name).not.toBe('');
                continue;
            }
            expect(image, tier.name).toBe(`Rank_Badge_${tier.name}.None`);
        }
    });

    it('has art for every tier (Super, Ultra, Hyper and Guildmaster since 2026-11-18)', () => {
        expect(RANK_TIERS.filter(tier => tier.badge.image === null).map(tier => tier.name)).toEqual([]);
    });

    it('keeps the glyph populated whatever the art situation is', () => {
        // The glyph is the text form as well as the fallback: it rides the
        // multiplayer wire, and a log line or a dialog message wants one
        // character rather than an element.
        for (const tier of RANK_TIERS) {
            expect(tier.badge.glyph, tier.name).not.toBe('');
        }
    });

    it('never gives two tiers the same glyph', () => {
        // `rankBadgeView` resolves an older peer's tier BY glyph, so a
        // duplicate would silently mis-rank a teammate.
        const glyphs = RANK_TIERS.map(tier => tier.badge.glyph);
        expect(new Set(glyphs).size).toBe(glyphs.length);
    });

    it('covers the whole ladder, tier by tier', () => {
        expect(RANK_TIERS.map(t => t.tier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });
});

describe('rankBadgeView', () => {
    it('names the tier for a screen reader', () => {
        expect(rankBadgeView(2)).toEqual({
            tier: 2,
            name: 'Bronze',
            badge: RANK_TIERS[1].badge,
            label: 'Bronze Rank',
        });
    });

    it('reads a tier back out of the glyph a pre-rankTier peer sent', () => {
        // The old wire carried the emoji and nothing else. That teammate is
        // still named rather than drawn as an anonymous glyph.
        expect(rankBadgeView(0, '🥇')?.name).toBe('Gold');
        expect(rankBadgeView(0, '🥇')?.label).toBe('Gold Rank');
    });

    it('prefers the tier when both are present and they disagree', () => {
        expect(rankBadgeView(5, '🥉')?.name).toBe('Diamond');
    });

    it('draws a glyph it cannot name, and announces nothing', () => {
        // A tier this build does not ship, or a peer sending junk: showing
        // the mark is harmless, claiming a rank for them is not.
        const view = rankBadgeView(99, '🛸');
        expect(view?.badge).toEqual({ glyph: '🛸', image: null });
        expect(view?.label).toBe('');
        expect(view?.tier).toBe(0);
    });

    it('is nothing at all when there is nothing to draw', () => {
        expect(rankBadgeView(0)).toBeNull();
        expect(rankBadgeView(0, '')).toBeNull();
    });
});

@Component({
    standalone: true,
    imports: [RankBadgeComponent],
    template: `<app-rank-badge [rank]="rank()" [decorative]="decorative()" />`,
})
class HostComponent {
    readonly rank = signal<RankBadgeView | null>(null);
    readonly decorative = signal(false);
}

describe('RankBadgeComponent', () => {
    async function render(rank: RankBadgeView | null, decorative = false) {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.rank.set(rank);
        fixture.componentInstance.decorative.set(decorative);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('announces the tier by name, which the glyph never did', async () => {
        // Super's glyph, drawn when its image does not load, is 🌟, which
        // reads as "glowing star". The badge reads as "Super Rank".
        const el = await render(rankBadgeView(6));
        el.querySelector('img.art')!.dispatchEvent(new Event('error'));
        await TestBed.inject(ApplicationRef).whenStable();
        const badge = el.querySelector('.rank-badge')!;
        expect(badge.getAttribute('role')).toBe('img');
        expect(badge.getAttribute('aria-label')).toBe('Super Rank');
        expect(badge.textContent?.trim()).toBe('🌟');
    });

    it('goes silent where the tier is already written out beside it', async () => {
        const el = await render(rankBadgeView(1), true);
        const badge = el.querySelector('.rank-badge')!;
        expect(badge.getAttribute('aria-hidden')).toBe('true');
        expect(badge.getAttribute('role')).toBeNull();
        expect(badge.getAttribute('aria-label')).toBeNull();
    });

    it('goes silent for a badge it cannot name, rather than guessing', async () => {
        const el = await render(rankBadgeView(99, '🛸'));
        const badge = el.querySelector('.rank-badge')!;
        expect(badge.getAttribute('aria-hidden')).toBe('true');
        expect(badge.textContent?.trim()).toBe('🛸');
    });

    it('draws nothing at all for no rank', async () => {
        const el = await render(null);
        expect(el.querySelector('.rank-badge')).toBeNull();
    });

    it("draws the tier's own image where there is art, and not the glyph too", async () => {
        const el = await render(rankBadgeView(4));
        const img = el.querySelector('img.art') as HTMLImageElement;
        expect(img.getAttribute('src')).toBe('https://cdn.test/item/Rank_Badge_Gold.None.png');
        // The image is decoration inside the named badge — the name is on the span.
        expect(img.getAttribute('alt')).toBe('');
        expect(el.querySelector('.glyph')).toBeNull();
        expect(el.querySelector('.rank-badge')!.getAttribute('aria-label')).toBe('Gold Rank');
    });

    it("gives the art the text's baseline, and leaves the glyph its own", async () => {
        const el = await render(rankBadgeView(10));
        const badge = el.querySelector('.rank-badge')!;
        // The empty line of text the art centers on hangs off this class.
        expect(badge.classList).toContain('has-art');
        el.querySelector('img.art')!.dispatchEvent(new Event('error'));
        await TestBed.inject(ApplicationRef).whenStable();
        expect(badge.classList).not.toContain('has-art');
    });

    it('falls back to the glyph when the image does not load', async () => {
        const el = await render(rankBadgeView(4));
        el.querySelector('img.art')!.dispatchEvent(new Event('error'));
        await TestBed.inject(ApplicationRef).whenStable();
        expect(el.querySelector('img.art')).toBeNull();
        expect(el.querySelector('.glyph')?.textContent?.trim()).toBe('🥇');
        expect(el.querySelector('.rank-badge')!.getAttribute('aria-label')).toBe('Gold Rank');
    });
});

describe('no surface keeps its own copy of the badge', () => {
    /**
     * Seven files used to interpolate a rank glyph of their own. That is the
     * kind of thing that comes back one copy at a time — a new peer list, a
     * new card — so reading the files is the only way to assert the
     * de-duplication stayed done. Same idiom as
     * `status-badge-icons.spec.ts`'s "the emoji indicator is gone".
     */
    const SRC = join(import.meta.dirname, '../..');
    const SURFACES = [
        '../features/town/ui/hub-menu/hub-menu.component.ts',
        '../features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts',
        '../features/dungeon/ui/hud/party-sidebar.component.ts',
        '../features/multiplayer/ui/dialog/party-dialog/party-dialog.component.ts',
        '../features/home/ui/dialog/home-visit-dialog/home-visit-dialog.component.ts',
        '../features/multiplayer/ui/chat/chat-widget.component.ts',
        '../features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts',
    ];

    it('routes every rank surface through the one component', () => {
        for (const name of SURFACES) {
            const source = readFileSync(join(SRC, name), 'utf8');
            expect(source, name).toContain('<app-rank-badge');
        }
    });

    it('leaves no interpolated badge glyph behind', () => {
        for (const name of SURFACES) {
            const source = readFileSync(join(SRC, name), 'utf8');
            expect(source, name).not.toMatch(/\{\{\s*[\w.]*\bbadge\b\s*\}\}/);
        }
    });
});
