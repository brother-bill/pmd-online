/**
 * `/guide/` (#5123): how to play, in one plain page. Starting out, the
 * controls, a dungeon's basics, saving, playing together and the settings
 * worth knowing, each linking into the wiki for depth.
 *
 * Everything the game itself decides comes from the game: the first dungeon
 * is `DUNGEON_REGISTRY[0]`, the partners are `PARTNER_CANDIDATES`, the
 * numbers are `BALANCE`'s, the menu and setting names are the English pack's,
 * and the control tables are `controls.ts`, built from
 * `input-bindings.config.ts`. The anywhere shortcuts (the report and the
 * quick mute, `GLOBAL_ACTIONS`) are the Controls screen's own "Everywhere"
 * section, so they are a table like the rest, and the quick mute's entry
 * under Settings takes its key from the same bindings. `page.spec.ts` holds
 * each of those.
 *
 * JSON-LD: an Article. Not HowTo: Google retired the HowTo rich result, so
 * it would be markup nothing reads.
 */
import { WORLD_CAPACITY_DEFAULT } from '@singularity/pmd-contracts';
import { PARTNER_CANDIDATES } from '../../../../src/app/features/story/config/partner-registry.ts';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { DUNGEON_REGISTRY } from '../../../../src/app/shared/config/dungeon-registry.ts';
import { GAME_LANGUAGE_NAMES, GAME_LANGUAGES } from '../../../../src/app/shared/config/language.config.ts';
import { articleNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import type { BasicRow, ControlSection, MuteShortcut, PadNameRow, Translate } from './controls.ts';
import { loadControls } from './ngx-ui-shim.ts';

export const GUIDE_PATH = '/guide/';

/** The page's sections, in order: the "On this page" list and each `<h2 id>`. */
export const GUIDE_SECTIONS = [
    { id: 'starting', title: 'Starting out' },
    { id: 'controls', title: 'Controls' },
    { id: 'dungeons', title: 'Dungeon basics' },
    { id: 'saving', title: 'Saving and accounts' },
    { id: 'together', title: 'Playing together' },
    { id: 'settings', title: 'Settings worth knowing' },
] as const;

export type WikiSectionId = (typeof WIKI_SECTIONS)[number]['id'];

/** The first dungeon a new player enters. */
export function firstDungeon() {
    const dungeon = DUNGEON_REGISTRY[0];
    if (!dungeon) throw new Error('guide: DUNGEON_REGISTRY is empty');
    return dungeon;
}

/** "a, b and c". */
export function listAnd(items: readonly string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const percent = (fraction: number) => `${Math.round(fraction * 100)}%`;

/**
 * A link into the wiki for depth: the static page `/wiki/<id>/` once it
 * exists, the in-game wiki's own section (`/wiki#<id>`) until then.
 */
export function wikiLink(site: SiteContext, id: string, label: string): Html {
    if (!WIKI_SECTIONS.some(section => section.id === id)) throw new Error(`guide: no wiki section "${id}"`);
    const page = `/wiki/${id}/`;
    return site.link(site.has(page) ? page : `/wiki#${id}`, label);
}

/** What the page's tables are built from, loaded once by `pages()`. */
export interface GuideData {
    t: Translate;
    basics: BasicRow[];
    sections: ControlSection[];
    padNames: PadNameRow[];
    mute: MuteShortcut;
}

export async function loadGuideData(): Promise<GuideData> {
    const controls = await loadControls();
    const t = controls.translator();
    return { t, basics: controls.basicRows(), sections: controls.controlSections(t), padNames: controls.padNameRows(t), mute: controls.muteShortcut(t) };
}

function basicsTable(rows: readonly BasicRow[]): Html {
    return html`<table>
<caption>The basics, as the game's Settings screen lists them</caption>
<thead><tr><th scope="col">Action</th><th scope="col">Keys</th><th scope="col">Pad</th><th scope="col">Touch</th></tr></thead>
<tbody>
${rows.map(row => html`<tr><th scope="row">${row.label}</th><td>${row.keyboard}</td><td>${row.controller}</td><td>${row.touch}</td></tr>
`)}</tbody>
</table>
`;
}

function padNamesTable(rows: readonly PadNameRow[]): Html {
    return html`<table>
<caption>The same buttons on other controllers</caption>
<thead><tr><th scope="col">Xbox</th><th scope="col">PlayStation</th><th scope="col">Nintendo</th></tr></thead>
<tbody>
${rows.map(row => html`<tr><th scope="row">${row.xbox}</th><td>${row.playstation}</td><td>${row.nintendo}</td></tr>
`)}</tbody>
</table>
`;
}

function sectionTable(section: ControlSection): Html {
    return html`<section aria-labelledby="controls-${section.id}">
<h3 id="controls-${section.id}">${section.heading}</h3>
${section.intro.map(line => html`<p>${line}</p>
`)}<table>
<caption>${section.heading}: keyboard, controller and touch</caption>
<thead><tr><th scope="col">Action</th><th scope="col">Keys</th><th scope="col">Pad</th><th scope="col">Touch</th></tr></thead>
<tbody>
${section.rows.map(row => html`<tr><th scope="row">${row.label}</th><td>${row.keyboard}</td><td>${row.controller}</td><td>${row.touch}</td></tr>
`)}</tbody>
</table>
</section>
`;
}

function startingSection(site: SiteContext, t: Translate): Html {
    const dungeon = firstDungeon();
    return html`<section aria-labelledby="starting">
<h2 id="starting">Starting out</h2>
<ol>
<li>Open ${site.link('/', 'pmd-online.com')} in a web browser on a computer, a phone or a tablet. There is nothing to install and nothing to pay. The title screen says what to press: “${t('title.prompt.keyboard')}” with a keyboard, “${t('title.prompt.gamepad')}” with a controller, “${t('title.prompt.touch')}” on a touch screen.</li>
<li>Choose ${t('common_play')} on the main menu. A new game starts with a personality quiz, and you pick its length first: ${t('personality_quiz.modes.standard')} or ${t('personality_quiz.modes.long')}. The long one asks more questions, for a more settled result. Your answers decide your nature. Each nature suits two Pokémon, shown side by side, and you choose which of the two you become: the first is male and the second female, and each shows its gender beside its name. If neither feels like you, “${t('personality_quiz.choice.neither')}” opens every starter to choose from, and there you choose male or female yourself. Your nature stays the one the quiz gave you.</li>
<li>Then pick your partner, the friend who goes everywhere with you. The list holds ${PARTNER_CANDIDATES.length} Pokémon, every partner of the Mystery Dungeon games, with the one you became left out: ${listAnd(PARTNER_CANDIDATES)}.</li>
<li>You wake on a beach with your partner, and someone needs rescuing. Agree to help, and the two of you head straight into ${dungeon.displayName}, the first dungeon. When the rescue is done you reach Pokémon Square, the town everything else starts from.</li>
</ol>
<p>${wikiLink(site, 'features', 'What the game has to offer')} lists everything there is to do after that, and ${wikiLink(site, 'exploring', 'Dungeons & town')} explains how the story and the world map open up.</p>
</section>
`;
}

/** The Controls screen's section for the actions live on every screen (`GLOBAL_ACTIONS`). */
function anywhereSection(data: GuideData): ControlSection {
    const global = data.sections.find(section => section.id === 'global');
    if (!global) throw new Error('guide: the Controls screen has no "global" section');
    return global;
}

function controlsSection(data: GuideData): Html {
    const anywhere = anywhereSection(data);
    return html`<section aria-labelledby="controls">
<h2 id="controls">Controls</h2>
<p>The game plays with a keyboard (and mouse), a controller, or a touch screen, and every action works with all three. On a phone or tablet an on-screen pad appears: a stick, the A, B, X and Y buttons, L and R, and START. Every key and button below is a default. To change one, open ${data.t('common_settings')} and choose “${data.t('story.settings.controls.change')}” under ${data.t('story.settings.controls.title')}.</p>
${basicsTable(data.basics)}<p>The tables below are every control the Controls screen lists, grouped as it groups them. Controller buttons are named the Xbox way; the game reads buttons by position, so on another controller press the button in the same place:</p>
${padNamesTable(data.padNames)}<p>The last table, “${anywhere.heading}”, holds the shortcuts that work on any screen: ${listAnd(anywhere.rows.map(row => `“${row.label}”`))}.</p>
${data.sections.map(sectionTable)}</section>
`;
}

function dungeonsSection(site: SiteContext): Html {
    return html`<section aria-labelledby="dungeons">
<h2 id="dungeons">Dungeon basics</h2>
<h3 id="dungeons-turns">Turns</h3>
<p>A dungeon is played in turns. Walking a tile, attacking, using a move or using an item each take one turn, and the enemies act when you do, so take your time. Where you stand and which way you face matter. Find the stairs on each floor; the last floor holds a boss. A floor allows ${BALANCE.floorTurnLimit.toLocaleString('en-US')} turns: you get three warnings, then a wind sweeps the team out. What a floor can hold is in ${wikiLink(site, 'floors', 'Inside a floor')}.</p>
<p>Watch three numbers: HP, your health; PP, which each move spends (the regular attack costs none); and the Belly, which drops as you take turns. At an empty Belly you lose HP every turn, so eat. More in ${wikiLink(site, 'battle', 'Battle calculations')} and ${wikiLink(site, 'moves', 'Moves')}.</p>
<h3 id="dungeons-items">Items</h3>
<p>Items and piles of Poké lie on the floors. Food refills the Belly, seeds and orbs have one effect each, and a Pokémon can hold one item. A Reviver Seed brings back a fainted Pokémon, and an Escape Orb takes the team home with everything it carries. In a Kecleon shop, an item you pick up is owed for: pay at the counter. Back in town, Kangaskhan stores items and Persian banks Poké. More in ${wikiLink(site, 'items', 'Items & effects')}.</p>
<h3 id="dungeons-recruiting">Recruiting</h3>
<p>When your leader knocks out a wild Pokémon, it may ask to join. A recruit can join the team or go to storage. A beaten boss can join only on a later visit, unless it is shiny. Your dungeon team is the leader and one partner. More in ${wikiLink(site, 'recruitment', 'Recruitment & IQ')} and ${wikiLink(site, 'party', 'Your team')}.</p>
<h3 id="dungeons-fainting">Fainting</h3>
<p>If your leader faints on a solo run and no Reviver Seed saves it, the team collapses: you lose the Poké you carried and about ${percent(BALANCE.collapseItemLossPct)} of the bag. Poké banked with Persian and items in storage are safe. A friend can rescue you instead: signed in, you can post an SOS on the bulletin board, and anyone can share a rescue code. In a party, falling does not end your run. A teammate can revive you with a Reviver Seed from their own bag, and reaching the next floor brings you back at 1 HP. More in ${wikiLink(site, 'rank', 'Team rank & jobs')}.</p>
</section>
`;
}

function savingSection(site: SiteContext, t: Translate): Html {
    return html`<section aria-labelledby="saving">
<h2 id="saving">Saving and accounts</h2>
<p>The game saves as you play, into your browser's own storage on that device. There is no save button, and it keeps working offline. It also means the save belongs to that browser: another browser or device starts fresh, and clearing the site's data in your browser deletes it.</p>
<p>Signing in fixes that. Choose Account on the main menu (or Account in ${t('common_settings')}) and sign in with Google or Twitch. Your save is then backed up to the cloud and restored on any device you sign in on. Signing in also turns on rescues between players and Zosma, the public town. If the account server cannot be reached, the game keeps saving on the device and syncs when it can. Signing out keeps your progress on the device.</p>
<p>You can also keep more than one adventure, in save slots. ${t('saveSlots.hint')} The extra slots open once you finish the first story.</p>
</section>
`;
}

function togetherSection(site: SiteContext): Html {
    return html`<section aria-labelledby="together">
<h2 id="together">Playing together</h2>
<h3 id="together-party">A party</h3>
<p>Talk to Chimecho in Pokémon Square to open Play Together. Start a party and share its code, or type in a friend's. A party holds up to ${BALANCE.partyMaxPlayers} players, and each brings their leader. Everyone sees the same dungeon floor and fights side by side; a round waits only for players near an enemy. If you reload the page, the game rejoins your party for ${Math.round(BALANCE.partyRejoinTtlMs / 60000)} minutes.</p>
<p>A party links the players' browsers directly, so it needs no account. Trades, spars and home visits happen in the party too.</p>
<h3 id="together-zosma">Zosma, the public town</h3>
<p>Signed in, open Play Together and press Join to enter Zosma. The square and the districts fill with other players: up to ${WORLD_CAPACITY_DEFAULT} in one world. Strangers see your Pokémon, outfit and rank under a made-up name. Quick Chat and emotes reach everyone in the same place, while Team Talk, the free typing, stays in your party. Leave takes you out without touching your party.</p>
<p>To bring someone into your party, press Invite on their row of the roster. An invite lapses after ${Math.round(BALANCE.partyInviteTimeoutMs / 1000)} seconds. Mute &amp; hide hides a stranger and turns down their invites.</p>
<p>More in ${wikiLink(site, 'multiplayer', 'Playing together')} and ${wikiLink(site, 'trading-rescues', 'Trading & the Trade Post')}.</p>
</section>
`;
}

/**
 * The quick mute, as `mute-shortcut.component.ts` describes it: every sound
 * off or back on, from anywhere, dialogs included; Cmd for Ctrl on a Mac;
 * remappable; the HUD dock's speaker button while muted; and on touch, the
 * Master slider. `page.spec.ts` holds each claim to that file.
 */
function muteText(data: GuideData): Html {
    const { t, mute } = data;
    const mac = mute.macKeys ? html` (${mute.macKeys} on a Mac)` : '';
    return html`Press ${mute.keys}${mac} to turn every sound in the game off, and press it again to turn sound back on. It works from anywhere, dialogs included, and its key can be changed with “${t('story.settings.controls.change')}”. While the game is muted, a “${t('story.settings.audio.mute.indicator')}” button with a speaker shows on the HUD; press it to turn sound back on. On a touch screen, use the ${t('story.settings.audio.master')} slider under ${t('story.settings.audio.title')} instead.`;
}

function settingsSection(data: GuideData): Html {
    const t = data.t;
    return html`<section aria-labelledby="settings">
<h2 id="settings">Settings worth knowing</h2>
<p>${t('common_settings')} is on the main menu, and on the menu in town and in a dungeon (the basics table above gives the menu's key and button).</p>
<dl>
<dt>${t('story.settings.interface.scaleLabel')}</dt>
<dd>${t('story.settings.interface.scaleHint')} If text is hard to read, raise it.</dd>
<dt>${t('story.settings.language.label')}</dt>
<dd>${t('story.settings.language.hint')} The game comes in ${GAME_LANGUAGES.map((code, i) => html`${i > 0 && (i === GAME_LANGUAGES.length - 1 ? ' and ' : ', ')}<span lang="${code}">${GAME_LANGUAGE_NAMES[code]}</span>`)}, and starts in your browser's language when it is one of them.</dd>
<dt>${t('story.settings.interface.motionLabel')}</dt>
<dd>${t('story.settings.interface.motionHint')}</dd>
<dt>${t('story.settings.interface.readAloud.label')}</dt>
<dd>${t('story.settings.interface.readAloud.hint')}</dd>
<dt>${data.mute.label}</dt>
<dd>${muteText(data)}</dd>
<dt>${t('story.settings.controls.title')}</dt>
<dd>Every control in the tables above can be changed with “${t('story.settings.controls.change')}”.</dd>
</dl>
</section>
`;
}

export function guideBody(site: SiteContext, data: GuideData): Html {
    return html`<p class="site-lede">PMD Online is a free Pokémon Mystery Dungeon fan game you play in the browser. This guide covers your first steps, the controls and the basics of a dungeon; the wiki has the rest.</p>
<nav aria-labelledby="on-this-page">
<h2 id="on-this-page">On this page</h2>
<ul>
${GUIDE_SECTIONS.map(section => html`<li><a href="#${section.id}">${section.title}</a></li>
`)}</ul>
</nav>
${startingSection(site, data.t)}${controlsSection(data)}${dungeonsSection(site)}${savingSection(site, data.t)}${togetherSection(site)}${settingsSection(data)}`;
}

export async function pages(): Promise<SitePage[]> {
    const data = await loadGuideData();
    const page: SitePage = {
        path: GUIDE_PATH,
        title: 'How to play PMD Online: a beginner’s guide',
        description:
            'How to play PMD Online, the free Pokémon Mystery Dungeon fan game: starting out, controls, dungeons, saving, playing with friends and settings.',
        h1: 'How to play PMD Online',
        nav: { label: 'How to play', order: 0 },
        hub: { label: 'How to play', order: 0 },
        ogType: 'article',
        body: site => guideBody(site, data),
    };
    page.jsonLd = [articleNode(page)];
    return [page];
}
