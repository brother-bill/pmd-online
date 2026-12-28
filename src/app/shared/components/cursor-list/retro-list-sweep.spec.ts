import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The sweep, fenced (docs/design/29-retro-lists.md §7b).
 *
 * Twelve surfaces moved off free scrolling in one job, and the failure mode
 * for a sweep that size is not any single dialog — it is DRIFT: the
 * thirteenth adopter copies the nine lines it can see and forgets the tenth,
 * or a later refactor puts an `overflow-y: auto` back into a dialog whose
 * frame says `scroll="none"`. So this asserts the contract at the source, for
 * every surface at once, rather than re-testing each dialog's rendering (the
 * per-dialog specs do that, and jsdom cannot measure a window anyway).
 *
 * It also reads doc 29's own inventory table and insists the document agrees
 * with the code, which is the half a source audit usually cannot do: a table
 * row saying "shipped" for a dialog that windows nothing is a lie a reader
 * has no way to catch.
 *
 * The three things checked per surface, and why each has teeth:
 *
 * - **`pageSize="auto"` on every cursor list.** A declared count CLIPS rows
 *   it cannot show, with no scroll to recover them (§3.6, measured: the
 *   dungeon gate rendered six and showed two on a 1080p desktop).
 * - **A rail.** Without it the window is a list that silently stops, which is
 *   strictly worse than the scrollbar it replaced (§2).
 * - **No scroller left behind.** `dialog-scroll-ownership.spec.ts` audits
 *   this for dialogs under `components/dialog`; the chat widget is an overlay
 *   it does not walk.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const DOC = join(APP_ROOT, 'docs/design/29-retro-lists.md');

/** A surface doc 29 §1 lists, and the file that implements it. */
interface Surface {
    name: string;
    /**
     * The whole of doc 29 §1's first CELL, when it is not just the name in
     * backticks — the home editor is listed by the surface ("`home-editor`
     * palette") rather than by the component.
     */
    docCell?: string;
    file: string;
    /** `false` for the surfaces §1 classifies as transcript or prose. */
    windows: boolean;
    /**
     * A windowed chooser that ALSO holds a prose region §8 fences, so one
     * `overflow-y: auto` in the file is correct. Exactly one surface is in
     * this shape — the sprite selector, whose species list windows while the
     * details pane beside it keeps its bar — and it is flagged rather than
     * exempted by pattern, so a second one has to argue for itself here.
     */
    keepsProse?: boolean;
}


const SURFACES: readonly Surface[] = [
    // The two that shipped before this sweep (§6, §6b). The register has
    // been a box of icons since 2026-10-12 (§6f): appPmdIconGrid in its
    // external-page mode, paged by its store.
    // The gate: the prototype (`dungeon-select-dialog`, §6) was retired with
    // the world map's own list (doc 69, 2026-11-03); Set Out Exploring is it.
    { name: 'set-out-dialog', file: 'src/app/features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts', windows: true },
    { name: 'team-management-dialog', file: 'src/app/features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts', windows: true },
    // The sweep (§7b), in the order it was committed.
    { name: 'storage-dialog', file: 'src/app/features/town/ui/dialog/storage-dialog/storage-dialog.component.ts', windows: true },
    { name: 'kecleon-shop-dialog', file: 'src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts', windows: true },
    { name: 'bulletin-board-dialog', file: 'src/app/features/town/ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component.ts', windows: true },
    { name: 'rescue-reward-dialog', file: 'src/app/features/dungeon/ui/dialog/rescue-reward-dialog/rescue-reward-dialog.component.ts', windows: true },
    { name: 'dojo-dialog', file: 'src/app/features/town/ui/dialog/dojo-dialog/dojo-dialog.component.ts', windows: true },
    { name: 'dojo-prize-wall', docCell: '`dojo-dialog` › `dojo-prize-wall`', file: 'src/app/features/town/ui/dialog/dojo-dialog/dojo-prize-wall.component.ts', windows: true },
    { name: 'home-visit-dialog', file: 'src/app/features/home/ui/dialog/home-visit-dialog/home-visit-dialog.component.ts', windows: true },
    { name: 'home-residents-dialog', file: 'src/app/features/home/ui/dialog/home-residents-dialog/home-residents-dialog.component.ts', windows: true },
    { name: 'hub-menu.component', file: 'src/app/features/town/ui/hub-menu/hub-menu.component.ts', windows: true },
    // The editor's Bag drawer is its own component, so the source audit reads the file whose template holds the lists.
    { name: 'home-editor', docCell: '`home-editor` palette', file: 'src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts', windows: true },
    // The Trade Post is a shell over five counters (2026-11-22), and each
    // counter that windows is its own surface: the source audit reads the
    // file whose template holds the list. The Market became the Kecleon
    // shop's shelf of tiles the same day (an icon grid over its keyset page),
    // and so did the Parcels counter, whose Accept and Decline moved into the
    // pane so a tile holds one control (doc 29 §7b's second answer).
    { name: 'market-counter', docCell: '`trade-post-dialog` › `market-counter`', file: 'src/app/features/town/ui/dialog/trade-post-dialog/market-counter/market-counter.component.ts', windows: true },
    { name: 'stall-counter', docCell: '`trade-post-dialog` › `stall-counter`', file: 'src/app/features/town/ui/dialog/trade-post-dialog/stall-counter/stall-counter.component.ts', windows: true },
    { name: 'vault-counter', docCell: '`trade-post-dialog` › `vault-counter`', file: 'src/app/features/town/ui/dialog/trade-post-dialog/vault-counter/vault-counter.component.ts', windows: true },
    { name: 'imports-counter', docCell: '`trade-post-dialog` › `imports-counter`', file: 'src/app/features/town/ui/dialog/trade-post-dialog/imports-counter/imports-counter.component.ts', windows: true },
    { name: 'parcels-counter', docCell: '`trade-post-dialog` › `parcels-counter`', file: 'src/app/features/town/ui/dialog/trade-post-dialog/parcels-counter/parcels-counter.component.ts', windows: true },
    // §8: the surfaces that keep free scrolling ON PURPOSE. Listed here so
    // "finishing the migration" by converting the combat log fails loudly.
    { name: 'chat-widget', file: 'src/app/features/multiplayer/ui/chat/chat-widget.component.ts', windows: false },
    { name: 'story-text-dialog', file: 'src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts', windows: false },
    { name: 'team-log-dialog', file: 'src/app/features/story/ui/dialog/team-log-dialog/team-log-dialog.component.ts', windows: false },
];

function source(surface: Surface): string {
    return readFileSync(join(APP_ROOT, surface.file), 'utf8');
}

/** How many times a needle occurs — the counts have to line up. */
function count(haystack: string, needle: RegExp): number {
    return haystack.match(needle)?.length ?? 0;
}

describe('retro-list sweep (doc 29 §7b)', () => {
    const windowed = SURFACES.filter(s => s.windows);
    const free = SURFACES.filter(s => !s.windows);

    it('covers every chooser doc 29 §1 lists (the audit is not scanning a stub)', () => {
        // 12 since 2026-11-14: the ?debug Pokémon picker was folded into the sprite viewer.
        expect(windowed.length).toBeGreaterThanOrEqual(12);
        // Chat, story prose, and the Town log keep free scrolling.
        expect(free.length).toBeGreaterThanOrEqual(3);
    });

    for (const surface of windowed) {
        describe(surface.name, () => {
            const text = source(surface);

            it('windows its rows with one of the TWO patterns, never a third', () => {
                const lists = count(text, /appPmdCursorList/g);
                // ONE grid helper, ONE roving model. `appPmdIconGrid` owns
                // the window for a grid of icons over a list already in hand
                // (doc 29 §6c) and reports it for a list whose data is paged
                // elsewhere (the register's store, §6f). `appPmdGridWindow`
                // did that second job until the register became a box and
                // was retired with it. Either way `@angular/aria`'s `ngGrid`
                // owns the arrows and the roving tabindex, which is what
                // "never a third" means — it is about who owns the cursor,
                // not about how many directives measure a box.
                const grids = count(text, /appPmdIconGrid/g);
                expect(lists + grids, 'windows nothing at all').toBeGreaterThan(0);
            });

            it('every cursor list measures its window (pageSize="auto")', () => {
                // One `pageSize="auto"` per `[appPmdCursorList]=` binding at
                // least — `>=` rather than `===` because the docblocks name
                // the attribute in prose and a source scan cannot tell prose
                // from markup. What closes the hole is the second assertion:
                // no OTHER pageSize may be written at all, so an extra match
                // can only be a comment, never a declared count. A declared
                // count clips rows it cannot show, and there is no scroll to
                // recover them (§3.6).
                // The hub's bag still measures its window; its bounded
                // four-move set deliberately sizes the panel to all rows.
                if (surface.name === 'hub-menu.component') {
                    expect(text).toContain(`[pageSize]="menuState() === 'moves' ? moves().length : 'auto'"`);
                    expect(text).toMatch(/\.pane\.short\s*\{\s*height: auto;/);
                    return;
                }
                const bindings = count(text, /\[appPmdCursorList\]=/g);
                if (bindings === 0) return;
                expect(count(text, /pageSize="auto"/g)).toBeGreaterThanOrEqual(bindings);
                expect(/pageSize="(?!auto")/.test(text), 'a declared window size').toBe(false);
                expect(/\[pageSize\]=/.test(text), 'a bound window size').toBe(false);
            });

            it('replaces the bar with a rail, not with silence', () => {
                expect(text).toContain('<app-pmd-cursor-rail');
            });

            it('gives its rows a roving tabindex — one stop per list', () => {
                // Either idiom: the cursor list's slot, or the Aria grid's
                // own roving focus mode.
                const roving =
                    /slot\.active \? 0 : -1/.test(text) || /focusMode="roving"/.test(text);
                expect(roving, 'no roving tabindex: every row is a tab stop').toBe(true);
            });

            it('keeps no scroller of its own', () => {
                const scrollers = count(text, /overflow(?:-y)?\s*:\s*auto/g);
                expect(scrollers).toBe(surface.keepsProse ? 1 : 0);
            });

            it('states the window it renders as absolute positions', () => {
                // `appPmdCursorRow` sets aria-posinset/aria-setsize from the
                // ABSOLUTE index; the grid does it with [rowIndex]. Either
                // way a consumer must not renumber against the slice.
                const absolute =
                    /appPmdCursorRow/.test(text) || /\[rowIndex\]/.test(text);
                expect(absolute).toBe(true);
            });
        });
    }

    /**
     * §8's fence, from the other side. A log has nothing to act on, its rows
     * are wrapped prose of variable height, and it is a live region the AT
     * already streams — paging it would fight the thing that works.
     */
    for (const surface of free) {
        it(`${surface.name}: keeps free scrolling (doc 29 §8)`, () => {
            const text = source(surface);
            expect(/appPmdCursorList|appPmdIconGrid/.test(text)).toBe(false);
            expect(text).not.toContain('<app-pmd-cursor-rail');
        });
    }

    /**
     * The half a source audit usually cannot do: doc 29 §1's inventory is
     * what a reader consults, and a row claiming "shipped" for a dialog that
     * windows nothing is a lie nobody can catch by reading either one alone.
     */
    describe('doc 29 §1 agrees with the code', () => {
        const doc = readFileSync(DOC, 'utf8');
        /** The inventory rows: `| \`name\` | scroller | kind | answer |`. */
        const rows = doc
            .split('\n')
            .filter(line => /^\|\s*`/.test(line))
            .map(line => line.split('|').map(cell => cell.trim()));

        it('finds the inventory table', () => {
            expect(rows.length).toBeGreaterThan(10);
        });

        for (const surface of SURFACES) {
            it(`${surface.name}: the table says what the source does`, () => {
                const label = surface.docCell ?? '`' + surface.name + '`';
                const row = rows.find(cells => cells[1] === label);
                expect(row, `doc 29 §1 has no row for ${label}`).toBeDefined();
                const answer = row![4];
                const claimsShipped = /shipped/i.test(answer);
                const claimsKept = /keeps? (its|their) scrollbar|keeps it/i.test(answer);
                if (surface.windows) {
                    expect(claimsShipped, `"${answer}" does not say it shipped`).toBe(true);
                } else {
                    // A non-chooser either keeps its bar or is explicitly the
                    // third row of §7a (the Team Log's reference page).
                    expect(
                        claimsKept || /neither|third row/i.test(answer),
                        `"${answer}" does not say it keeps free scrolling`,
                    ).toBe(true);
                }
            });
        }
    });
});
