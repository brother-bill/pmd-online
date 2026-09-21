import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../testing/fixtures/icon-manifest.json';
import { AssetService } from '../../../core/services/asset.service';
import { RANK_TIERS, rankBadgeView } from '../../config/rank.config';
import type { RankBadgeView } from '../../config/rank.config';
import { RankBadgeComponent } from './rank-badge.component';

/**
 * The rank ladder's badges, held against the shipped `icon/` manifest — the
 * same arrangement `status-badge-icons.spec.ts` uses for status indicators,
 * and for the same reason: `SheetLoaderService` and a plain `<img>` are both
 * 404-tolerant, so a badge that names art which is not there draws NOTHING
 * and no other spec notices. The manifest (frozen by
 * `pnpm run emit:icon-manifest`) is the art's own list of what exists.
 *
 * Today no tier names a sheet at all — the CDN audit that opened this work
 * found no rank badge art anywhere on assets.tahatime.com (see `RankBadge`),
 * so every tier is an emoji. That is deliberately NOT what this spec pins:
 * pinning "no art" would go red on the day the art lands, which is the one
 * day nobody wants a red build. It pins the INVARIANT instead — a tier
 * either names a strip that exists and is shaped the way the component
 * crops it, or it names none and has a glyph — so filling `sheet`/`frame`
 * into `rank.config.ts` is checked the moment it happens.
 */

const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

describe('rank badge metadata against the shipped icon/ manifest (doc 04 §Badges)', () => {
    it('gives every tier art that exists, or a glyph and no art', () => {
        for (const tier of RANK_TIERS) {
            const { sheet, glyph } = tier.badge;
            if (sheet === null) {
                expect(glyph, tier.name).not.toBe('');
                continue;
            }
            expect(SHEETS.has(sheet), `${tier.name} → ${sheet}`).toBe(true);
        }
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

    it('draws only one-row, square-framed strips, and only frames that exist', () => {
        for (const tier of RANK_TIERS) {
            const key = tier.badge.sheet;
            if (key === null) continue;
            const sheet = SHEETS.get(key)!;
            // One row + square frames: the component scales the strip to the
            // box height and slides it left by whole boxes, so anything else
            // puts part of two badges in the window.
            expect(sheet.rows, key).toBe(1);
            expect(sheet.frame_width, key).toBe(sheet.frame_height);
            expect(tier.badge.frame, key).toBeLessThan(sheet.frames_per_row);
            expect(tier.badge.frame, key).toBeGreaterThanOrEqual(0);
            // Scaled DOWN onto the badge box, never up — an icon smaller
            // than the box shows its own pixel grid.
            expect(sheet.frame_height, key).toBeGreaterThanOrEqual(16);
        }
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
        expect(view?.badge).toEqual({ glyph: '🛸', sheet: null, frame: 0 });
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
        const el = await render(rankBadgeView(1));
        const badge = el.querySelector('.rank-badge')!;
        // ⚪ reads as "white circle". This reads as "Normal Rank".
        expect(badge.getAttribute('role')).toBe('img');
        expect(badge.getAttribute('aria-label')).toBe('Normal Rank');
        expect(badge.textContent?.trim()).toBe('⚪');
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

    it('crops the named frame out of the strip once there IS art', async () => {
        // No shipped tier has art yet, so the art path is exercised with a
        // hand-built view — the same shape `rank.config.ts` will hold the
        // day a set is commissioned. Frame 3 of a one-row square strip sits
        // three box-widths in, hence -300%.
        const el = await render({
            tier: 4,
            name: 'Gold',
            badge: { glyph: '🥇', sheet: 'Rank_Gold.None', frame: 3 },
            label: 'Gold Rank',
        });
        const img = el.querySelector('.art img') as HTMLImageElement;
        expect(img.getAttribute('src')).toBe('https://cdn.test/icon/Rank_Gold.None.png');
        expect(img.style.left).toBe('-300%');
        // The emoji is not ALSO drawn — one badge, not two.
        expect(el.querySelector('.glyph')).toBeNull();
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
        'components/overlays/hub-menu/hub-menu.component.ts',
        'components/dialog/team-management-dialog/team-management-dialog.component.ts',
        'components/overlays/dungeon-hud-overlay/party-sidebar.component.ts',
        'components/dialog/party-dialog/party-dialog.component.ts',
        'components/dialog/home-visit-dialog/home-visit-dialog.component.ts',
        'components/overlays/chat/chat-widget.component.ts',
        'components/dialog/story-text-dialog/story-text-dialog.component.ts',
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
