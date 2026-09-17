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
    note?: string;
    table?: WikiTable;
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
