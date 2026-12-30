/**
 * `/about/` (#5123): the page search engines and AI assistants should quote
 * about PMD Online. The game itself stays at `/`.
 *
 * Every fact that can change is read from the game, never typed here: the
 * feature list is the in-game wiki's `features` section, the party size is
 * `BALANCE.partyMaxPlayers`, a Zosma world's size is the relay's
 * `WORLD_CAPACITY_DEFAULT`, and the languages are `GAME_LANGUAGES`.
 * `page.spec.ts` pins each one to its source.
 *
 * The FAQ is one list of plain-text answers to what players ask about a
 * fan game (owner 2026-11-29: is it free, official, on my phone, a
 * download, playable with friends), written both as the visible questions
 * and as the FAQPage node, so the two can never say different things.
 */
import { WORLD_CAPACITY_DEFAULT } from '@singularity/pmd-contracts';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { GAME_LANGUAGE_NAMES, GAME_LANGUAGES, type GameLanguage } from '../../../../src/app/shared/config/language.config.ts';
import { faqPageNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { JsonLdNode, SiteContext, SitePage } from '../../core/page.ts';
import { ABOUT_PATH, FOOTER_NOTICE, PRIVACY_PATH, SITE_NAME, SITE_ORIGIN } from '../../core/site.ts';

/** The in-game wiki section the feature list is read from. */
export const FEATURES_SECTION_ID = 'features';

/** One feature line: the wiki topic it sits under, the section it points at, and its sentence. */
export interface FeatureLine {
    group: string;
    id: string;
    text: string;
}

export interface FeatureGroup {
    title: string;
    lines: FeatureLine[];
}

/** The wiki's `features` section, one line per link, in its order and grouped by its topics. */
export function featureGroups(): FeatureGroup[] {
    const section = WIKI_SECTIONS.find(s => s.id === FEATURES_SECTION_ID);
    if (!section) throw new Error(`the in-game wiki has no "${FEATURES_SECTION_ID}" section`);
    return section.topics
        .filter(topic => (topic.links?.length ?? 0) > 0)
        .map(topic => ({
            title: topic.title,
            lines: topic.links!.map(link => {
                const id = /^\/wiki#([a-z][a-z-]*)$/.exec(link.href)?.[1];
                if (!id) throw new Error(`feature "${link.label}" links to "${link.href}", not a /wiki section`);
                return { group: topic.title, id, text: link.label };
            }),
        }));
}

/** The game's source code (the repository is public, GPL-3.0: the app's LICENSE). */
export const SOURCE_REPOSITORY = 'https://github.com/brother-bill/pmd-online';

/** The players one party holds, self included. */
export const PARTY_SIZE: number = BALANCE.partyMaxPlayers;

/** The players one Zosma world holds. */
export const ZOSMA_WORLD_SIZE: number = WORLD_CAPACITY_DEFAULT;

/** A language's name in English (`Spanish`), from the platform's own CLDR data. */
const englishName = (code: GameLanguage): string => new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;

/** The game's languages, in Settings' order, each with its English name and its own. */
export function languages(): { code: GameLanguage; english: string; endonym: string }[] {
    return GAME_LANGUAGES.map(code => ({ code, english: englishName(code), endonym: GAME_LANGUAGE_NAMES[code] }));
}

/** `English, Spanish and Japanese`. */
export function languageList(): string {
    const names = languages().map(l => l.english);
    return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * What a signed-in player's game tells the server about the device it runs
 * on (api-time's `pmd/devices/README.md`, the `X-PMD-Device` report), said
 * where the page talks about the account and, field by field, on `/privacy/`. The page is English only.
 */
/** api-time's `PMD_DEVICE_RETENTION_DAYS` (`@singularity/contracts`, which this app does not depend on). */
export const DEVICE_RETENTION_DAYS = 90;

export const DEVICE_NOTE = `When you are signed in, the game also tells the server what you play on: your browser, your operating system, your screen size and your graphics card’s name. They are kept with your account, to help fix problems on the devices players use, and deleted ${DEVICE_RETENTION_DAYS} days after you last play on that device, or with your account.`;

/** The FAQ, plain text: the visible questions and the FAQPage node both read it. */
export function faqEntries(): { question: string; answer: string }[] {
    return [
        {
            question: 'Is PMD Online free?',
            answer: 'Yes. PMD Online is free to play, with no ads and nothing to buy. It is a fan-made passion project.',
        },
        {
            question: 'Is PMD Online an official Pokémon game?',
            answer: `No. ${FOOTER_NOTICE}`,
        },
        {
            question: 'Do I need an account?',
            answer: 'No. You can play without one, and your save stays in your browser. An optional account backs your save up and carries it to your other devices, and it is needed for a few online extras, such as Zosma, the shared town.',
        },
        {
            question: 'Can I play with friends?',
            answer: `Yes. Start a party in town and share its code: a party holds up to ${PARTY_SIZE} players, who explore the same dungeon floors together. Signed-in players can also join Zosma, a shared town where up to ${ZOSMA_WORLD_SIZE} players meet, chat and invite each other into parties.`,
        },
        {
            question: 'Do I need to download anything?',
            answer: 'No. PMD Online runs in your web browser: open pmd-online.com and press Play. There is nothing to download or install, on a computer or on a phone.',
        },
        {
            question: 'Can I play PMD Online on my phone?',
            answer: 'Yes. It runs in a modern browser on a phone or tablet with on-screen touch controls, and on a computer with a keyboard, a mouse or a game controller.',
        },
        {
            question: 'Is PMD Online open source?',
            answer: `Yes. Its source code is on GitHub at ${SOURCE_REPOSITORY}, under the GNU General Public License, version 3.`,
        },
        {
            question: 'Which languages is PMD Online in?',
            answer: `${languageList()}. The game starts in your browser’s language when it has it, and you can switch at any time in Settings.`,
        },
    ];
}

/** The page's description, with the party size and the languages read from the game. */
export function aboutDescription(): string {
    return `PMD Online is a free, fan-made Pokémon Mystery Dungeon game in your browser: no install, no ads. Co-op for up to ${PARTY_SIZE} players, in ${languageList()}.`;
}

/** The VideoGame node: what the game is, for search engines and assistants. */
export function videoGameNode(): JsonLdNode {
    return {
        '@type': 'VideoGame',
        name: SITE_NAME,
        url: `${SITE_ORIGIN}/`,
        description:
            'A free, unofficial fan-made Pokémon Mystery Dungeon game you play in the browser, alone or in co-op parties, with no install and no ads.',
        genre: ['Roguelike', 'Role-playing', 'Dungeon crawler'],
        gamePlatform: 'Web browser',
        applicationCategory: 'Game',
        operatingSystem: 'Any',
        playMode: ['SinglePlayer', 'CoOp'],
        numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: PARTY_SIZE },
        inLanguage: [...GAME_LANGUAGES],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: `${SITE_ORIGIN}/` },
    };
}

/** A feature's link: its static wiki page once that exists, else its section of the in-game wiki, else plain text. */
function featureLink(line: FeatureLine, site: SiteContext): Html {
    const page = `/wiki/${line.id}/`;
    return site.link(site.has(page) ? page : `/wiki#${line.id}`, line.text);
}

function body(site: SiteContext): Html {
    const groups = featureGroups();
    const faq = faqEntries();
    return html`<p class="site-lede">PMD Online is a free, fan-made Pokémon Mystery Dungeon game you play in the browser. There is nothing to install and there are no ads. It is a passion project, made by fans for fans.</p>
<aside aria-labelledby="unofficial">
<h2 id="unofficial">An unofficial fan game</h2>
<p><strong>${FOOTER_NOTICE}</strong></p>
</aside>
<section aria-labelledby="play">
<h2 id="play">Play now</h2>
<p><a class="site-play" href="/">Play PMD Online</a></p>
<p>The game runs at ${site.link('/', 'pmd-online.com')}. To start:</p>
<ol>
<li>Open the game and start a new adventure from the main menu.</li>
<li>Answer a short personality quiz. Your answers decide which Pokémon you become.</li>
<li>Wake up on the beach, meet your partner and follow the story into your first dungeon.</li>
</ol>
<p>The ${site.link('/wiki', 'player wiki')} explains every part of the game with the numbers it uses.</p>
</section>
<section aria-labelledby="features">
<h2 id="features">Features</h2>
${groups.map(
        (group, i) => html`<h3 id="features-${i + 1}">${group.title}</h3>
<ul>
${group.lines.map(line => html`<li>${featureLink(line, site)}</li>
`)}</ul>
`,
    )}</section>
<section aria-labelledby="co-op">
<h2 id="co-op">Co-op with friends</h2>
<p>Start a party in town and share its code, or type in a friend’s. A party holds up to ${PARTY_SIZE} players, who explore the same dungeon floors together, each with their own leader. If you fall, a teammate can revive you.</p>
<p>Zosma is the shared town: sign in and join it, and the square fills with other players. Up to ${ZOSMA_WORLD_SIZE} players share a world, talking in Quick Chat and emotes, and anyone there can invite you into their party.</p>
</section>
<section aria-labelledby="languages">
<h2 id="languages">Languages</h2>
<p>PMD Online is in ${languageList()}. It starts in your browser’s language when it has it, and Settings switches it at any time.</p>
<ul>
${languages().map(l => html`<li>${l.english} (<span lang="${l.code}">${l.endonym}</span>)</li>
`)}</ul>
</section>
<section aria-labelledby="devices">
<h2 id="devices">Devices and controls</h2>
<p>PMD Online runs in a modern browser on a computer, tablet or phone. Every action works three ways:</p>
<ul>
<li>Keyboard, with a mouse where you want one.</li>
<li>A game controller.</li>
<li>Touch, with on-screen buttons on phones and tablets.</li>
</ul>
</section>
<section aria-labelledby="saving">
<h2 id="saving">Saving</h2>
<p>Your game saves in your browser, on the device you play on. No account is needed. An optional account backs your save up and carries it to your other devices.</p>
<p>${DEVICE_NOTE}</p>
<p>What the game stores and counts is on the ${site.link(PRIVACY_PATH, 'Privacy')} page.</p>
</section>
<section aria-labelledby="faq">
<h2 id="faq">Questions and answers</h2>
${faq.map(
        (entry, i) => html`<h3 id="faq-${i + 1}">${entry.question}</h3>
<p>${entry.answer}</p>
`,
    )}</section>
<section aria-labelledby="credits">
<h2 id="credits">Credits</h2>
<p>PMD Online is open source: the code is on <a href="${SOURCE_REPOSITORY}">GitHub</a>, under the GNU General Public License, version 3. It is built on the work of many fans: the Pokémon sprites and portraits come from the PMDCollab community’s SpriteCollab, and the dungeon art from PMD: Origins by Audino and contributors. The ${site.link('/wiki#credits', 'credits')} name every source.</p>
</section>
`;
}

export function pages(): SitePage[] {
    return [
        {
            path: ABOUT_PATH,
            title: 'About PMD Online: a free Pokémon Mystery Dungeon fan game',
            description: aboutDescription(),
            h1: 'About PMD Online',
            hub: { label: 'About PMD Online' },
            body,
            jsonLd: () => [videoGameNode(), faqPageNode(faqEntries())],
        },
    ];
}
