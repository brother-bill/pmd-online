/** Plain content, deliberately no HTML: Angular escapes everything we render. */
export interface WikiTable {
    caption: string;
    headings: readonly string[];
    rows: readonly (readonly string[])[];
}

/** A link: `/wiki#id` for a section of this page, otherwise an https page elsewhere. */
export interface WikiLink {
    label: string;
    href: string;
}

/**
 * A picture the page draws from the game's own art, named by `kind`: the
 * page knows how to draw each kind (`wiki.component.html`), so content
 * stays plain data with no HTML.
 */
export interface WikiFigure {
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

export interface WikiTopic {
    title: string;
    paragraphs?: readonly string[];
    bullets?: readonly string[];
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
    /**
     * An interactive tool after the topic's text, named by kind:
     * `spawn-finder` is "Where Pokémon live" (`spawn-finder/`). The static
     * section page draws it as tables from the same data.
     */
    finder?: 'spawn-finder';
}

export interface WikiSection {
    id: string;
    title: string;
    summary: string;
    /** The game files a section is written from, shown in a disclosure. Paths are app-relative. */
    sources: readonly string[];
    topics: readonly WikiTopic[];
}
