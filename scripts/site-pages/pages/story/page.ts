/**
 * `/wiki/story/` (#5123): what PMD Online's story is about, safe to read
 * before playing, with each act's big moments kept below a clear warning.
 *
 * Above the warning: the premise (Act 1's blurb), then every RELEASED
 * campaign in the registry's order (`playableStoryCampaigns` with no
 * preview: `released !== false`), each with its name and blurb. An
 * unreleased act is never listed, so the page cannot announce a story the
 * game does not play yet.
 *
 * Then the warning: an h2, a sentence saying what follows, and a link past
 * the spoilers to the page's end.
 *
 * Below it: each released act's card moments, the "What happened" lines of
 * the act-complete card (`features/story/ui/dialog/act-complete-dialog/`),
 * under the card's own title. They are read from `en.json` by key
 * (`story.campaign.<id>.card.moment.<n>`), because the card component is
 * Angular and does not load in Node; `page.spec.ts` holds the keys to the
 * ones the cards name.
 *
 * Every story string is the English pack's. The one hole the moments carry,
 * `{{partner}}`, is filled with the pack's own word for the partner
 * (`PARTNER_KEY`), since a page has no save to name them from.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import type { StoryCampaign } from '../../../../src/app/features/story/lib/campaign.ts';
import { playableStoryCampaigns } from '../../../../src/app/features/story/lib/campaign-registry.ts';
import '../../../../src/app/features/story/lib/campaigns/index.ts';
import { articleNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SitePage } from '../../core/page.ts';

export const STORY_PATH = '/wiki/story/';

/** The contents page the story page sits under. */
export const PARENT_PATH = '/wiki/contents/';

/** The English pack every story string is read from. */
export const EN_PACK = fileURLToPath(new URL('../../../../public/i18n/en.json', import.meta.url));

/** The campaign whose blurb is the premise. */
export const PREMISE_CAMPAIGN_ID = 'act1';

/** The pack's word for the partner, standing in for `{{partner}}` (no save to name them from). */
export const PARTNER_KEY = 'story.register.origin.partner';

/** The ids the warning and the skip link use. */
export const SPOILER_HEADING_ID = 'spoilers';
export const END_ID = 'end';
export const SPOILER_HEADING = 'Spoilers below';

type Pack = Record<string, unknown>;

let enPack: Pack | undefined;

/** The English pack, read once. */
export function englishPack(): Pack {
    return (enPack ??= JSON.parse(readFileSync(EN_PACK, 'utf8')) as Pack);
}

/** The value at a dotted key of a pack, or undefined. */
function at(pack: Pack, key: string): unknown {
    let value: unknown = pack;
    for (const part of key.split('.')) {
        value = value && typeof value === 'object' ? (value as Pack)[part] : undefined;
    }
    return value;
}

/** The English string at a key, with `{{partner}}` filled. Throws on a missing key or any other hole. */
export function english(key: string, pack: Pack = englishPack()): string {
    const value = at(pack, key);
    if (typeof value !== 'string') throw new Error(`en.json has no string at ${key}`);
    return value.replace(/\{\{\s*(\w+)\s*\}\}/g, (hole, name: string) => {
        if (name !== 'partner') throw new Error(`${key}: the story page has no value for ${hole}`);
        return english(PARTNER_KEY, pack);
    });
}

/** The campaigns a player can play, in the registry's order. Unreleased ones never appear. */
export function releasedCampaigns(): readonly StoryCampaign[] {
    return playableStoryCampaigns({ preview: false });
}

/** A line of the page and the key it was read from. */
export interface StoryLine {
    key: string;
    text: string;
}

export interface CampaignEntry {
    id: string;
    name: StoryLine;
    blurb?: StoryLine;
}

const line = (key: string, pack?: Pack): StoryLine => ({ key, text: english(key, pack) });

/** The premise: Act 1's blurb. */
export function premise(pack?: Pack): StoryLine {
    return line(`story.campaign.${PREMISE_CAMPAIGN_ID}.blurb`, pack);
}

/** Every released campaign's name and blurb, in order. */
export function campaignEntries(campaigns: readonly StoryCampaign[] = releasedCampaigns(), pack?: Pack): CampaignEntry[] {
    return campaigns.map(campaign => ({
        id: campaign.id,
        name: line(campaign.nameKey, pack),
        blurb: campaign.blurbKey ? line(campaign.blurbKey, pack) : undefined,
    }));
}

export interface ActMoments {
    id: string;
    /** The card's title ("Act 2: The Toll"). */
    title: StoryLine;
    moments: StoryLine[];
}

/** The moment keys a campaign's card has in the pack, in number order. */
export function momentKeys(campaignId: string, pack: Pack = englishPack()): string[] {
    const base = `story.campaign.${campaignId}.card.moment`;
    const moments = at(pack, base);
    if (!moments || typeof moments !== 'object') return [];
    return Object.keys(moments)
        .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))
        .map(n => `${base}.${n}`);
}

/** Each released act that has a card: its title and its moments, in order. */
export function actMoments(campaigns: readonly StoryCampaign[] = releasedCampaigns(), pack: Pack = englishPack()): ActMoments[] {
    return campaigns.flatMap(campaign => {
        const keys = momentKeys(campaign.id, pack);
        if (keys.length === 0) return [];
        return [{ id: campaign.id, title: line(`story.campaign.${campaign.id}.card.title`, pack), moments: keys.map(key => line(key, pack)) }];
    });
}

/** The body, from what the three readers return. */
export function storyBody(campaigns: readonly StoryCampaign[] = releasedCampaigns(), pack: Pack = englishPack()): Html {
    const entries = campaignEntries(campaigns, pack);
    const acts = actMoments(campaigns, pack);
    return html`<p class="site-lede">${premise(pack).text}</p>
<p>That is where PMD Online’s story begins. It is told in acts, and each one opens as the one before it ends. These are the parts you can play today, in order, without giving anything away.</p>
<section aria-labelledby="acts">
<h2 id="acts">The acts</h2>
<ol>
${entries.map(entry => html`<li id="act-${entry.id}"><strong>${entry.name.text}</strong>${entry.blurb && html`: <span>${entry.blurb.text}</span>`}</li>
`)}</ol>
</section>
<section aria-labelledby="${SPOILER_HEADING_ID}">
<h2 id="${SPOILER_HEADING_ID}">${SPOILER_HEADING}</h2>
<p><strong>Everything after this point gives away what happens in each act: the biggest moment of every act you can finish today, as the game sums it up when you do.</strong></p>
<p><a href="#${END_ID}">Skip the spoilers</a></p>
${acts.map(act => html`<h3 id="moments-${act.id}">${act.title.text}</h3>
<ul>
${act.moments.map(moment => html`<li>${moment.text}</li>
`)}</ul>
`)}</section>
<p id="${END_ID}">That is the story so far. To play it yourself, open <a href="/">PMD Online</a> and start a new adventure.</p>
`;
}

export function pages(): SitePage[] {
    const page: SitePage = {
        path: STORY_PATH,
        title: 'The story of PMD Online: the premise and every act',
        description:
            'What the story of PMD Online, the free Pokémon Mystery Dungeon fan game, is about: the premise and every act, with spoilers kept below a warning.',
        h1: 'The story of PMD Online',
        parent: PARENT_PATH,
        hub: { label: 'The story', order: -1 },
        ogType: 'article',
        body: () => storyBody(),
        jsonLd: site => [articleNode(page, site.origin)],
    };
    return [page];
}
