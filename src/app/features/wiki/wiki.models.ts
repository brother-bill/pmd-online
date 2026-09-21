/** Plain content, deliberately no HTML: Angular escapes everything we render. */
export interface WikiTable {
    caption: string;
    headings: readonly string[];
    rows: readonly (readonly string[])[];
}

export interface WikiTopic {
    title: string;
    paragraphs?: readonly string[];
    bullets?: readonly string[];
    /**
     * State two of the three this page distinguishes: implemented, but
     * deliberately unlike the main Pokémon games. Rendered as "Different from
     * the main Pokémon games"; a player arriving from mainline needs this
     * separated from a gap, because the fix for one is "learn the rule" and
     * for the other is "wait for it to be built".
     */
    difference?: string;
    /** State three: not built, or built only in part. Rendered as a limitation. */
    note?: string;
    table?: WikiTable;
    /** A second table when one topic genuinely has two shapes of data. */
    extraTable?: WikiTable;
    links?: readonly { label: string; href: string }[];
}

export interface WikiSection {
    id: string;
    title: string;
    summary: string;
    /** Repository-relative evidence for maintainers, shown in a disclosure. */
    sources: readonly string[];
    topics: readonly WikiTopic[];
}
