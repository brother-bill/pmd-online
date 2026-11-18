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
}

export interface WikiSection {
    id: string;
    title: string;
    summary: string;
    /** The game files a section is written from, shown in a disclosure. Paths are app-relative. */
    sources: readonly string[];
    topics: readonly WikiTopic[];
}
