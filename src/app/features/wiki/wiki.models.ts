/**
 * A picture from the game's own art, named rather than linked, so the
 * reader and the static pages each find it their own way: `item` is the
 * item's icon (`itemIconChain`, the CDN's `item/` sprite), `species` the
 * Pokémon's portrait (`loadSpeciesPortraitUrl` in the reader, the
 * portrait snapshot on a static page).
 *
 * It always sits beside its name in words, so it is drawn as decoration
 * (empty alt): a screen reader hears the name once, and nothing is said by
 * the picture alone.
 */
export type WikiArt =
    | { kind: 'item'; itemId: string }
    | { kind: 'species'; species: string };

/** Plain content, deliberately no HTML: Angular escapes everything we render. */
export interface WikiTable {
    caption: string;
    headings: readonly string[];
    rows: readonly (readonly string[])[];
    /**
     * Pictures for each row, drawn in its first cell before the name: one
     * entry per row, in row order (an empty list for a row with none).
     */
    rowArt?: readonly (readonly WikiArt[])[];
    /**
     * Keep every word whole: a narrow screen scrolls the table sideways in
     * its region instead of splitting a word down a squeezed column. For a
     * table whose long cells would crush its short ones.
     */
    wholeWords?: boolean;
}

/** A link: `/wiki#id` for a section of this page, otherwise an https page elsewhere. */
export interface WikiLink {
    label: string;
    href: string;
}

import type { WikiMediaId } from './wiki-media';

/**
 * A picture the page draws from the game's own art, named by `kind`: the
 * page knows how to draw each kind (`wiki.component.html`), so content
 * stays plain data with no HTML.
 */
export interface WikiTimelapseFigure {
    /**
     * `planting-timelapse`: the planting guide's time-lapse of one flower bed (`PlantingTimelapseComponent`).
     * `damage-calculator`: the damage calculator (`damage-calculator/`), a form the reader loads with `@defer`.
     */
    kind: 'planting-timelapse' | 'damage-calculator';
    /** Shown under the figure, in words. */
    caption: string;
    /**
     * A button shown under the figure in the in-game Journal only, never on
     * the public /wiki (which has no game behind it). For
     * `planting-timelapse` it opens the planting guide.
     */
    journalAction?: string;
}

/**
 * A still or a short loop shot from the game (`WIKI_MEDIA`,
 * `wiki-media.ts`). Its alt text is the row's, in every language; the
 * caption is the page's own line under it.
 */
export interface WikiCaptureFigure {
    kind: 'capture';
    media: WikiMediaId;
    caption: string;
    journalAction?: never;
}

/**
 * A set of tiles, each the game's own art with its name and a line of
 * words under it: the Eeveelution chart, the deposit boxes. Everything a
 * tile says is in its words; the pictures are drawn beside them.
 */
export interface WikiGalleryFigure {
    kind: 'gallery';
    caption: string;
    tiles: readonly WikiGalleryTile[];
    journalAction?: never;
}

export interface WikiGalleryTile {
    /** Drawn left to right: a Pokémon's portrait, then the item it takes. */
    art: readonly WikiArt[];
    label: string;
    detail?: string;
}

export type WikiFigure = WikiTimelapseFigure | WikiCaptureFigure | WikiGalleryFigure;

/**
 * A diagram drawn as plain text: numbered boxes joined by arrows, read in
 * order (an ordered list underneath, so a screen reader hears the steps).
 * Each step is a short label and, if it needs one, a line of detail.
 */
export interface WikiDiagram {
    caption: string;
    steps: readonly { label: string; detail?: string }[];
}

/** The longer explanation, folded under the short one (a `<details>` the reader opens). */
export interface WikiMore {
    paragraphs?: readonly string[];
    bullets?: readonly string[];
    table?: WikiTable;
}

/** A line of text as a key and its params; a param may itself be a keyed text (a dungeon's name). */
export interface WikiText {
    readonly key: string;
    readonly params?: Readonly<Record<string, string | number | WikiText>>;
    /** Said when the key has no row (a dungeon with no name key). */
    readonly fallback?: string;
}

export interface WikiTopic {
    title: string;
    /**
     * The heading's id in the reader, for a topic linked from elsewhere on the
     * page (`/wiki#<id>`). It is the id the static page makes from the title.
     */
    id?: string;
    paragraphs?: readonly string[];
    bullets?: readonly string[];
    /** More bullets, after the English ones, drawn in the player's language (the static pages draw English). */
    keyedBullets?: readonly WikiText[];
    /** Works, but not the way the main Pokémon games (or Explorers of Sky) do it. */
    difference?: string;
    /** Not built, or built only in part. */
    note?: string;
    table?: WikiTable;
    /** A second table when one topic has two shapes of data. */
    extraTable?: WikiTable;
    links?: readonly WikiLink[];
    /** A picture after the topic's text. */
    figure?: WikiFigure;
    /** A diagram after the topic's text, before its picture. */
    diagram?: WikiDiagram;
    /** The rest of the explanation, folded below the topic. */
    more?: WikiMore;
    /**
     * A tool or table the page draws after the topic's text, named by kind:
     * `spawn-finder` is "Where Pokémon live" (`spawn-finder/`), and
     * `floor-generation` is the floor generator's settings by dungeon level
     * (`lib/floor-generation.ts`), in the player's language. The static section
     * page draws each as tables from the same data.
     */
    finder?: 'spawn-finder' | 'floor-generation';
}

/** A short row of links under a section's summary, in the player's language (the static pages draw English). */
export interface WikiKeyedLinks {
    title: WikiText;
    /** Each on an https page, as a `WikiLink`'s. */
    links: readonly { label: WikiText; href: string }[];
}

export interface WikiSection {
    id: string;
    title: string;
    summary: string;
    /**
     * Two short lines under the summary, for the pages a new player reads
     * first: what to know before reading on.
     */
    inShort?: readonly [string, string];
    /** Links to the pages that hold the section's full lists, before its topics. */
    keyedLinks?: WikiKeyedLinks;
    /**
     * A tool the reader draws above the topics, named by kind: `move-list` is
     * every move with its filters (`move-list/`), its own `@defer` chunk.
     */
    tool?: 'move-list';
    /** The game files a section is written from, shown in a disclosure. Paths are app-relative. */
    sources: readonly string[];
    topics: readonly WikiTopic[];
}
