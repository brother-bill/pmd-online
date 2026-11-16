import type { FurnitureCategory } from '../../../features/home/config/furniture-registry';
import type { GalleryRow } from './asset-gallery';

/**
 * The placeholder-art ledger (design doc 31 §7, ticket W4).
 *
 * The owner's question was "how many furniture pieces have placeholder art?",
 * and until this file the only answer was `grep placeholder( ` — which counts
 * the builder's own declaration along with the rows, sees nothing of the
 * swatch strips the pipeline has not exported, and cannot be put in a design
 * doc or shown in-game. So placeholder art stops being something you discover
 * and becomes something three surfaces read off ONE model:
 *
 *   - `scripts/audit-placeholder-art.ts` — the report, and the doc §7 table
 *     it writes with `--write-doc`.
 *   - the F3 Asset gallery's "placeholders" tab, beside the verdict marks.
 *   - (indirectly) the Wares counter's "no art yet" badge, which reads the
 *     furniture row's own `placeholder` flag — the same fact, one hop earlier.
 *
 * **Nothing here imports at runtime.** The audit script runs under
 * `node --experimental-strip-types`, which cannot resolve the app's
 * extensionless specifiers (see `scripts/ts-extension-resolver.mjs` for the
 * full story), so every import in this file is `import type` and erases to
 * nothing. That is also what keeps the script honest: it scans the registries
 * as TEXT and only borrows the CLASSIFICATION rules from here, so the row set
 * it reports is derived independently of the registry it is auditing.
 * `placeholder-art.spec.ts` is the other half of that — it holds the scanned
 * set equal to the registry's own.
 *
 * Two kinds of stand-in are tracked, and they fail differently:
 *
 *   - **furniture** — a row with an empty `baseTexture`. The renderer draws a
 *     labelled, tinted footprint primitive (doc 22 §8). A first-class state:
 *     the piece is buyable, placeable, persisted and visitable today.
 *   - **sheet** — an `objects/` manifest key the app NAMES that the manifest
 *     does not list. The candidates are the doc 31 §2.2 batch-2 swatch strips
 *     waiting on the D5 exporter and `SHADOW_SHEET`, the drop shadow every
 *     standing prop sits on. `SheetLoaderService` only ever requests a key
 *     its live manifest carries, so these never 404 — they silently fall back
 *     (the swatch draws its static atlas twin, the prop gets the ellipse).
 *     The structures' default interior sheets (`home-style.config.ts`,
 *     ticket #1583) are the third family, and fall back the swatch way;
 *     the starter tents (`house-registry.ts`, part 4) the fourth, which
 *     draw the plain tent.
 *     Silent is exactly why they belong in a ledger, and a key that LANDS
 *     leaves it with no code change: `Shadow_Blob.None` did on 2026-09-15,
 *     the day after this was written, which is the ledger working.
 *
 * A texture a row CLAIMS and the CDN does not have is a third thing and is
 * not modelled here: that is a bug, not a ledger row, and the audit fails on
 * it the way `audit-item-assets.ts` does.
 */

/** Doc 31 §3's three ways to get art, in the cost order it lists them. */
export type ArtSource = 'lift' | 'recolour' | 'generate';

/**
 * A ledger shelf. The eleven Wares art tabs (ten furniture categories plus
 * `wallpaper`, which is the swatch registry's) and one more: `chrome`, for
 * art the renderer wants that no shop sells.
 */
export type LedgerCategory = FurnitureCategory | 'wallpaper' | 'chrome';

/**
 * Grouping order for the report and the doc table.
 *
 * The first eleven are `WARES_ART_CATEGORIES` in its own order, verbatim — the
 * ledger groups the way the shop shelves do, so "what is missing from
 * Seating" is a question you can carry from one to the other.
 * `placeholder-art.spec.ts` fails if the two drift apart.
 *
 * ART categories, not every tab: the counter's Emotes shelf (doc 23 §11.4)
 * sells animations, CDN portraits and text glyphs, none of which have a
 * placeholder for this audit to track.
 */
export const LEDGER_CATEGORY_ORDER: readonly LedgerCategory[] = [
    'seating',
    'tables',
    'storage',
    'wall-art',
    'statues',
    'plants',
    'outdoor',
    'rugs',
    'wallpaper',
    'floor',
    'workshop',
    'chrome',
] as const;

export const LEDGER_CATEGORY_LABELS: Record<LedgerCategory, string> = {
    seating: 'Seating',
    tables: 'Tables',
    storage: 'Storage',
    'wall-art': 'Wall art',
    statues: 'Statues',
    plants: 'Plants',
    outdoor: 'Outdoor',
    rugs: 'Rugs',
    wallpaper: 'Wallpaper',
    floor: 'Floor',
    workshop: 'Workshop',
    chrome: 'Scene chrome',
};

export type PlaceholderKind = 'furniture' | 'sheet';

/** One row of the ledger. */
export interface PlaceholderRow {
    kind: PlaceholderKind;
    /** Furniture id, swatch id, or the manifest key for a bare sheet. */
    id: string;
    /** English display label — the furniture label, the swatch theme name. */
    label: string;
    category: LedgerCategory;
    /** What is missing, in one phrase — the ledger's "why" column. */
    reason: string;
    source: ArtSource;
}

/**
 * Where a category's art should come from, by default (doc 31 §3).
 *
 * A RULE, not a per-piece art decision — the point is that every row gets a
 * starting answer without anyone having to type forty of them, and that the
 * answer moves when the doc's sourcing strategy does. §3 in the doc is what
 * each line below is quoting:
 *
 *   lift      — the dump already draws this motif somewhere, so
 *               `crop-decor.py` is hours of work rather than a generation
 *               budget. §1 lists what the painted interiors and towns hold.
 *   recolour  — an existing prop in a different colour (§3.2's own examples
 *               are flowers by genotype and cushions).
 *   generate  — §3.3's list of what the dump simply lacks: beds, wardrobes,
 *               real tables, shelving, lamps, and the seamless tiles D6 B3
 *               puts on RD Tile.
 */
const SOURCE_BY_CATEGORY: Record<LedgerCategory, ArtSource> = {
    // §3.3 names beds and chairs as what the dump does not have.
    seating: 'generate',
    // §3.3: "real tables", shelving, lamps. The Lighting tab folds in here.
    tables: 'generate',
    // §3.3: wardrobes and shelving.
    storage: 'generate',
    // §1: the painted interiors hold framed pictures, sconces, garlands, a
    // round window — and `MenuBorder.png` is fifteen ready-made frames.
    'wall-art': 'lift',
    // The three statues came out of the dump packed; the standing ornaments
    // that read like them (a bell, a stone lantern) sit in the same sheets.
    statues: 'lift',
    // §3.2's first example. The dump's flowerpots and hedge are the base.
    plants: 'recolour',
    // §3.1's next batch is outdoor dressing: TownBase bench, hedge, fence
    // variants, plaza medallion; CanyonCamp bridge.
    outdoor: 'lift',
    // §1: GardenEnd holds a patterned rug, and §3.1 names it as a next crop.
    rugs: 'lift',
    // §4 D6 B3: carpets and wallpapers, twelve each, on RD Tile.
    wallpaper: 'generate',
    floor: 'generate',
    // Doc 53 §10: the stations are PixelLab pieces, like the 2026-10-04 set.
    workshop: 'generate',
    // §1: `Shadows.png` is in the dump already.
    chrome: 'lift',
};

/**
 * Rows doc 31 §3 names by NAME, where that beats the category default.
 *
 * Kept short on purpose. Every entry here is a piece the doc points at in the
 * dump (or, for `cushion`, in its recolour list) — not an opinion about what
 * would look nice, which is what the category rule above is for.
 */
const SOURCE_BY_ID: Record<string, ArtSource> = {
    // §3.1: "Next: PostOffice bookshelf, notice board, counter, hay bales,
    // banner; TownBase bench, hedge, fence variants, plaza medallion;
    // GardenEnd rug; CanyonCamp bridge."
    bookshelf: 'lift',
    bench: 'lift',
    floor_tiles: 'lift',
    // §3.2: "hue-shift a dump prop for a colour set — flowers by genotype,
    // cushions, banners."
    cushion: 'recolour',
};

/**
 * The recommended source for one ledger row (doc 31 §3).
 *
 * A `sheet` row is always a LIFT and never consults the tables above: those
 * strips come out of the dump whatever shelf they land on — D5's exporter
 * cuts the animated fill tiles off the dungeon atlases, and `Shadows.png` is
 * already sitting in `DumpAsset` (doc 31 §1). Routing them through the
 * category rule would recommend generating a wallpaper the repo can crop.
 */
export function recommendedArtSource(
    kind: PlaceholderKind,
    id: string,
    category: LedgerCategory,
): ArtSource {
    if (kind === 'sheet') return 'lift';
    return SOURCE_BY_ID[id] ?? SOURCE_BY_CATEGORY[category];
}

/** What the ledger needs off a furniture row, and nothing more. */
export interface FurnitureLedgerInput {
    id: string;
    label: string;
    category: FurnitureCategory;
    /** True for a row with no `baseTexture` — the audit's text scan, or the
     *  registry's own flag. Rows that are false are skipped. */
    placeholder: boolean;
}

/** What the ledger needs about a sheet key the app names. */
export interface SheetLedgerInput {
    /** Ledger id: the swatch's registry id, or the manifest key itself. */
    id: string;
    label: string;
    category: LedgerCategory;
    /** `objects/manifest.json` key. */
    sheet: string;
    /** What stands in while the key is absent — the ledger's "why" column. */
    fallback: string;
}

/** Ledger rows for every furniture piece still drawn as a primitive. */
export function furniturePlaceholderRows(
    rows: readonly FurnitureLedgerInput[],
): PlaceholderRow[] {
    return rows
        .filter(row => row.placeholder)
        .map(row => ({
            kind: 'furniture' as const,
            id: row.id,
            label: row.label,
            category: row.category,
            reason: 'no baseTexture — labeled primitive',
            source: recommendedArtSource('furniture', row.id, row.category),
        }));
}

/**
 * Ledger inputs for the structures' default wall and floor sheets (ticket
 * #1583) — `Wall_Home_<Style>.None` and `Floor_Home_<Style>.None`, named in
 * `home-style.config.ts`.
 *
 * Built from the KEY alone, so the audit's text scan of that file and the
 * app's own `homeStyleSheets()` produce identical rows without either one
 * importing the other. A wall is a wallpaper and a floor a floor, the same
 * two shelves the swatch rows sit on.
 */
export function homeStyleSheetRows(sheets: readonly string[]): SheetLedgerInput[] {
    return sheets.map(sheet => {
        const match = /^(Floor|Wall)_Home_([A-Za-z]+)\.None$/.exec(sheet);
        const isWall = match?.[1] === 'Wall';
        const style = match?.[2] ?? sheet;
        return {
            id: `home_${isWall ? 'wall' : 'floor'}_${style.toLowerCase()}`,
            label: `${style} default ${isWall ? 'wall' : 'floor'}`,
            category: isWall ? 'wallpaper' : 'floor',
            sheet,
            fallback: 'draws its style still atlas tile',
        };
    });
}

/**
 * Ledger inputs for the starter tents (ticket #1583, part 4) —
 * `Tent_<Species>.None`, one per starter line, named in `house-registry.ts`.
 *
 * Built from the KEY alone, like `homeStyleSheetRows`, so the audit's scan
 * and the app's own `starterTentSheets()` produce identical rows. Scene
 * chrome: the tent is a structure on the plot, and no shop sells one.
 */
export function starterTentSheetRows(sheets: readonly string[]): SheetLedgerInput[] {
    return sheets.map(sheet => {
        const species = /^Tent_([A-Za-z]+)\.None$/.exec(sheet)?.[1] ?? sheet;
        return {
            id: `tent_${species.toLowerCase()}`,
            label: `${species} starter tent`,
            category: 'chrome',
            sheet,
            fallback: 'draws the plain tent',
        };
    });
}

/**
 * Ledger inputs for the hero houses (#2474) — `House_Hero_<Species>_V1.None`,
 * one per starter line, named in `house-registry.ts`. Built from the key
 * alone, like `starterTentSheetRows`, so the audit's scan and the app's own
 * `heroHouseSheets()` produce identical rows. The night twin is not a row: a
 * day sheet without one is a drawable daytime house, never a placeholder.
 */
export function heroHouseSheetRows(sheets: readonly string[]): SheetLedgerInput[] {
    return sheets.map(sheet => {
        const species = /^House_Hero_([A-Za-z]+)_V1\.None$/.exec(sheet)?.[1] ?? sheet;
        return {
            id: `house_hero_${species.toLowerCase()}`,
            label: `${species} hero house`,
            category: 'chrome',
            sheet,
            fallback: 'draws the plain house',
        };
    });
}

/**
 * Ledger rows for the sheet keys the live `objects/` manifest does not list.
 *
 * `liveSheetKeys` is whatever the caller can see: the in-game tab passes
 * `SheetLoaderService`'s live manifest, the audit passes the frozen fixture
 * `emit:objects-manifest` writes. A key the manifest HAS is not a ledger row
 * even if the row is otherwise unfinished — the art exists, so the question
 * this file answers is answered.
 */
export function missingSheetRows(
    rows: readonly SheetLedgerInput[],
    liveSheetKeys: ReadonlySet<string>,
): PlaceholderRow[] {
    return rows
        .filter(row => !liveSheetKeys.has(row.sheet))
        .map(row => ({
            kind: 'sheet' as const,
            id: row.id,
            label: row.label,
            category: row.category,
            reason: `objects/${row.sheet} not in the manifest — ${row.fallback}`,
            source: recommendedArtSource('sheet', row.id, row.category),
        }));
}

/**
 * Ledger order: by shelf, then by id inside it.
 *
 * Total and stable — which is what makes `--write-doc` idempotent. A category
 * the order does not name sorts last rather than being dropped, so adding a
 * `FurnitureCategory` without touching `LEDGER_CATEGORY_ORDER` shows up as a
 * misplaced group instead of a silently shorter table.
 */
export function sortLedger(rows: readonly PlaceholderRow[]): PlaceholderRow[] {
    const rank = (category: LedgerCategory): number => {
        const index = LEDGER_CATEGORY_ORDER.indexOf(category);
        return index < 0 ? LEDGER_CATEGORY_ORDER.length : index;
    };
    return [...rows].sort(
        (a, b) => rank(a.category) - rank(b.category) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

export interface LedgerGroup {
    category: LedgerCategory;
    label: string;
    rows: PlaceholderRow[];
}

/** The ledger, grouped by shelf, empty shelves omitted. */
export function groupLedger(rows: readonly PlaceholderRow[]): LedgerGroup[] {
    const groups: LedgerGroup[] = [];
    for (const row of sortLedger(rows)) {
        const last = groups[groups.length - 1];
        if (last?.category === row.category) last.rows.push(row);
        else {
            groups.push({
                category: row.category,
                label: LEDGER_CATEGORY_LABELS[row.category] ?? row.category,
                rows: [row],
            });
        }
    }
    return groups;
}

/** `44 rows render a stand-in: 39 furniture placeholders, 5 absent sheets.` */
export function ledgerSummary(rows: readonly PlaceholderRow[]): string {
    const furniture = rows.filter(row => row.kind === 'furniture').length;
    const sheets = rows.length - furniture;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    return (
        `${plural(rows.length, 'row')} render a stand-in: ` +
        `${plural(furniture, 'furniture placeholder')}, ` +
        `${plural(sheets, 'absent sheet')}`
    );
}

/**
 * The doc 31 §7 body, as markdown — heading excluded, so the writer owns the
 * section boundary.
 *
 * Deterministic by construction: the only inputs are the sorted rows, and
 * nothing here reads a clock. A generated block with a timestamp in it is a
 * block that shows a diff on every run, which is the opposite of "the number
 * is in the design doc and diffs show progress".
 */
export function renderArtLedger(rows: readonly PlaceholderRow[]): string {
    const lines: string[] = [];
    lines.push(
        '<!-- GENERATED by `pnpm run audit:placeholders --write-doc` — do not edit by hand. -->',
        '',
        `_${ledgerSummary(rows)}._`,
        '',
        'A **furniture** row has no `baseTexture` and draws as a labeled,',
        'tinted footprint primitive (doc 22 §8). A **sheet** row names an',
        '`objects/` manifest key the CDN does not carry yet, so the app falls',
        'back silently — the one that needs a ledger most. Source is the',
        'recommendation from §3, by rule: the shelf’s default, overridden for',
        'the pieces §3 names in the dump.',
        '',
    );
    for (const group of groupLedger(rows)) {
        lines.push(`### ${group.label} (${group.rows.length})`, '');
        lines.push('| Row | Piece | Stand-in | Source |', '| --- | --- | --- | --- |');
        for (const row of group.rows) {
            lines.push(
                `| \`${row.id}\` | ${row.label} | ${row.reason} | ${row.source} |`,
            );
        }
        lines.push('');
    }
    return lines.join('\n');
}

/**
 * The ledger as gallery rows (doc 30 §4's shape), for the F3 placeholders tab.
 *
 * `geometry` says `no art` rather than a frame size — there are no frames to
 * report. The shelf and the recommended source ride in `note`, which is both
 * the badge the row renders AND part of what the filter box searches, so
 * typing "generate" or "wall art" narrows the tab to that work.
 */
export function placeholderGalleryRows(rows: readonly PlaceholderRow[]): GalleryRow[] {
    return sortLedger(rows).map(row => ({
        kind: 'placeholders' as const,
        key: row.id,
        label: row.label,
        geometry: 'no art',
        frames: 1,
        rows: 1,
        frameWidth: 0,
        frameHeight: 0,
        animated: false,
        note: `${LEDGER_CATEGORY_LABELS[row.category] ?? row.category} · ${row.source}`,
    }));
}
