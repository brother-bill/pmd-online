/**
 * British spellings and the American spelling each one becomes.
 *
 * The owner's rule (2026-11-01 consolidation audit): pmd-online is written in
 * American English — color, center, canceled, catalog, judgment, behavior,
 * neighbor, labeled, traveling, license, gray, favorite. `check.mjs` reads
 * this table to keep British spellings out of the files it guards, and its
 * `--fix` mode to rewrite them.
 *
 * Each family below is a list of British stems plus the endings and prefixes
 * they take; `BRITISH_TO_AMERICAN` expands them into one lowercase word →
 * word map, so a lookup is exact and never a pattern guess. A generated form
 * nobody writes ("unflavourably") costs nothing. A word that is spelled the
 * same on both sides of the Atlantic must never land here: "emphasis",
 * "advertise", "dialogue", "cancellation", "propelled" and "burnt" are all
 * American too.
 *
 * Node builtins only, like the other scripts here.
 */

/** `-our` → `-or`: colour, behaviour, neighbour. The stem is the word without `our`. */
const OUR_STEMS = [
    'ard', 'arb', 'arm', 'behavi', 'cand', 'clam', 'col', 'demean', 'endeav', 'fav', 'ferv', 'flav', 'harb', 'hon',
    'hum', 'lab', 'misbehavi', 'misdemean', 'neighb', 'od', 'parl', 'ranc', 'rig', 'rum', 'savi', 'sav', 'splend',
    'succ', 'tum', 'val', 'vap', 'vig',
];
const OUR_ENDINGS = [
    '', 's', 'ed', 'ing', 'ings', 'er', 'ers', 'ful', 'fully', 'less', 'al', 'ally', 'able', 'ably', 'ite', 'ites',
    'ited', 'iting', 'hood', 'hoods', 'ly', 'y', 'ise', 'ised', 'ises', 'ising', 'isation', 'way', 'ways', 'ist', 'ists',
];
const OUR_PREFIXES = ['', 're', 'un', 'dis', 'multi', 'water', 'bi', 'tri', 'off', 'mis'];

/** `-ise` → `-ize` (and `-isation` → `-ization`): the stem is the word without `ise`. */
const ISE_STEMS = [
    'accessor', 'actual', 'agon', 'american', 'anaesthet', 'anonym', 'antagon', 'apolog', 'atom', 'author', 'bapt', 'canonical',
    'capital', 'caramel', 'carbon', 'categor', 'central', 'character', 'civil', 'colon', 'commercial', 'compartmental',
    'computer', 'conceptual', 'contextual', 'critic', 'crystall', 'custom', 'decentral', 'dehuman', 'demon', 'demoral',
    'denormal', 'deput', 'desensit', 'destabil', 'desynchron', 'digit', 'dramat', 'econom', 'emphas', 'energ', 'epitom',
    'equal', 'eulog', 'external', 'familiar', 'fantas', 'fertil', 'fictional', 'final', 'formal', 'fossil', 'galvan',
    'general', 'glamor', 'global', 'harmon', 'hospital', 'human', 'hybrid', 'hypnot', 'hypothes', 'ideal', 'idol',
    'immobil', 'immortal', 'immun', 'individual', 'industrial', 'initial', 'internal', 'international', 'italic', 'item',
    'jeopard', 'legal', 'legitim', 'liberal', 'linear', 'lion', 'local', 'magnet', 'marginal', 'material', 'maxim',
    'mechan', 'memor', 'mesmer', 'metabol', 'militar', 'miniatur', 'minim', 'mobil', 'modern', 'moistur', 'monet',
    'monopol', 'moral', 'motor', 'national', 'natural', 'neutral', 'normal', 'optim', 'organ', 'ostrac', 'oxid',
    'palett', 'parameter', 'parametr', 'pasteur', 'patron', 'penal', 'personal', 'philosoph', 'photosynthes', 'plagiar',
    'plural', 'polar', 'popular', 'pressur', 'priorit', 'public', 'quant', 'random', 'raster', 'rational', 'real',
    'recogn', 'regular', 'revital', 'revolution', 'romantic', 'sanit', 'satir', 'scrutin', 'sensit', 'serial', 'social',
    'special', 'stabil', 'standard', 'steril', 'stigmat', 'styl', 'subsid', 'summar', 'symbol', 'sympath', 'synchron',
    'synthes', 'systemat', 'tantal', 'tender', 'terror', 'theor', 'token', 'trivial', 'tyrann', 'union',
    'urban', 'util', 'vandal', 'vapor', 'vector', 'verbal', 'victim', 'virtual', 'visual', 'vocal', 'vulcan', 'western',
    'winter',
];
const ISE_ENDINGS = ['ise', 'ised', 'ises', 'ising', 'isation', 'isations', 'iser', 'isers', 'isable', 'isably'];
const ISE_PREFIXES = ['', 're', 'un', 'de', 'non', 'pre', 'over', 'under', 'mis', 'auto', 'self'];

/** `-yse` → `-yze`: analyse, paralyse. */
const YSE_STEMS = ['anal', 'catal', 'dial', 'electrol', 'hydrol', 'paral'];
const YSE_ENDINGS = ['yse', 'ysed', 'yses', 'ysing', 'yser', 'ysers', 'ysable'];
const YSE_PREFIXES = ['', 're', 'un', 'over', 'mis'];

/**
 * A doubled `l` before an ending, where American English keeps one: the
 * stress is not on the last syllable (CANcel, LAbel, TRAvel). "Compelled",
 * "controlled", "patrolled" and "rebelled" are stressed on it, so they stay.
 */
const LL_STEMS = [
    'barrel', 'bevel', 'cancel', 'carol', 'channel', 'chisel', 'counsel', 'cudgel', 'dial', 'dishevel', 'drivel', 'duel',
    'enamel', 'equal', 'fuel', 'funnel', 'gravel', 'grovel', 'initial', 'jewel', 'kennel', 'label', 'level', 'libel',
    'marshal', 'marvel', 'medal', 'model', 'panel', 'parcel', 'pedal', 'pencil', 'quarrel', 'ravel', 'revel', 'rival',
    'shovel', 'signal', 'snorkel', 'spiral', 'stencil', 'swivel', 'tassel', 'total', 'towel', 'travel', 'trowel', 'tunnel',
    'unravel', 'yodel',
];
const LL_ENDINGS = ['led', 'ling', 'lings', 'ler', 'lers', 'lous', 'lously', 'list', 'lists', 'lor', 'lors'];
const LL_PREFIXES = ['', 're', 'un', 'pre', 'mis', 'out', 'over', 'de', 'sub'];

/** `-re` → `-er`: centre, metre, theatre. The British stem is the word without `re`. */
const RE_STEMS = [
    'calib', 'cent', 'centimet', 'epicent', 'fib', 'goit', 'kilomet', 'lust', 'meag', 'met', 'millimet', 'mit', 'nanomet',
    'lit', 'millilit', 'sab', 'scept', 'somb', 'spect', 'theat',
];
const RE_ENDINGS = [
    ['re', 'er'], ['res', 'ers'], ['red', 'ered'], ['ring', 'ering'], ['reline', 'erline'], ['relines', 'erlines'],
    ['repiece', 'erpiece'], ['repieces', 'erpieces'], ['regoer', 'ergoer'], ['regoers', 'ergoers'],
];
const RE_PREFIXES = ['', 're', 'off', 'de', 'un'];

/** One-off pairs. Every inflection is spelled out. */
const SINGLE = {
    acknowledgement: 'acknowledgment',
    acknowledgements: 'acknowledgments',
    aeroplane: 'airplane',
    aeroplanes: 'airplanes',
    ageing: 'aging',
    aluminium: 'aluminum',
    amongst: 'among',
    anaemia: 'anemia',
    anaemic: 'anemic',
    analogue: 'analog',
    analogues: 'analogs',
    annexe: 'annex',
    appal: 'appall',
    appals: 'appalls',
    artefact: 'artifact',
    artefacts: 'artifacts',
    catalogue: 'catalog',
    catalogues: 'catalogs',
    catalogued: 'cataloged',
    cataloguing: 'cataloging',
    cheque: 'check',
    cheques: 'checks',
    cosier: 'cozier',
    cosiest: 'coziest',
    cosily: 'cozily',
    cosiness: 'coziness',
    cosy: 'cozy',
    defence: 'defense',
    defences: 'defenses',
    defenceless: 'defenseless',
    distil: 'distill',
    distils: 'distills',
    dreamt: 'dreamed',
    encyclopaedia: 'encyclopedia',
    encyclopaedias: 'encyclopedias',
    enrol: 'enroll',
    enrols: 'enrolls',
    enrolment: 'enrollment',
    enrolments: 'enrollments',
    foetus: 'fetus',
    fulfil: 'fulfill',
    fulfils: 'fulfills',
    fulfilment: 'fulfillment',
    gaol: 'jail',
    gramme: 'gram',
    grammes: 'grams',
    grey: 'gray',
    greyed: 'grayed',
    greyer: 'grayer',
    greyest: 'grayest',
    greying: 'graying',
    greyish: 'grayish',
    greyness: 'grayness',
    greys: 'grays',
    greyscale: 'grayscale',
    greyscaled: 'grayscaled',
    instalment: 'installment',
    instalments: 'installments',
    instil: 'instill',
    instils: 'instills',
    jewellery: 'jewelry',
    judgement: 'judgment',
    judgemental: 'judgmental',
    judgements: 'judgments',
    kilogramme: 'kilogram',
    kilogrammes: 'kilograms',
    leant: 'leaned',
    learnt: 'learned',
    licence: 'license',
    licences: 'licenses',
    licenced: 'licensed',
    likeable: 'likable',
    liveable: 'livable',
    loveable: 'lovable',
    manoeuvrable: 'maneuverable',
    manoeuvre: 'maneuver',
    manoeuvred: 'maneuvered',
    manoeuvres: 'maneuvers',
    manoeuvring: 'maneuvering',
    maths: 'math',
    mediaeval: 'medieval',
    mollusc: 'mollusk',
    molluscs: 'mollusks',
    mould: 'mold',
    moulded: 'molded',
    moulding: 'molding',
    mouldings: 'moldings',
    moulds: 'molds',
    mouldy: 'moldy',
    moult: 'molt',
    moulted: 'molted',
    moulting: 'molting',
    moults: 'molts',
    moustache: 'mustache',
    moustaches: 'mustaches',
    moveable: 'movable',
    offence: 'offense',
    offences: 'offenses',
    plough: 'plow',
    ploughed: 'plowed',
    ploughing: 'plowing',
    ploughs: 'plows',
    practise: 'practice',
    practised: 'practiced',
    practises: 'practices',
    practising: 'practicing',
    pretence: 'pretense',
    pretences: 'pretenses',
    programme: 'program',
    programmes: 'programs',
    pyjama: 'pajama',
    pyjamas: 'pajamas',
    rateable: 'ratable',
    saleable: 'salable',
    sceptic: 'skeptic',
    sceptical: 'skeptical',
    sceptically: 'skeptically',
    scepticism: 'skepticism',
    sceptics: 'skeptics',
    sizeable: 'sizable',
    skilful: 'skillful',
    skilfully: 'skillfully',
    smoulder: 'smolder',
    smouldered: 'smoldered',
    smouldering: 'smoldering',
    smoulders: 'smolders',
    snowplough: 'snowplow',
    snowploughs: 'snowplows',
    speciality: 'specialty',
    specialities: 'specialties',
    spelt: 'spelled',
    spoilt: 'spoiled',
    sulphur: 'sulfur',
    sulphuric: 'sulfuric',
    tranquillity: 'tranquility',
    tyre: 'tire',
    tyres: 'tires',
    unmoveable: 'unmovable',
    unshakeable: 'unshakable',
    useable: 'usable',
    whilst: 'while',
    wilful: 'willful',
    wilfully: 'willfully',
    woollen: 'woolen',
    woollens: 'woolens',
};

/**
 * Adds prefix + stem + British ending → prefix + stem + American ending for
 * every combination. An ending is one string when both spellings share it.
 */
function expand(map, family) {
    for (const stem of family.stems) {
        for (const ending of family.endings) {
            const [british, american] = Array.isArray(ending) ? ending : [ending, ending];
            for (const prefix of family.prefixes) {
                map.set(prefix + family.british(stem, british), prefix + family.american(stem, american));
            }
        }
    }
}

const ize = (ending) => ending.replace(/^is/, 'iz');

function build() {
    /** @type {Map<string, string>} */
    const map = new Map();
    expand(map, {
        stems: OUR_STEMS,
        endings: OUR_ENDINGS,
        prefixes: OUR_PREFIXES,
        british: (stem, ending) => `${stem}our${ending}`,
        american: (stem, ending) => `${stem}or${ize(ending)}`,
    });
    expand(map, {
        stems: ISE_STEMS,
        endings: ISE_ENDINGS,
        prefixes: ISE_PREFIXES,
        british: (stem, ending) => stem + ending,
        american: (stem, ending) => stem + ize(ending),
    });
    expand(map, {
        stems: YSE_STEMS,
        endings: YSE_ENDINGS,
        prefixes: YSE_PREFIXES,
        british: (stem, ending) => stem + ending,
        american: (stem, ending) => stem + ending.replace(/^ys/, 'yz'),
    });
    expand(map, {
        stems: LL_STEMS,
        endings: LL_ENDINGS,
        prefixes: LL_PREFIXES,
        british: (stem, ending) => stem + ending,
        american: (stem, ending) => stem + ending.slice(1),
    });
    expand(map, {
        stems: RE_STEMS,
        endings: RE_ENDINGS,
        prefixes: RE_PREFIXES,
        british: (stem, ending) => stem + ending,
        american: (stem, ending) => stem + ending,
    });
    for (const [british, american] of Object.entries(SINGLE)) map.set(british, american);
    return map;
}

/** Lowercase British word → lowercase American word. */
export const BRITISH_TO_AMERICAN = build();
