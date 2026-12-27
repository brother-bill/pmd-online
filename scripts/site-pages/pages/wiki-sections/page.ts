/**
 * `/wiki/<section>/` (#5123): every section of the in-game player wiki
 * (`WIKI_SECTIONS`, `features/wiki/wiki.content.ts`) as its own static page.
 * The ids are the in-game ones, so `/wiki#<id>` and `/wiki/<id>/` name the
 * same section.
 *
 * What a page carries, read off `wiki.component.html`:
 * - the summary, then each topic as an `<h2>` with its paragraphs and
 *   bullets, its `difference` and `note` under the reader's own labels, its
 *   tables (caption, `th scope`) and its links;
 * - a link to `/wiki#<id>` is rewritten to `/wiki/<id>/`; an https link
 *   gets `rel="noopener"`; a file the build ships (`/asset-attribution/…`)
 *   is linked as is;
 * - the 'Co-op turns' topic shows the Journal's `story.journal.coop_*` lines
 *   from `public/i18n/en.json`, with the reader's params;
 * - a figure shows its caption, and a still from the CDN when
 *   `FIGURE_STILLS` has one. Its `journalAction` is the Journal's button and
 *   is never rendered here, as on the public reader. A gallery is a list of
 *   its tiles, each picture from the CDN (`renderArt`) beside its words;
 * - a table's `rowArt` is drawn in each row's heading cell, before the name.
 * - a `finder` (the reader's interactive "Where Pokémon live") is drawn as
 *   tables from the same index the reader loads (`liveSpawnIndex`): every
 *   dungeon with its Pokémon, most common first; every Pokémon with the
 *   dungeons it lives in; and the Pokémon that come from somewhere else.
 *   The `floor-generation` finder is the reader's own table of the floor
 *   generator's settings by dungeon level, drawn from the same rows
 *   (`features/wiki/lib/floor-generation.ts`) in English.
 * - the Abilities table (`ABILITY_TABLE`, that table alone) ends each row
 *   with a Discuss button to the ability's Discord post, by the id the
 *   open-moves page gives it (`abilityId`).
 * - a section with a list of its own (`SECTION_LISTS`: every move, on
 *   `/wiki/moves/`) has it first, under the summary, after a line of links to
 *   the topics that follow it.
 * - a section's `keyedLinks` (the 18 move types, on `/wiki/moves/`) are a
 *   row of links before its list and its topics.
 * The reader's "Code sources" disclosure is left out. Every page ends
 * with where to talk about the game (the Discord #feedback forum, which
 * replaced the wiki's comments on 2026-12-09) and a link to the patch notes.
 *
 * A summary outside the core's description length (70–160 characters) gets
 * an override in `DESCRIPTION_OVERRIDES`, pinned by `page.spec.ts`, rather
 * than an edit to the game's wiki text.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import { DANGER_RANGE_TILES } from '../../../../src/app/features/multiplayer/lib/floor-state.ts';
import { ABILITY_TABLE, WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import {
    COMMUNITY_LINKS_CONFIG,
    DISCORD_FEEDBACK_FORUM_URL,
    discordInviteToShow,
} from '../../../../src/app/shared/config/community-links.config.ts';
import { PATCH_NOTES_PATH } from '../patch-notes/page.ts';
import { WIKI_MEDIA, WIKI_MEDIA_MOTION_QUERY, wikiMediaLoop, wikiMediaStill } from '../../../../src/app/features/wiki/wiki-media.ts';
import type {
    WikiArt, WikiDiagram, WikiFigure, WikiGalleryFigure, WikiKeyedLinks, WikiLink, WikiMore, WikiSection, WikiTable, WikiTimelapseFigure, WikiTopic,
} from '../../../../src/app/features/wiki/wiki.models.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { DUNGEON_SPAWN_TABLES } from '../../../../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { liveSpawnIndex } from '../../../../src/app/features/wiki/spawn-finder/spawn-finder-data.ts';
import type { SpawnIndex } from '../../../../src/app/features/wiki/lib/spawn-index.ts';
import { placeText } from '../../../../src/app/features/wiki/lib/spawn-words.ts';
import {
    DUNGEON_MYSTERY_URL,
    FLOOR_GENERATION_ROWS,
    FLOOR_GENERATION_TEXT,
    floorGenerationBands,
    resolveWikiText,
    type WikiText,
} from '../../../../src/app/features/wiki/lib/floor-generation.ts';
import { dungeonPath, portraitRow, portraitUrl, speciesPath } from '../dungeons/wiki-data.ts';
import { ICON_SIZE, iconUrl, rowIcon } from '../items/page.ts';
import { abilityId } from '../open-moves/page.ts';
import { DISCUSS_HEADING, discussButton, discussForm } from '../../core/discuss-button.ts';
import { MOVE_LEARNERS } from '../moves/move-learners.ts';
import { MOVE_FILTERS_SCRIPT, renderMoveList } from '../moves/move-list.ts';
import { articleNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';

/** The contents page every section page sits under. */
export const PARENT_PATH = '/wiki/contents/';

/** The in-game reader the pages point back to. */
export const READER_PATH = '/wiki';

/** The site path of a section's page. */
export function sectionPath(id: string): SitePath {
    return `/wiki/${id}/`;
}

/** The `<title>` of a section's page. */
export function sectionTitle(section: Pick<WikiSection, 'title'>): string {
    return `${section.title} | PMD Online wiki`;
}

/**
 * Descriptions for the sections whose summary is shorter than the core's
 * 70 characters. Written from the section's own summary and topics, naming
 * the game; `page.spec.ts` pins the set to exactly the summaries that miss.
 */
export const DESCRIPTION_OVERRIDES: Readonly<Record<string, string>> = {
    features: 'Everything you can do in PMD Online, the free Pokémon Mystery Dungeon fan game, one linked line each.',
    traps: 'The traps hidden on PMD Online dungeon floors, what each one does when you step on it, and the one tile that helps.',
    statuses: 'Every status condition PMD Online tracks in a dungeon, what each one does to a Pokémon, and how long it lasts.',
    party: 'Your team in PMD Online: levels, experience, moves, evolution and which Pokémon come with you into a dungeon.',
    recruitment: 'Recruit the Pokémon you beat in PMD Online dungeons, and feed them Gummis to raise their IQ and learn IQ skills.',
    home: 'Build, decorate and sleep in your own place in PMD Online, and invite your friends over to visit your home.',
    dojo: 'The dojo in PMD Online: a belt ladder of practice bouts against set teams, and friendly spars with other players.',
    pastimes: 'The Play Yard and other pastimes in PMD Online: games that pay tickets, where nothing can set your progress back.',
    gaps: 'What is missing or not finished yet in PMD Online, and where it still differs from the Pokémon Mystery Dungeon games.',
};

/** The meta description of a section's page: its summary, or its override. */
export function sectionDescription(section: Pick<WikiSection, 'id' | 'summary'>): string {
    return DESCRIPTION_OVERRIDES[section.id] ?? section.summary;
}

/** The reader's labels for a topic's two boxes (`wiki.component.html`). */
export const DIFFERENCE_LABEL = 'Different from the main Pokémon games:';
export const NOTE_LABEL = 'Current limitation:';

/** The topic the reader shows from the Journal's language pack. */
export const COOP_TOPIC_TITLE = 'Co-op turns';
export const COOP_TITLE_KEY = 'story.journal.coop_title';
export const COOP_PARAGRAPH_KEYS = ['story.journal.coop_danger', 'story.journal.coop_clock', 'story.journal.coop_readers'] as const;

/** The params the reader's `t()` passes (`WikiComponent.t`). */
export const COOP_PARAMS: Readonly<Record<string, number>> = {
    range: DANGER_RANGE_TILES,
    seconds: BALANCE.coopTurnTimeoutMs / 1000,
};

/** The English pack the co-op lines come from. */
export const EN_PACK = fileURLToPath(new URL('../../../../public/i18n/en.json', import.meta.url));

/** A still standing in for a figure the reader draws live. */
export interface FigureStill {
    /** Absolute https, on the asset CDN. */
    url: string;
    alt: string;
    width: number;
    height: number;
}

/**
 * The stills by figure kind. The planting time-lapse is drawn live in the
 * reader from the garden's strips, and the CDN has no still of it yet, so
 * the page shows its caption alone until a row lands here.
 */
export const FIGURE_STILLS: Readonly<Partial<Record<WikiTimelapseFigure['kind'], FigureStill>>> = {};

/**
 * The figures that are a tool rather than a picture: they run only on the
 * reader (a static page has no scripts), so the page links there under the
 * caption, at the section the figure belongs to.
 */
export const READER_FIGURES: Readonly<Partial<Record<WikiFigure['kind'], string>>> = {
    'damage-calculator': 'Open the damage calculator',
};

/** The ids the frame or this module already uses on every page. */
const RESERVED_IDS = new Set(['main', 'discussion-and-patch-notes']);

let enPack: Record<string, unknown> | undefined;

/** A key of the English pack with `{{param}}` holes filled. Throws on a missing key or an unfilled hole. */
export function translate(key: string, params: Readonly<Record<string, string | number>>, pack?: Record<string, unknown>): string {
    const source = pack ?? (enPack ??= JSON.parse(readFileSync(EN_PACK, 'utf8')) as Record<string, unknown>);
    let value: unknown = source;
    for (const part of key.split('.')) {
        value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
    }
    if (typeof value !== 'string') throw new Error(`en.json has no string at ${key}`);
    return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (hole, name: string) => {
        if (!Object.hasOwn(params, name)) throw new Error(`${key}: no value for ${hole}`);
        return String(params[name]);
    });
}

/** A heading's id: its words, lowercased and hyphenated, unique on the page. */
export function topicIds(topics: readonly Pick<WikiTopic, 'title'>[]): string[] {
    const used = new Set(RESERVED_IDS);
    return topics.map(topic => {
        const base =
            topic.title
                .normalize('NFKD')
                .replace(/[̀-ͯ]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '') || 'topic';
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        return id;
    });
}

/** Where a wiki link goes on the static site: `/wiki#id` becomes the section's page, the rest stay. */
export function rewriteHref(href: string): string {
    const match = /^\/wiki#([a-z][a-z-]*)$/.exec(href);
    return match ? sectionPath(match[1]) : href;
}

function renderLink(link: WikiLink, site: SiteContext): Html {
    const href = rewriteHref(link.href);
    if (href !== link.href) return site.link(href, link.label);
    if (href.startsWith('https://')) return html`<a href="${href}" rel="noopener">${link.label}</a>`;
    // A file the build ships from public/ (the asset attribution records);
    // the core's check fails the build if it is not in the output.
    if (/^\/[^#?]*\.[a-z0-9]+$/.test(href)) return html`<a href="${href}">${link.label}</a>`;
    throw new Error(`wiki link "${href}" is neither a section, an https page nor a shipped file`);
}

/** A portrait's square on a static page, in CSS px: the CDN's 40px face at twice its size. */
export const PORTRAIT_SIZE = 80;

/**
 * A `WikiArt` as an `<img>` on the CDN: an item's icon (the first link of
 * its chain, as the item pages draw it) or a species' portrait from the
 * snapshot. It always stands beside its name in words, so its alt is empty,
 * as the reader's `aria-hidden` art. Nothing for a species the snapshot has
 * no portrait for.
 */
export function renderArt(art: WikiArt, size: number = ICON_SIZE): Html | null {
    if (art.kind === 'item') {
        const icon = rowIcon(art.itemId);
        if (!icon) return null;
        const fit = icon.strip ? 'object-fit: cover; object-position: left center' : 'object-fit: contain';
        return html`<img src="${iconUrl(icon)}" alt="" width="${size}" height="${size}" loading="lazy" style="width: ${size}px; height: ${size}px; ${fit}; vertical-align: middle">`;
    }
    const row = portraitRow(art.species);
    if (!row) return null;
    return html`<img src="${portraitUrl(row)}" alt="" width="${size}" height="${size}" loading="lazy" style="width: ${size}px; height: ${size}px; object-fit: contain; vertical-align: bottom">`;
}

function renderTable(table: WikiTable): Html {
    const abilities = table === ABILITY_TABLE;
    const markup = html`<table>
<caption>${table.caption}</caption>
<thead><tr>${table.headings.map(heading => html`<th scope="col">${heading}</th>`)}${abilities && html`<th scope="col">${DISCUSS_HEADING}</th>`}</tr></thead>
<tbody>
${table.rows.map((row, r) => html`<tr>${row.map((cell, i) => (i === 0
        ? html`<th scope="row">${(table.rowArt?.[r] ?? []).map(art => html`${renderArt(art)} `)}${cell}</th>`
        : html`<td>${cell}</td>`))}${abilities && html`<td>${discussButton('ability', abilityId(row[0]), row[0])}</td>`}</tr>
`)}</tbody>
</table>`;
    return abilities ? discussForm(markup) : html`${markup}
`;
}

/** A gallery: one list item a tile, its pictures, then its name and line in words. */
export function renderGallery(figure: WikiGalleryFigure): Html {
    return html`<figure class="site-gallery">
<ul style="list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 1rem">
${figure.tiles.map(tile => html`<li style="flex: 0 1 11rem; text-align: center">${tile.art.map(art => renderArt(art, art.kind === 'species' ? PORTRAIT_SIZE : ICON_SIZE))}<br><strong>${tile.label}</strong>${tile.detail && html`<br>${tile.detail}`}</li>
`)}</ul>
<figcaption>${figure.caption}</figcaption>
</figure>
`;
}

/**
 * A capture (`WIKI_MEDIA`): the still in an `<img>` with its English alt,
 * and for a loop a `<source>` that only a reader who has not asked for
 * reduced motion takes. No script either way, and lazy.
 */
export function renderCapture(figure: Extract<WikiFigure, { kind: 'capture' }>, alt: (key: string) => string = key => translate(key, {})): Html {
    const media = WIKI_MEDIA[figure.media];
    const loop = wikiMediaLoop(media);
    return html`<picture>
${loop && html`<source type="image/webp" media="${WIKI_MEDIA_MOTION_QUERY}" srcset="${loop}">
`}<img src="${wikiMediaStill(media)}" alt="${alt(media.altKey)}" width="${media.width}" height="${media.height}" loading="lazy" decoding="async">
</picture>
`;
}

/** A figure: the still when there is one, then the caption. Never the Journal's action. */
export function renderFigure(figure: WikiFigure, stills: Readonly<Partial<Record<WikiTimelapseFigure['kind'], FigureStill>>> = FIGURE_STILLS): Html {
    if (figure.kind === 'gallery') return renderGallery(figure);
    if (figure.kind === 'capture') {
        return html`<figure class="site-capture">
${renderCapture(figure)}<figcaption>${figure.caption}</figcaption>
</figure>
`;
    }
    const still = stills[figure.kind];
    return html`<figure>
${still && html`<img src="${still.url}" alt="${still.alt}" width="${still.width}" height="${still.height}" loading="lazy">
`}<figcaption>${figure.caption}</figcaption>
</figure>
`;
}

/** A diagram in words: an ordered list of steps the stylesheet draws as boxes joined by arrows. */
export function renderDiagram(diagram: WikiDiagram): Html {
    return html`<figure class="site-diagram">
<ol>
${diagram.steps.map(step => html`<li><strong>${step.label}</strong>${step.detail && html` <span>${step.detail}</span>`}</li>
`)}</ol>
<figcaption>${diagram.caption}</figcaption>
</figure>
`;
}

/** The longer explanation, folded under the short one. */
export function renderMore(more: WikiMore, title: string): Html {
    return html`<details>
<summary>More about ${title}</summary>
${(more.paragraphs ?? []).map(paragraph => html`<p>${paragraph}</p>
`)}${more.bullets && html`<ul>
${more.bullets.map(bullet => html`<li>${bullet}</li>
`)}</ul>
`}${more.table && renderTable(more.table)}</details>
`;
}


/**
 * The reader's "Where Pokémon live" finder as plain tables: the two views it
 * offers (by dungeon, by Pokémon) and the Pokémon it says come from
 * somewhere other than a dungeon floor.
 */
export function renderSpawnFinder(site: SiteContext, index: SpawnIndex = liveSpawnIndex(DUNGEON_SPAWN_TABLES)): Html {
    const dungeonName = (id: string) => index.dungeonById.get(id)?.name ?? id;
    const living = index.species.filter(species => species.foundIn.length > 0);
    const elsewhere = index.species.filter(species => species.foundIn.length === 0 && species.otherLines.length > 0);
    return html`<div class="spawn-finder">
<p>The reader at ${site.link(READER_PATH, 'the in-game wiki')} has a search box for this list. Here it is in full.</p>
<table>
<caption>Pokémon in each dungeon, most common first</caption>
<thead><tr><th scope="col">Dungeon</th><th scope="col">How to get there</th><th scope="col">Pokémon</th></tr></thead>
<tbody>
${index.dungeons.map(dungeon => html`<tr><th scope="row">${site.link(dungeonPath(dungeon.id), dungeon.name)}</th><td>${dungeon.reach}</td><td>${
        dungeon.rows.map(row => placeText(row.species, row)).join('; ')
    }</td></tr>
`)}</tbody>
</table>
<table>
<caption>Where each Pokémon lives</caption>
<thead><tr><th scope="col">Pokémon</th><th scope="col">Other names</th><th scope="col">Dungeons</th><th scope="col">Recruiting</th></tr></thead>
<tbody>
${living.map(species => html`<tr><th scope="row">${site.link(speciesPath(species.name), species.name)}</th><td>${
        [species.ja && html`<span lang="ja">${species.ja}</span>`, species.es && html`<span lang="es">${species.es}</span>`].filter(Boolean).map((name, i) => (i ? html`, ${name}` : name))
    }</td><td>${species.foundIn.map(({ dungeonId, row }) => placeText(dungeonName(dungeonId), row)).join('; ')}</td><td>${species.recruitLine}</td></tr>
`)}</tbody>
</table>
<table>
<caption>Pokémon that come from somewhere other than a dungeon floor</caption>
<thead><tr><th scope="col">Pokémon</th><th scope="col">Where it comes from</th></tr></thead>
<tbody>
${elsewhere.map(species => html`<tr><th scope="row">${site.link(speciesPath(species.name), species.name)}</th><td>${species.otherLines.join(' ')}</td></tr>
`)}</tbody>
</table>
</div>
`;
}

/** A keyed wiki line (`lib/floor-generation.ts`) in English, through `translate`. */
export function englishWords(text: WikiText): string {
    return resolveWikiText(text, (key, params) => translate(key, params));
}

/** A cell's lines: one is plain text, more are a list. */
export function renderLines(lines: readonly WikiText[]): Html {
    if (lines.length === 1) return html`${englishWords(lines[0])}`;
    return html`<ul>
${lines.map(line => html`<li>${englishWords(line)}</li>
`)}</ul>`;
}

/**
 * The reader's "How floors are generated" table in English: the settings
 * as rows, a column per band of dungeon levels, then the notes and the
 * generator's lineage. Headings under the topic's `<h2>` are `<h3>`.
 */
export function renderFloorGeneration(site: SiteContext): Html {
    const bands = floorGenerationBands();
    const copy = FLOOR_GENERATION_TEXT;
    return html`<div class="floor-generation">
<p>${englishWords(copy.intro)}</p>
<table>
<caption>${englishWords(copy.caption)}</caption>
<thead><tr><th scope="col">${englishWords(copy.settingHeading)}</th>${bands.map(band => html`<th scope="col">${englishWords(copy.bandHeading(band))}</th>`)}</tr></thead>
<tbody>
${FLOOR_GENERATION_ROWS.map(row => html`<tr><th scope="row">${englishWords(row.label)}</th>${bands.map(band => html`<td>${renderLines(row.cell(band))}</td>`)}</tr>
`)}</tbody>
</table>
<h3>${englishWords(copy.notesHeading)}</h3>
<ul>
${copy.notes.map(note => html`<li>${englishWords(note)}</li>
`)}</ul>
<h3>${englishWords(copy.lineageHeading)}</h3>
<p>${englishWords(copy.lineage)}</p>
<ul>
<li><a href="${DUNGEON_MYSTERY_URL}" rel="noopener">${englishWords(copy.lineageLink)}</a></li>
<li>${site.link(sectionPath('credits'), englishWords(copy.creditsLink))}</li>
</ul>
</div>
`;
}

/** A tool figure's link to the reader, at its section. Nothing for a picture. */
export function renderReaderLink(figure: WikiFigure, sectionId: string, site: SiteContext): Html | null {
    const label = READER_FIGURES[figure.kind];
    return label ? html`<p>${site.link(`${READER_PATH}#${sectionId}`, label)}</p>
` : null;
}

function renderTopic(topic: WikiTopic, id: string, site: SiteContext, sectionId: string): Html {
    const coop = topic.title === COOP_TOPIC_TITLE;
    const title = coop ? translate(COOP_TITLE_KEY, COOP_PARAMS) : topic.title;
    const paragraphs = coop ? COOP_PARAGRAPH_KEYS.map(key => translate(key, COOP_PARAMS)) : (topic.paragraphs ?? []);
    return html`<section aria-labelledby="${id}">
<h2 id="${id}">${title}</h2>
${paragraphs.map(paragraph => html`<p>${paragraph}</p>
`)}${topic.bullets && html`<ul>
${topic.bullets.map(bullet => html`<li>${bullet}</li>
`)}</ul>
`}${topic.keyedBullets && html`<ul>
${topic.keyedBullets.map(line => html`<li>${englishWords(line)}</li>
`)}</ul>
`}${topic.difference && html`<p><strong>${DIFFERENCE_LABEL}</strong> ${topic.difference}</p>
`}${topic.note && html`<p><strong>${NOTE_LABEL}</strong> ${topic.note}</p>
`}${topic.diagram && renderDiagram(topic.diagram)}${topic.figure && renderFigure(topic.figure)}${
        topic.figure && renderReaderLink(topic.figure, sectionId, site)
    }${topic.table && renderTable(topic.table)}${topic.extraTable && renderTable(topic.extraTable)}${
        topic.finder === 'spawn-finder' && renderSpawnFinder(site)
    }${topic.finder === 'floor-generation' && renderFloorGeneration(site)}${topic.more && renderMore(topic.more, title)}${topic.links && html`<ul>
${topic.links.map(link => html`<li>${renderLink(link, site)}</li>
`)}</ul>
`}</section>
`;
}

/** The server's invite, for a reader not on it yet: the build's own copy (the reader's fallback). */
const DISCORD_INVITE = discordInviteToShow(COMMUNITY_LINKS_CONFIG);

/** Every page's last section: the Discord #feedback forum, and the game's patch notes. */
function renderDiscussion(section: WikiSection, site: SiteContext): Html {
    return html`<section aria-labelledby="discussion-and-patch-notes">
<h2 id="discussion-and-patch-notes">Discussion and patch notes</h2>
<p>Questions, ideas and corrections to this guide are welcome in the <a href="${DISCORD_FEEDBACK_FORUM_URL}">#feedback forum on Discord</a>${
        DISCORD_INVITE && html` (not on ${COMMUNITY_LINKS_CONFIG.discordServerName} yet? <a href="${DISCORD_INVITE}">Join it first</a>)`
    }. What changed in each release is in the ${site.link(PATCH_NOTES_PATH, 'patch notes')}. You can also ${site.link(`${READER_PATH}#${section.id}`, 'read this section on the in-game reader')}.</p>
</section>
`;
}

/** A list that leads a section's page, with the script and the data file its page then has. */
interface SectionList extends Pick<SitePage, 'script' | 'data'> {
    render(site: SiteContext): Html;
}

/**
 * The lists that lead a section's page, by section id: a table too long to
 * leave its topics findable below it without the links in front
 * ({@link renderTopicLinks}).
 */
export const SECTION_LISTS: Readonly<Record<string, SectionList>> = {
    moves: { render: renderMoveList, script: MOVE_FILTERS_SCRIPT, data: MOVE_LEARNERS },
};

function sectionList(id: string): SectionList | undefined {
    return Object.hasOwn(SECTION_LISTS, id) ? SECTION_LISTS[id] : undefined;
}

/** One line of links to a page's own topics, each by its heading. */
function renderTopicLinks(topics: readonly WikiTopic[], ids: readonly string[]): Html {
    return html`<p>${topics.map((topic, i) => html`${i > 0 && ' · '}<a href="#${ids[i]}">${topic.title}</a>`)}</p>
`;
}

/** A section's row of links, in English; a page of this site is linked by its path. */
export function renderKeyedLinks(keyed: WikiKeyedLinks, site: SiteContext): Html {
    const title = englishWords(keyed.title);
    return html`<nav class="site-keyed-links" aria-label="${title}">
<p><strong>${title}</strong></p>
<ul>
${keyed.links.map(link => {
        const label = englishWords(link.label);
        return html`<li>${link.href.startsWith(`${site.origin}/`)
            ? site.link(link.href.slice(site.origin.length), label)
            : renderLink({ label, href: link.href }, site)}</li>
`;
    })}</ul>
</nav>
`;
}

function body(section: WikiSection, index: number, site: SiteContext): Html {
    const ids = topicIds(section.topics);
    const previous = WIKI_SECTIONS[index - 1];
    const next = WIKI_SECTIONS[index + 1];
    const list = sectionList(section.id);
    return html`<p class="site-lede">${section.summary}</p>
${section.inShort && html`<div class="site-in-short">
<p><strong>In short</strong></p>
<ul>
${section.inShort.map(line => html`<li>${line}</li>
`)}</ul>
</div>
`}${list && renderTopicLinks(section.topics, ids)}${section.keyedLinks && renderKeyedLinks(section.keyedLinks, site)}${list && list.render(site)}${section.topics.map((topic, i) => renderTopic(topic, ids[i], site, section.id))}${renderDiscussion(section, site)}${(previous || next) && html`<nav aria-label="Wiki sections">
<ul>
${previous && html`<li>Previous: ${site.link(sectionPath(previous.id), previous.title)}</li>
`}${next && html`<li>Next: ${site.link(sectionPath(next.id), next.title)}</li>
`}</ul>
</nav>
`}`;
}

export function pages(): SitePage[] {
    return WIKI_SECTIONS.map((section, index) => {
        const { script, data } = sectionList(section.id) ?? {};
        const page: SitePage = {
            path: sectionPath(section.id),
            title: sectionTitle(section),
            description: sectionDescription(section),
            h1: section.title,
            parent: PARENT_PATH,
            hub: { label: section.title },
            ogType: 'article',
            body: site => body(section, index, site),
            jsonLd: site => [articleNode(page, site.origin)],
            ...(script ? { script } : {}),
            ...(data ? { data } : {}),
        };
        return page;
    });
}
