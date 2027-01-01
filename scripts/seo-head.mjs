// What a search engine, an AI assistant or a link preview reads from the
// served index.html (owner 2026-11-28: "is its SEO build well?"), held to one
// list of rules so a later edit of the head cannot quietly drop a tag.
//
// Two halves:
//   - readSeoFacts(document): the facts, read with plain DOM calls. It is
//     self-contained (no imports, no outer names) because the e2e spec hands
//     it to page.evaluate, which ships its source text into the browser.
//   - seoProblems(facts): the rules, one message per broken one.
//
// It also holds what the page draws over itself while it boots (the splash
// and the slow-boot notice) to data-nosnippet, and the static block to a
// place the bootstrap does not wipe, ahead of them (owner 2026-11-29).
//
// Callers: scripts/check-seo-head.mjs (after every production build, on the
// built index.html), scripts/seo-head.test.mjs (the source and any build on
// disk, through jsdom) and e2e/tests/seo-static-block.spec.ts (the page the
// e2e server serves, which is the built e2e index.html).
//
// No `import.meta` in this file: the e2e project imports it, and Playwright's
// Babel transform mishandles a module that mentions it (see e2e-csp.mjs).

/** The one URL the site claims: canonical, og:url and the JSON-LD's url. */
export const SITE_URL = 'https://pmd-online.com/';

/**
 * Lengths a results page shows without cutting: about 60 characters of title
 * and 155 of description. The floors keep both saying something.
 */
export const SEO_LIMITS = Object.freeze({
    title: Object.freeze({ min: 30, max: 65 }),
    description: Object.freeze({ min: 120, max: 160 }),
    /**
     * Characters of real text the static block before app-root must carry:
     * about 350 words (owner 2026-11-29: 350-500 words of what players search
     * for, under 3-4 subheadings).
     */
    staticText: Object.freeze({ min: 1800 }),
    /** The static block's h2 sections. */
    staticSections: Object.freeze({ min: 3, max: 4 }),
});

/**
 * The id of index.html's static block: a child of body BEFORE app-root,
 * because Angular empties app-root when it bootstraps (owner 2026-11-29: a
 * render that ran the scripts found only the slow-boot notice to quote).
 */
export const STATIC_BLOCK_ID = 'pmd-about';

/**
 * What index.html draws over the page while it boots, by id: the splash and
 * the slow or stuck notice. Each carries data-nosnippet, so a search engine
 * never quotes "Still loading. This can take a little longer after an
 * update." (or the wordmark's alt text) as the site's description, and each
 * comes after the static block in the document.
 */
export const BOOT_OVERLAY_IDS = Object.freeze(['pmd-boot-splash', 'pmd-boot-notice']);

/** Tags that must be present and non-empty, by name or property. */
export const REQUIRED_META = Object.freeze([
    'description',
    'theme-color',
    'og:type',
    'og:site_name',
    'og:title',
    'og:description',
    'og:url',
    'og:image',
    'og:image:width',
    'og:image:height',
    'og:image:alt',
    'twitter:card',
    'twitter:title',
    'twitter:description',
    'twitter:image',
]);

/**
 * The facts, from a parsed document (a browser's, or jsdom's).
 * @param {Document} doc
 */
export function readSeoFacts(doc) {
    const clean = text => (text ?? '').replace(/\s+/g, ' ').trim();
    const meta = {};
    for (const tag of Array.from(doc.querySelectorAll('meta[name], meta[property]'))) {
        const key = tag.getAttribute('property') ?? tag.getAttribute('name');
        if (key && !(key in meta)) meta[key] = clean(tag.getAttribute('content'));
    }
    const root = doc.querySelector('app-root');
    const block = doc.getElementById('pmd-about');
    // Where a node sits against another: -1 before it, 1 after, 0 neither
    // (missing, or one holds the other).
    const order = (a, b) => {
        if (!a || !b || a.contains(b) || b.contains(a)) return 0;
        // Node.DOCUMENT_POSITION_FOLLOWING, by number: no outer names here.
        return a.compareDocumentPosition(b) & 4 ? -1 : 1;
    };
    const quotable = node => !node.closest('[data-nosnippet]');
    const placement = () => {
        if (!block) return 'missing';
        if (root && root.contains(block)) return 'inside app-root';
        if (block.parentElement !== doc.body) return 'not a child of body';
        if (order(block, root) !== -1) return 'not before app-root';
        return 'ok';
    };
    // Drop <noscript> from the block's text: a browser running scripts reads
    // its content as raw text, jsdom (scripts off) as markup.
    let staticText = '';
    if (block) {
        const copy = block.cloneNode(true);
        for (const node of Array.from(copy.querySelectorAll('noscript'))) node.remove();
        staticText = clean(copy.textContent);
    }
    return {
        title: clean(doc.title),
        canonical: Array.from(doc.querySelectorAll('link[rel="canonical"]')).map(link => link.getAttribute('href') ?? ''),
        meta,
        jsonLd: Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map(script => script.textContent ?? ''),
        h1: Array.from(doc.querySelectorAll('h1')).map(h1 => ({
            text: clean(h1.textContent),
            inStaticBlock: !!block && block.contains(h1),
        })),
        staticBlock: !!block,
        staticText,
        staticSections: block ? Array.from(block.querySelectorAll('h2')).map(h2 => clean(h2.textContent)) : [],
        staticBlockPlacement: placement(),
        staticBlockQuotable: !!block && quotable(block),
        // BOOT_OVERLAY_IDS, repeated: this function may not read outer names.
        bootOverlays: ['pmd-boot-splash', 'pmd-boot-notice'].map(id => {
            const node = doc.getElementById(id);
            return {
                id,
                present: !!node,
                // Google honors data-nosnippet on div, span and section only.
                nosnippet: !!node && node.hasAttribute('data-nosnippet') && ['DIV', 'SPAN', 'SECTION'].includes(node.tagName),
                afterStaticBlock: order(block, node) === -1,
            };
        }),
    };
}

/**
 * Every broken rule, as a sentence; an empty list is a pass.
 * @param {ReturnType<typeof readSeoFacts>} facts
 * @returns {string[]}
 */
export function seoProblems(facts) {
    const problems = [];
    const within = (label, text, { min, max }) => {
        if (text.length < min || text.length > max) {
            problems.push(`${label} is ${text.length} characters, outside ${min}-${max}: "${text}"`);
        }
    };
    within('<title>', facts.title, SEO_LIMITS.title);
    within('meta description', facts.meta['description'] ?? '', SEO_LIMITS.description);

    for (const key of REQUIRED_META) {
        if (!facts.meta[key]) problems.push(`missing <meta> ${key}`);
    }
    if (facts.canonical.length !== 1 || facts.canonical[0] !== SITE_URL) {
        problems.push(`expected one canonical link to ${SITE_URL}, found ${JSON.stringify(facts.canonical)}`);
    }
    if (facts.meta['og:url'] && facts.meta['og:url'] !== SITE_URL) problems.push(`og:url is ${facts.meta['og:url']}, not ${SITE_URL}`);
    for (const key of ['og:title', 'twitter:title']) {
        if (facts.meta[key] && facts.meta[key] !== facts.title) problems.push(`${key} differs from <title>`);
    }
    for (const key of ['og:description', 'twitter:description']) {
        if (facts.meta[key] && facts.meta[key] !== facts.meta['description']) problems.push(`${key} differs from the meta description`);
    }
    for (const key of ['og:image', 'twitter:image']) {
        const url = facts.meta[key];
        // A preview fetches the card from its own servers: a relative URL is no card.
        if (url && !url.startsWith(SITE_URL)) problems.push(`${key} must be an absolute ${SITE_URL} URL, is ${url}`);
    }
    if (facts.meta['og:image:width'] && facts.meta['og:image:width'] !== '1200') problems.push('og:image:width is not 1200');
    if (facts.meta['og:image:height'] && facts.meta['og:image:height'] !== '630') problems.push('og:image:height is not 630');
    if (facts.meta['twitter:card'] && facts.meta['twitter:card'] !== 'summary_large_image') {
        problems.push(`twitter:card is ${facts.meta['twitter:card']}, not summary_large_image`);
    }

    problems.push(...jsonLdProblems(facts.jsonLd));

    if (facts.h1.length !== 1) problems.push(`expected exactly one <h1>, found ${facts.h1.length}`);
    else if (!facts.h1[0].inStaticBlock) problems.push(`the <h1> is outside #${STATIC_BLOCK_ID}`);
    else if (!facts.h1[0].text) problems.push('the <h1> is empty');

    if (!facts.staticBlock) problems.push(`no #${STATIC_BLOCK_ID} block in the page`);
    else {
        if (facts.staticBlockPlacement !== 'ok') {
            problems.push(`#${STATIC_BLOCK_ID} is ${facts.staticBlockPlacement}: it must be a child of <body> before <app-root>, which bootstrap empties`);
        }
        if (!facts.staticBlockQuotable) problems.push(`#${STATIC_BLOCK_ID} is inside a data-nosnippet element`);
        if (facts.staticText.length < SEO_LIMITS.staticText.min) {
            problems.push(`#${STATIC_BLOCK_ID} carries ${facts.staticText.length} characters of text, fewer than ${SEO_LIMITS.staticText.min}`);
        }
        if (!/not affiliated/i.test(facts.staticText)) problems.push(`#${STATIC_BLOCK_ID} has no "not affiliated" notice`);
        const sections = facts.staticSections.filter(Boolean).length;
        const { min, max } = SEO_LIMITS.staticSections;
        if (sections < min || sections > max) problems.push(`#${STATIC_BLOCK_ID} has ${sections} non-empty <h2> section(s), outside ${min}-${max}`);
    }
    for (const overlay of facts.bootOverlays) {
        if (!overlay.present) problems.push(`no #${overlay.id} in the page`);
        else {
            if (!overlay.nosnippet) problems.push(`#${overlay.id} lacks data-nosnippet (on a div), so a search snippet can quote it`);
            if (facts.staticBlock && !overlay.afterStaticBlock) problems.push(`#${overlay.id} comes before #${STATIC_BLOCK_ID} in the document`);
        }
    }
    return problems;
}

/** The one JSON-LD block: valid JSON, a VideoGame, free, solo and co-op, three languages. */
function jsonLdProblems(blocks) {
    if (blocks.length !== 1) return [`expected one JSON-LD block, found ${blocks.length}`];
    let data;
    try {
        data = JSON.parse(blocks[0]);
    } catch (error) {
        return [`the JSON-LD block is not valid JSON: ${error.message}`];
    }
    const problems = [];
    const list = value => (Array.isArray(value) ? value : value === undefined ? [] : [value]);
    if (data['@context'] !== 'https://schema.org') problems.push('JSON-LD @context is not https://schema.org');
    if (data['@type'] !== 'VideoGame') problems.push(`JSON-LD @type is ${data['@type']}, not VideoGame`);
    for (const key of ['name', 'description', 'genre', 'gamePlatform', 'applicationCategory']) {
        if (!list(data[key]).length) problems.push(`JSON-LD has no ${key}`);
    }
    if (data.url !== SITE_URL) problems.push(`JSON-LD url is ${data.url}, not ${SITE_URL}`);
    const modes = list(data.playMode).map(mode => String(mode).replace(/^https?:\/\/schema\.org\//, ''));
    for (const mode of ['SinglePlayer', 'CoOp']) {
        if (!modes.includes(mode)) problems.push(`JSON-LD playMode lacks ${mode}`);
    }
    const languages = list(data.inLanguage);
    for (const language of ['en', 'es', 'ja']) {
        if (!languages.includes(language)) problems.push(`JSON-LD inLanguage lacks ${language}`);
    }
    const offer = list(data.offers)[0];
    if (!offer || Number(offer.price) !== 0 || !offer.priceCurrency) problems.push('JSON-LD offers is not a price of 0 with a currency');
    return problems;
}
