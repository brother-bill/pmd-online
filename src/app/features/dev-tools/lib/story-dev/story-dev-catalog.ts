/**
 * What the story browser lists, built from the registries
 * (Dev tools → Story → Story browser, owner 2026-10-26: "i am not sure
 * what our game has to offer as a whole and I need to start testing
 * everything + dialogs").
 *
 * - Acts and chapters are the campaign registry's campaigns and beats.
 * - Cutscenes are the story line's playable steps (`story-timeline.ts`).
 * - Dialogs are the `story.*` subtree of the live translation pack: every
 *   node that holds lines is one dialog, its lines in key order.
 * - Quests are `STORY_QUESTS`, with their chains.
 *
 * The one hand-written table is `STORY_BEAT_DEV_INFO`: a human name and
 * chapter number per beat, plus what the beat's scene writes that the
 * registry cannot say (a one-shot flag, a plot deed). It is held to the
 * registry by `story-dev-catalog.spec.ts`: a beat without a row, or a row
 * without a beat, fails the suite, and the UI falls back to the beat id so
 * a new beat is listed even before it is named.
 *
 * Developer-only, so English inline (no i18n keys). Pure: no Angular.
 */
import type { StoryCampaign } from '../../../story/lib/campaign';
import { BOSS_ENCOUNTERS } from '../../../dungeon/config/boss-encounters.config';
import { guardianVoice } from '../../../dungeon/config/guardian-voices.config';
import { bossFloorDungeon } from './story-timeline';
import type { StoryBeatEffects, StoryStep, TimelineDungeon } from './story-timeline';
import { plainStoryText } from '../../../story/ui/dialog/story-text-dialog/story-markup';
import { PLOT_GRANT_BEAT } from '../../../../shared/config/home.config';
import { HOME_ARRIVAL_BEAT } from '../../../story/lib/home-arrival';

export interface StoryBeatDevInfo {
    /** Doc 15's / doc 19's numbering, e.g. 'A1-4'. */
    chapter: string;
    title: string;
    /** Where it plays and what drives it, for the row's note. */
    scene: string;
    effects?: StoryBeatEffects;
}

/**
 * Every shipped beat, named. Chapter numbers are doc 15's (Act 1) and
 * doc 19's order (the Square). Effects are the writes the beat's own scene
 * makes beside `markBeat`, read from the scenes:
 * `act1.tutorial` — `DungeonScene`'s memory room sets `tutorial-child-found`
 * and the run's settlement grants the tutorial tent, which records
 * `square.plot` (`HomeDeedsService.grantTutorialPlot`);
 * `act1.alakazam-sighting` — `HubWorldScene` sets `team-alakazam-intro`;
 * `square.plot` — `HubWorldScene` grants the plot (`HomeDeedsService.grantPlot`).
 */
export const STORY_BEAT_DEV_INFO: Readonly<Record<string, StoryBeatDevInfo>> = {
    'act1.awakening': {
        chapter: 'A1-1',
        title: 'The awakening on the beach',
        scene: 'Beach cold open (BeachIntroScene). Plays before the square is ever reached.',
    },
    'act1.tutorial': {
        chapter: 'A1-1b',
        title: 'The lost child: plea, rescue and thanks',
        scene: 'Plea on the beach, the tutorial run, then the family thanks you at home (PlotScene), and the Partner welcomes you to the camp straight after.',
        effects: { flags: ['tutorial-child-found'], grants: ['tutorial-plot'], beats: [PLOT_GRANT_BEAT] },
    },
    'act1.bidoof': {
        chapter: 'A1-2',
        title: 'Bidoof at Tiny Woods',
        scene: 'Boss floor of Tiny Woods: the first boss intro and outro (savings choice).',
    },
    'act1.alakazam-sighting': {
        chapter: 'A1-3',
        title: 'Team Alakazam passes through',
        scene: 'Square entry after Tiny Woods falls.',
        effects: { flags: ['team-alakazam-intro'] },
    },
    'act1.guild-induction': {
        chapter: 'A1-4',
        title: "The Lampkeepers' Guild induction",
        scene:
            "The guild desk in the square, then a town tour (R84): Ampharos asks Tour or Skip, the tour pans the square's stalls and the Guild Grounds' places, and the induction plays in the guild hall, which records the beat (Skip goes straight to the hall; a tour left halfway records nothing). Pushed on the next square entry if you never walk up.",
    },
    'act1.first-graypatch': {
        chapter: 'A1-5',
        title: 'The first graypatch',
        scene: 'An injected room on Mt. Thunder floor 3.',
    },
    'act1.vignette-bell': {
        chapter: 'A1-6',
        title: 'The evening bell',
        scene: 'Square entry after Mt. Blaze falls.',
    },
    'act1.mewtwo': {
        chapter: 'A1-7',
        title: 'Mewtwo at Western Cave',
        scene: 'Boss floor of Western Cave.',
    },
    'act1.wrongness-posted': {
        chapter: 'A1-8a',
        title: 'The wrong job is posted',
        scene: 'The job board in the square.',
    },
    'act1.wrongness-1': {
        chapter: 'A1-8b',
        title: 'The board cancels the job',
        scene: 'The job board in the square.',
    },
    'act1.lugia': {
        chapter: 'A1-9',
        title: 'Lugia, the Act 1 finale',
        scene: 'Boss floor of Surrounded Sea.',
    },
    'home.arrival': {
        chapter: 'A1-H',
        title: 'Arriving home for the first time',
        scene:
            "The plot (PlotScene), on the first arrival: straight after the tutorial family's thanks, in the same sitting. " +
            "A save from before the tutorial handoff hears it after Persian's grant instead.",
    },
    'square.charter': {
        chapter: 'S-1',
        title: 'The founding charter',
        scene: 'Square entry after the guild induction: Ampharos and the ledger, then the Team Log opens.',
    },
    'square.chat-intro': {
        chapter: 'S-2',
        title: 'The Quick Chat badge',
        scene: 'The guild desk in the square.',
    },
    'square.plot': {
        chapter: 'S-3',
        title: 'Persian grants the west-road plot',
        scene: 'Square entry, then a walk to the new plot.',
        effects: { grants: ['plot'] },
    },
    'square.pond': {
        chapter: 'S-4',
        title: 'Whiscash Pond opens',
        scene: "Landing arrival once the pond's door is open (the first graypatch and Tiny Woods, or Bronze rank) and Frosty Forest has fallen.",
    },
    'square.yard': {
        chapter: 'S-5',
        title: 'The Play Yard opens',
        scene: "The Play Yard's table on the Guild Grounds (north road), after Mt. Thunder falls.",
    },
    'square.post-intro': {
        chapter: 'S-6',
        title: "Pelipper's post station",
        scene: "Pelipper's Trade Post counter on the Landing (south road).",
    },
    'act2.sea-sound': {
        chapter: 'A2-0a',
        title: 'The sea sound',
        scene: 'Landing arrival, the first visit after Lugia: the sea heard at dawn (found there, never pushed).',
    },
    'act2.team-alakazam': {
        chapter: 'A2-0b',
        title: 'Team Alakazam, again',
        scene: 'Square entry after Act 1: the team walks in by the gate.',
    },
    'act2.jirachi-day-1': {
        chapter: 'A2-0c',
        title: "A star that yawned (Jirachi's Week, day 1)",
        scene: 'Square entry after Act 1, at night: Jirachi lands on the crossroads stone.',
    },
    'act2.saltlight': {
        chapter: 'A2-1a',
        title: 'Saltlight',
        scene: "Landing arrival, the visit after the sea sound (found there, never pushed): handed to Saltlight's own map, which tells it and sends the player back. Over the Saltlight dusk painting only when Saltlight's painting will not load.",
    },
    'act2.ho-oh': {
        chapter: 'A2-1b',
        title: 'Ho-Oh on the burned tower',
        scene: 'Boss floor of Mt. Faraway.',
    },
    'act2.celebi': {
        chapter: 'A2-1c',
        title: 'Celebi (optional)',
        scene: 'Boss floor of Purity Forest (optional).',
    },
    'act2.cafe-visitor': {
        chapter: 'A2-2a',
        title: 'A legendary customer',
        scene: "Guild Grounds arrival: Latias having tea at the café's front table (found there, never pushed).",
    },
    'act2.latias': {
        chapter: 'A2-2b',
        title: 'Latias at Pitfall Valley',
        scene: 'Boss floor of Pitfall Valley (the choice latias-home).',
    },
    'act2.rascal-heist': {
        chapter: 'A2-2c',
        title: "Team Rascal's heist",
        scene: 'Square entry the night after Pitfall Valley; its "after them?" offers the chase.',
    },
    'act2.rascal-chase': {
        chapter: 'A2-2c+',
        title: 'The back-lanes chase',
        scene: "Offered on square entry after the heist: a solo three-floor story run through the back lanes; the gang's fall plays it.",
    },
    'act2.latios': {
        chapter: 'A2-2d',
        title: 'Latios at Northern Range',
        scene: 'Boss floor of Northern Range.',
    },
    'act2.two-weathers': {
        chapter: 'A2-3a',
        title: 'Two weathers',
        scene: 'Square entry, once Movement 1 or 2 is done.',
    },
    'act2.kyogre': {
        chapter: 'A2-3b',
        title: 'Kyogre at Stormy Sea',
        scene: 'Boss floor of Stormy Sea.',
    },
    'act2.groudon': {
        chapter: 'A2-3c',
        title: 'Groudon at Magma Cavern',
        scene: 'Boss floor of Magma Cavern.',
    },
    'act2.clash': {
        chapter: 'A2-3d',
        title: 'The Clash',
        scene: 'Square entry after Kyogre and Groudon, told over the Sealed Coast painting.',
    },
    'act2.rayquaza': {
        chapter: 'A2-3e',
        title: 'Rayquaza at Sky Tower',
        scene: 'Boss floor of Sky Tower.',
    },
    'act2.jirachi-day-2': {
        chapter: 'A2-4 d2',
        title: "Kecleon's wish (Jirachi's Week, day 2)",
        scene: 'Square entry, the next game day after day 1.',
    },
    'act2.jirachi-day-3': {
        chapter: 'A2-4 d3',
        title: "Chime and the star (Jirachi's Week, day 3)",
        scene: 'Square entry, the next game day after day 2.',
    },
    'act2.jirachi-day-4': {
        chapter: 'A2-4b',
        title: "The Lantern Festival (Jirachi's Week, day 4)",
        scene: 'Landing arrival, the evening of day 4: the festival on the pond (found there, never pushed).',
    },
    'act2.jirachi-day-5': {
        chapter: 'A2-4 d5',
        title: "Whiscash's wish (Jirachi's Week, day 5)",
        scene: 'Square entry, the next game day after day 4.',
    },
    'act2.jirachi-day-6': {
        chapter: 'A2-4 d6',
        title: "The Partner almost wishes (Jirachi's Week, day 6)",
        scene: 'Square entry at dusk, the next game day after day 5.',
    },
    'act2.jirachi-day-7': {
        chapter: 'A2-4c',
        title: "Wish Cave (Jirachi's Week, day 7)",
        scene: 'Boss floor of Wish Cave; also needs Sky Tower.',
    },
    'act2.uxie': {
        chapter: 'A2-5a',
        title: 'Uxie, knowledge',
        scene: 'Boss floor of Foggy Forest.',
    },
    'act2.mesprit': {
        chapter: 'A2-5b',
        title: 'Mesprit, emotion',
        scene: 'Boss floor of Quicksand Cave.',
    },
    'act2.azelf': {
        chapter: 'A2-5c',
        title: 'Azelf, willpower: the first vow',
        scene: 'Boss floor of Crystal Crossing.',
    },
    'act2.old-well': {
        chapter: 'A2-5d',
        title: 'The old well',
        scene: 'Square entry at night, after the three lakes.',
    },
    'act2.epilogue.kecleon-dinner': {
        chapter: 'A2-5e',
        title: "The Kecleon brothers' dinner",
        scene: 'Square entry at dusk, the first after the act card, for a save that has opened the trade post (the epilogue campaign).',
    },
    'act2.epilogue.saltlight': {
        chapter: 'A2-5e',
        title: 'Ampharos goes to Saltlight',
        scene: "Landing arrival after the act card: handed to Saltlight's own map, which tells it and sends the player back. Over the Saltlight dusk painting only when Saltlight's painting will not load.",
    },
    'act3.square-skips': {
        chapter: 'A3-0a',
        title: 'The square skips',
        scene: 'Square entry after the act card (after the Kecleon dinner, when that is due): the light stutters, the brothers side by side.',
    },
    'act3.briefing': {
        chapter: 'A3-0b',
        title: 'The Refrain',
        scene: "Square entry: Team Alakazam by the gate; the Refrain named, the map's blank corner.",
    },
    'act3.halfturn': {
        chapter: 'A3-1a',
        title: 'Halfturn',
        scene: 'Square entry after the Refrain, told over the Halfturn painting.',
    },
    'act3.dialga': {
        chapter: 'A3-1b',
        title: 'Dialga',
        scene: 'Temporal Tower boss floor.',
    },
    'act3.corsola-bound': {
        chapter: '§8.1',
        title: 'Corsola, mochi-bound',
        scene: 'Spacial Rift floor 12, a mid-run mini-boss by the stairs.',
    },
    'act3.palkia': {
        chapter: 'A3-1c',
        title: 'Palkia',
        scene: 'Spacial Rift boss floor.',
    },
    'act3.phione': {
        chapter: 'M1 opt',
        title: 'Phione',
        scene: 'Miracle Sea boss floor (optional).',
    },
    'act3.offer': {
        chapter: 'A3-2a',
        title: 'The Hour Before',
        scene: 'Square entry after both Keepers, over the door-of-dusk painting; the refusal (personal).',
    },
    'act3.long-walk': {
        chapter: 'A3-2b',
        title: 'The Long Walk',
        scene: 'Square entry at or after the next dusk (the real-time wait); the square hands off to the Skyreach waystation, which tells it.',
    },
    'act3.empty-post': {
        chapter: 'A3-3a',
        title: 'The empty post',
        scene: 'Square entry the morning after; Zangoose keeps the post.',
    },
    'act3.stash': {
        chapter: 'A3-3b',
        title: 'The stash',
        scene: 'Square entry, told over the hideout painting.',
    },
    'act3.soul-dew': {
        chapter: 'A3-3c',
        title: 'The Soul Dew',
        scene: 'Guild Grounds arrival, the café (never pushed).',
    },
    'act3.chime': {
        chapter: 'A3-3d',
        title: 'Under the waystation bell',
        scene: "Square offers the climb; the Skyreach story run's boss plays it.",
    },
    'act3.nib': {
        chapter: 'A3-4a',
        title: 'Nib',
        scene: 'Square entry the morning after Chime, over the hideout painting; nib-nickname.',
    },
    'act3.return-to-sender': {
        chapter: 'A3-4b',
        title: 'Return to sender',
        scene: 'Square entry after A3-4a, a montage over the pond; the M shell to Whiscash.',
    },
    'act3.worst-oath': {
        chapter: 'A3-4c',
        title: 'The worst oath',
        scene: 'The guild desk, any visit after A3-4a.',
    },
    'act3.giratina': {
        chapter: 'A3-4d',
        title: 'Giratina',
        scene: 'World Abyss boss floor; yveltal-question.',
    },
    'act3.grief-talk': {
        chapter: 'A3-4e',
        title: 'The grief talk',
        scene: 'Square entry after Giratina, under a night grade.',
    },
    'act3.regigigas': {
        chapter: 'M4 opt',
        title: 'Regigigas',
        scene: 'Concealed Ruins boss floor (optional).',
    },
    'act3.star-dreaming': {
        chapter: 'A3-5c',
        title: 'A star, dreaming',
        scene: 'The Nightmare floor 6, a sleeper by the stairs; wave at it.',
    },
    'act3.wingull-bound': {
        chapter: '§8.1',
        title: 'A Wingull twin, mochi-bound',
        scene: 'The Nightmare floor 9, a mid-run mini-boss by the stairs.',
    },
    'act3.cresselia': {
        chapter: 'A3-5a',
        title: 'Cresselia',
        scene: 'The Nightmare boss floor.',
    },
    'act3.pachirisu-bound': {
        chapter: '§8.1',
        title: 'Pachirisu, mochi-bound',
        scene: 'Dark Crater floor 14, a mid-run mini-boss by the stairs.',
    },
    'act3.darkrai': {
        chapter: 'A3-5b',
        title: 'Darkrai',
        scene: 'Dark Crater boss floor; darkrai-verdict.',
    },
    'act3.arceus': {
        chapter: 'A3-6a',
        title: 'Arceus',
        scene: 'Hidden Land boss floor; Vow 2.',
    },
    'act3.shaymin': {
        chapter: 'M6 opt',
        title: 'Shaymin',
        scene: 'Sky Peak Summit boss floor (optional).',
    },
    'act3.the-road-north': {
        chapter: 'A3-7a',
        title: 'The Observatory',
        scene: 'Square entry after Arceus, over the Observatory painting.',
    },
    'act3.reshiram': {
        chapter: 'A3-7b',
        title: 'Reshiram',
        scene: 'Wyvern Hill boss floor, if the first door taken.',
    },
    'act3.zekrom': {
        chapter: 'A3-7b',
        title: 'Zekrom',
        scene: 'Far Amp Plains boss floor, if the first door taken.',
    },
    'act3.charizard-goes': {
        chapter: 'A3-7c',
        title: 'Charizard goes',
        scene: 'Square entry after the dragon, under a dawn grade; records north-dragon.',
    },
    'act3.kyurem': {
        chapter: 'A3-7d',
        title: 'Kyurem',
        scene: 'Vast Ice Mountain boss floor; Alakazam and Tyranitar shown on the summit painting.',
    },
    'act3.map': {
        chapter: 'A3-7e',
        title: 'The map',
        scene: 'Square entry after Kyurem with the eight dungeons cleared, over the summit painting: Alakazam goes gray from the feet up and is gone; the act card.',
    },
    'act3.epilogue.charizard-letter': {
        chapter: '§10.1',
        title: "Charizard's letter",
        scene: 'Square entry after the card, at the board; the P.S. reads north-dragon.',
    },
    'act3.epilogue.charter': {
        chapter: '§10.1',
        title: 'The OVERDUE charter',
        scene: "Square entry after the letter, at the bank: the buyer's purple mochi on Persian's counter, her lead to the old harvest king; alakazam-charter.",
    },    'act4.two-seats': {
        chapter: 'A4-0a',
        title: 'Two seats',
        scene: 'Square entry after Charizard\'s letter (and the charter): Tyranitar on the stone, the map\'s margin note.',
    },
    'act4.harrowfield': {
        chapter: 'A4-1a',
        title: 'Harrowfield',
        scene: "Square entry after Two seats: handed to Harrowfield's own map, which tells it and sends the player back (over the Harrowfield painting only when the village's painting will not load); the shrine carrot is this beat.",
    },
    'act4.calyrex': {
        chapter: 'A4-1b',
        title: 'Calyrex and the crossing',
        scene: 'Apple Woods boss floor, a 20-floor story descent: the steeds, the meal, the little dance, the crossing over plain black; crossing-reply. Personal.',
    },
    'act4.hold-it': {
        chapter: 'A4-1c',
        title: 'Hold it for me',
        scene: 'Square entry after Calyrex, under a night grade.',
    },
    'act4.enamorus': {
        chapter: 'A4-1d',
        title: 'Enamorus',
        scene: 'Tiny Meadow boss floor (optional), a 15-floor story descent.',
    },
    'act4.lastlight': {
        chapter: 'A4-2a',
        title: 'Lastlight',
        scene: 'Square entry after Hold it for me, over the Lastlight painting.',
    },
    'act4.okidogi': {
        chapter: 'A4-2b',
        title: 'Okidogi',
        scene: 'Rock Path boss floor, a 15-floor story descent: the chain snaps; loyal-mercy-okidogi.',
    },
    'act4.munkidori': {
        chapter: 'A4-2c',
        title: 'Munkidori',
        scene: 'Side Path boss floor, a 15-floor story descent: the chain snaps; loyal-mercy-munkidori.',
    },
    'act4.fezandipiti': {
        chapter: 'A4-2d',
        title: 'Fezandipiti',
        scene: 'Forest Path boss floor, a 15-floor story descent: the chain snaps; loyal-mercy-fezandipiti.',
    },
    'act4.masks': {
        chapter: 'A4-2',
        title: 'Kirlia and the three masks',
        scene: 'Square entry after the third Path, over the Lastlight painting.',
    },
    'act4.ogerpon': {
        chapter: 'A4-3a',
        title: 'Ogerpon',
        scene: 'Uproar Forest boss floor, a 20-floor story descent; reads the three loyal-mercy choices.',
    },
    'act4.terapagos': {
        chapter: 'A4-3b',
        title: 'Terapagos',
        scene: 'Crystal Cave Depths boss floor (optional), a 20-floor story descent; the Stellar Lamp is this beat.',
    },
    'act4.festival': {
        chapter: 'A4-4a',
        title: 'Lantern Festival #2',
        scene: 'The Landing pond, evening, on arrival there; reads bidoof-savings and blank-lantern; the Lamp oath.',
    },
    'act4.walk': {
        chapter: 'A4-4b',
        title: 'The walk to the gate',
        scene: 'Square entry on the game day after the festival; opens the Chasm on the map road.',
    },
    'act4.mouth': {
        chapter: 'A4-5a',
        title: 'The mouth',
        scene: 'Silent Chasm B1F, a story floor encounter; darkrai-verdict.',
    },
    'act4.lost-and-found': {
        chapter: 'A4-5b',
        title: 'The Lost and Found',
        scene: 'Silent Chasm B20F, a story floor encounter: Chime, bound.',
    },
    'act4.pecharunt': {
        chapter: 'A4-5c',
        title: 'Pecharunt',
        scene: 'Silent Chasm B40F, the 40-floor descent\'s Keeper; Phase 1 together, with the re-bound Loyal Three (loyal-mercy).',
    },
    'act4.unbinding': {
        chapter: 'A4-5c',
        title: 'The unbinding',
        scene: 'Played by Pecharunt\'s scene after its own beat, per client. Personal.',
    },
    'act4.farewell': {
        chapter: 'A4-5d',
        title: 'The farewell',
        scene: 'Straight on from the unbinding, in Pecharunt\'s scene; Vow 3, the bell rings, then the credits. Personal.',
    },
    'act4.three-seats': {
        chapter: 'A4-6b',
        title: 'Three seats',
        scene: 'Square entry after the farewell, the hill at dusk; the Return follows when due.',
    },
    'act4.return': {
        chapter: 'A4-6c',
        title: 'The Return',
        scene: 'The Old Well and the hill at dusk; the act card. Needs the act\'s required clears. Personal.',
    },
    'epilogue.names': {
        chapter: 'A4-7a',
        title: 'Names, out loud',
        scene: 'Square entry, over the guild hall painting; Nib\'s name back.',
    },
    'epilogue.post': {
        chapter: 'A4-7b',
        title: 'The post',
        scene: 'The square; Chime takes the party post back (chime-post).',
    },
    'epilogue.evensong': {
        chapter: 'A4-7c',
        title: 'Evensong',
        scene: 'Square entry, over the Partner\'s town at dusk; blank-lantern.',
    },
    'epilogue.well': {
        chapter: 'A4-7d',
        title: 'The well',
        scene: 'Square entry, the Old Well at dusk; played only if faraway-ember = take, recorded either way.',
    },
};

/**
 * What sets off a beat whose home is a MAP (`home.kind === 'district'`),
 * which the registry cannot say: the director only knows the map, and a map
 * can play its beat on arrival or at one of its stations (R76, owner: "Not
 * sure why it says Waiting for: entering DistrictSouthScene"; "Nothing plays
 * here"). Read from the scenes that play them:
 *
 * - `LandingScene.raiseArrivalMoment` plays the Act 2 Landing scenes, the
 *   festivals and the pond's unlock on arrival, and Pelipper's introduction
 *   at the Trade Post counter (`openTradePost`).
 * - `GuildGroundsScene.raiseArrivalMoment` plays the café visitor and the
 *   Soul Dew on arrival, and Munchlax's opening at the Play Yard's table
 *   (`openPlayYard`).
 * - The beach cold open and the plot's welcome home play as their maps load.
 *
 * Every district beat has a row (`story-dev-catalog.spec.ts`). Developer
 * text, English inline.
 */
export interface StoryBeatTrigger {
    /**
     * The station on the beat's home map whose walk-up plays the scene. A
     * jump opens it for real (`StoryDevService.openStationIn`'s path, gates
     * and all). Absent: the scene plays on arrival.
     */
    station?: string;
    /** What the player does, after "Waiting for:", with map names, never scene keys. */
    does: string;
    /**
     * The town feature whose door the scene stands behind
     * (`FeatureGateService.isRemembered`): while it is shut, nothing plays.
     */
    door?: 'pond';
}

export const STORY_BEAT_TRIGGERS: Readonly<Record<string, StoryBeatTrigger>> = {
    'act1.awakening': { does: 'the beach cold open, which plays as the beach loads' },
    'home.arrival': { does: "arriving at your camp for the first time, straight after the tutorial family's thanks" },
    'square.pond': { does: 'arriving on the Landing (south road) with the pond open', door: 'pond' },
    'square.yard': { station: 'yard', does: "walking up to the Play Yard's table on the Guild Grounds (north road)" },
    'square.post-intro': { station: 'post', does: "walking up to Pelipper's Trade Post counter on the Landing (south road)" },
    'act2.sea-sound': { does: 'arriving on the Landing (south road)' },
    'act2.saltlight': { does: 'arriving on the Landing (south road)' },
    'act2.cafe-visitor': { does: 'arriving on the Guild Grounds (north road)' },
    'act2.jirachi-day-4': { does: 'arriving on the Landing (south road)' },
    'act2.epilogue.saltlight': { does: 'arriving on the Landing (south road)' },
    'act3.soul-dew': { does: 'arriving on the Guild Grounds (north road)' },
    'act4.festival': { does: 'arriving on the Landing (south road)' },
};

/** Effects keyed by beat id, for `buildStoryTimeline`. */
export function storyBeatEffects(): Record<string, StoryBeatEffects> {
    const out: Record<string, StoryBeatEffects> = {};
    for (const [id, info] of Object.entries(STORY_BEAT_DEV_INFO)) {
        if (info.effects) out[id] = info.effects;
    }
    return out;
}

/**
 * Beats the square plays straight on from another beat's scene, in the same
 * sitting: `hub-world.scene.ts`'s `act4.three-seats` case plays the Return
 * right after Three seats when it is due (the credits' mid- and post-credits
 * scenes).
 */
const SQUARE_SITTINGS: Readonly<Record<string, readonly string[]>> = {
    'act4.three-seats': ['act4.return'],
};

/**
 * The camp welcome (`home.arrival`) is the first arrival's second scene
 * (`PlotScene.playHomeStory`): it plays straight on from the family's
 * thanks, which records `act1.tutorial`, and on a save from before the
 * tutorial handoff straight on from Persian's grant, which sends the team
 * to the plot. Either way it plays once, in the sitting of the scene that
 * brought the team home first, and never as a point of its own: the line
 * had it as one (point 10), and its Play said the welcome a second time
 * after the tutorial had already said it (owner playtest 2026-11-29).
 */
const HOME_SITTINGS: Readonly<Record<string, readonly string[]>> = {
    'act1.tutorial': [HOME_ARRIVAL_BEAT],
    [PLOT_GRANT_BEAT]: [HOME_ARRIVAL_BEAT],
};

/**
 * Every beat whose scene plays other beats in the same sitting, keyed by the
 * host beat, for `buildStoryTimeline`: a story boss's `alsoPlays`
 * (`BOSS_ENCOUNTERS`: Pecharunt's unbinding and farewell), the square's
 * chained scenes and the plot's welcome. Each sitting is one point on the
 * line (R62).
 */
export function storySittings(): Record<string, readonly string[]> {
    const out: Record<string, readonly string[]> = { ...SQUARE_SITTINGS, ...HOME_SITTINGS };
    for (const encounter of Object.values(BOSS_ENCOUNTERS)) {
        const story = encounter.story;
        if (story?.alsoPlays?.length) out[story.beat] = story.alsoPlays;
    }
    return out;
}

/** "act1.guild-induction" → "Act1 guild induction": the fallback name for an unnamed beat. */
export function prettyId(id: string): string {
    const words = id.replace(/[._-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One row of the story browser: a step of the line, named. */
export interface StoryPointRow {
    /** Stable across rebuilds (`stepId`): what coverage marks are keyed by. */
    id: string;
    index: number;
    kind: StoryStep['kind'];
    /** The campaign it belongs to, or 'dungeons' for a boss/clear step. */
    group: string;
    chapter: string;
    title: string;
    note: string;
    /** A cutscene plays here (every beat and every story boss; not a plain clear). */
    cutscene: boolean;
    /**
     * The beats this point's scene also plays, in the same sitting (`alsoPlays`):
     * "Same sitting: then A4-5c The unbinding, A4-5d The farewell." Absent when none.
     */
    sitting?: string;
    beatId?: string;
    dungeonId?: string;
    /**
     * The point is fought on a boss floor, so it has a post-battle scene
     * that only the win plays: the row offers "Play the outro" (R78,
     * `bossFloorDungeon`). Absent on every other point.
     */
    bossOutro?: true;
}

export function storyPointRows(
    steps: readonly StoryStep[],
    dungeons: readonly TimelineDungeon[],
    bossSpecies: (dungeonId: string) => string,
): StoryPointRow[] {
    const nameOf = (id: string) => dungeons.find(d => d.id === id)?.displayName ?? prettyId(id);
    const pointRow = (step: StoryStep): StoryPointRow => {
        if (step.kind === 'beat') {
            const info = STORY_BEAT_DEV_INFO[step.beat.id];
            return {
                id: `beat:${step.beat.id}`,
                index: step.index,
                kind: step.kind,
                group: step.campaignId,
                chapter: info?.chapter ?? '—',
                title: info?.title ?? prettyId(step.beat.id),
                note: info?.scene ?? `Home: ${describeHome(step.beat.home)}`,
                cutscene: true,
                ...(step.alsoPlays?.length ? { sitting: sittingText(step.alsoPlays) } : {}),
                beatId: step.beat.id,
                ...(step.dungeonId ? { dungeonId: step.dungeonId } : {}),
            };
        }
        const dungeon = nameOf(step.dungeonId);
        return {
            id: `${step.kind}:${step.dungeonId}`,
            index: step.index,
            kind: step.kind,
            group: 'dungeons',
            chapter: step.kind === 'boss' ? 'Boss' : 'Clear',
            title:
                step.kind === 'boss'
                    ? `${bossSpecies(step.dungeonId)} at ${dungeon}`
                    : `${dungeon} (${bossSpecies(step.dungeonId)})`,
            note: clearNote(step),
            cutscene: step.kind === 'boss',
            dungeonId: step.dungeonId,
        };
    };
    return steps.map(step => ({ ...pointRow(step), ...(bossFloorDungeon(step) ? { bossOutro: true as const } : {}) }));
}

/** What a boss or clear point plays on its boss floor. */
function clearNote(step: Extract<StoryStep, { kind: 'boss' | 'clear' }>): string {
    if (step.kind === 'clear') return 'The guardian template boss; no story scene.';
    const voice = guardianVoice(step.dungeonId);
    return voice
        ? `The guardian template in ${voice.species}'s own voice, every visit (GUARDIAN_VOICES).`
        : 'A story boss scene of its own on the first visit (BOSS_ENCOUNTERS).';
}

/** "Same sitting: then A4-5c The unbinding, A4-5d The farewell." */
function sittingText(beats: readonly string[]): string {
    const names = beats.map(id => {
        const info = STORY_BEAT_DEV_INFO[id];
        return info ? `${info.chapter} ${info.title}` : prettyId(id);
    });
    return `Same sitting: then ${names.join(', ')}. Each is recorded here, not a point of its own.`;
}

function describeHome(home: StoryCampaign['beats'][number]['home']): string {
    switch (home.kind) {
        case 'hub':
            return 'the square';
        case 'board':
            return 'the job board';
        case 'station':
            return `station ${home.id}`;
        case 'district':
            return home.id;
        case 'boss':
            return `boss of ${home.dungeonId}`;
        case 'floor':
            return `${home.dungeonId} floor ${home.floor}`;
    }
}

// ─── Dialogs ───

/** A namespace of `story.*` the browser lists as dialog, with its label. */
export interface DialogNamespace {
    id: string;
    label: string;
}

/**
 * The `story.*` namespaces that hold spoken lines. Every other namespace is
 * UI copy (buttons, menus, results) and is counted but not listed as dialog.
 */
export const DIALOG_NAMESPACES: readonly DialogNamespace[] = [
    { id: 'act1', label: 'Act 1 story' },
    { id: 'square', label: 'The Square Remembers' },
    { id: 'quest', label: 'Story quests' },
    { id: 'guardian', label: 'Boss guardians' },
    { id: 'chatter', label: 'Town chatter (two NPCs talking)' },
    { id: 'townsfolk', label: 'Townsfolk' },
    { id: 'visitor', label: 'Daily visitors' },
    { id: 'campaign', label: 'Story nudges and summons' },
    { id: 'reward', label: 'Rewards and thanks' },
    { id: 'rescue', label: 'Rescues' },
];

export interface DialogEntry {
    /** The node's full key, the pack path under the story root (act1, guild, oath): coverage keys on it. */
    key: string;
    namespace: string;
    /** Path inside the namespace, for the row: `guild › oath`. */
    title: string;
    /** Full keys of its lines, in order. */
    lines: readonly string[];
    /** The English text of each line, as the pack holds it (placeholders kept), its markup tags taken out. */
    text: readonly string[];
}

export interface DialogGroup {
    namespace: DialogNamespace;
    dialogs: readonly DialogEntry[];
    lineCount: number;
}

/** A line key's number and its letter (`2b` is line 2's second box), or null for a named key. */
const NUMBERED_LINE = /^(\d+)([a-z]*)$/;

/**
 * Numeric keys in number order, a lettered one right after its number
 * (`2`, `2b`, `3`: a long speech split into one box per haiku, #5072 R33),
 * then the rest alphabetically.
 */
function lineOrder(a: string, b: string): number {
    const ma = NUMBERED_LINE.exec(a);
    const mb = NUMBERED_LINE.exec(b);
    if (ma && mb) return Number(ma[1]) - Number(mb[1]) || ma[2].localeCompare(mb[2]);
    if (ma) return -1;
    if (mb) return 1;
    return a.localeCompare(b);
}

/**
 * Walk the `story` subtree of a translation pack (`trans.instant('story')`)
 * into dialog groups. A node with string children is one dialog; its object
 * children are dialogs of their own.
 */
export function buildDialogCatalog(
    storyTree: unknown,
    namespaces: readonly DialogNamespace[] = DIALOG_NAMESPACES,
    root = 'story',
): DialogGroup[] {
    const tree = isTree(storyTree) ? storyTree : {};
    return namespaces.map(namespace => {
        const dialogs: DialogEntry[] = [];
        const walk = (node: Record<string, unknown>, path: string[]): void => {
            const keys = Object.keys(node).sort(lineOrder);
            const lineKeys = keys.filter(key => typeof node[key] === 'string');
            if (lineKeys.length > 0) {
                const key = [root, namespace.id, ...path].join('.');
                dialogs.push({
                    key,
                    namespace: namespace.id,
                    title: path.length ? path.join(' › ') : namespace.label,
                    lines: lineKeys.map(line => `${key}.${line}`),
                    // Plain, as the player reads it (the search matches words, not tags).
                    text: lineKeys.map(line => plainStoryText(node[line] as string)),
                });
            }
            for (const key of keys) {
                const child = node[key];
                if (isTree(child)) walk(child, [...path, key]);
            }
        };
        const top = tree[namespace.id];
        if (isTree(top)) walk(top, []);
        return { namespace, dialogs, lineCount: dialogs.reduce((sum, d) => sum + d.lines.length, 0) };
    });
}

function isTree(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Count every string leaf under the `story` subtree (dialog and UI copy alike). */
export function countStoryLines(storyTree: unknown): number {
    if (typeof storyTree === 'string') return 1;
    if (!isTree(storyTree)) return 0;
    return Object.values(storyTree).reduce<number>((sum, child) => sum + countStoryLines(child), 0);
}

// ─── Quests ───

/** The slice of `StoryQuestDef` the chain needs. */
export interface QuestLike {
    id: string;
    title: string;
    requires: { dungeonCleared?: string; rankTier?: number; quest?: string };
    mission: { dungeonId: string };
    setsFlags: readonly string[];
}

export interface QuestChain {
    /** Prerequisite quests, oldest first (the quest itself excluded). */
    quests: readonly string[];
    /** Flags those prerequisites leave behind when claimed. */
    flags: readonly string[];
    /** Dungeons that must be cleared (the chain's `dungeonCleared`s). */
    clears: readonly string[];
    /** Dungeons that must be OPEN: the quest's own and its chain's mission dungeons. */
    opens: readonly string[];
    rankTier: number;
    /** A `requires.quest` naming no quest, if any. */
    missing: readonly string[];
}

export function questChain(questId: string, quests: readonly QuestLike[]): QuestChain {
    const byId = new Map(quests.map(q => [q.id, q]));
    const chain: string[] = [];
    const missing: string[] = [];
    const clears = new Set<string>();
    const opens = new Set<string>();
    let rankTier = 1;
    const seen = new Set<string>();
    let current = byId.get(questId);
    if (!current) return { quests: [], flags: [], clears: [], opens: [], rankTier: 1, missing: [questId] };
    while (current && !seen.has(current.id)) {
        seen.add(current.id);
        if (current.requires.dungeonCleared) clears.add(current.requires.dungeonCleared);
        if (current.requires.rankTier) rankTier = Math.max(rankTier, current.requires.rankTier);
        opens.add(current.mission.dungeonId);
        const prior = current.requires.quest;
        if (!prior) break;
        const next = byId.get(prior);
        if (!next) {
            missing.push(prior);
            break;
        }
        chain.unshift(next.id);
        current = next;
    }
    const flags = chain.flatMap(id => byId.get(id)?.setsFlags ?? []);
    return { quests: chain, flags, clears: [...clears], opens: [...opens], rankTier, missing };
}

// ─── Coverage ───

/** One reviewed mark, keyed by item id (`beat:…`, `boss:…`, `dialog:story.…`, `quest:…`). */
export interface CoverageMark {
    reviewed: boolean;
    notes: string;
    /** ISO stamp of the last change. */
    at: string;
}

export type CoverageState = Readonly<Record<string, CoverageMark>>;

/** Read a stored coverage blob, dropping anything that is not a mark. */
export function parseCoverage(raw: unknown): Record<string, CoverageMark> {
    const out: Record<string, CoverageMark> = {};
    if (!isTree(raw)) return out;
    for (const [id, value] of Object.entries(raw)) {
        if (!isTree(value)) continue;
        const reviewed = value['reviewed'] === true;
        const notes = typeof value['notes'] === 'string' ? value['notes'] : '';
        const at = typeof value['at'] === 'string' ? value['at'] : '';
        if (reviewed || notes) out[id] = { reviewed, notes, at };
    }
    return out;
}

/** One item the export lists, reviewed or not. */
export interface CoverageItem {
    id: string;
    section: string;
    title: string;
}

export interface CoverageExport {
    exportedAt: string;
    reviewed: number;
    total: number;
    items: { id: string; section: string; title: string; reviewed: boolean; notes: string; at: string }[];
}

export function coverageExport(items: readonly CoverageItem[], marks: CoverageState, now: Date): CoverageExport {
    const rows = items.map(item => {
        const mark = marks[item.id];
        return {
            id: item.id,
            section: item.section,
            title: item.title,
            reviewed: mark?.reviewed ?? false,
            notes: mark?.notes ?? '',
            at: mark?.at ?? '',
        };
    });
    return {
        exportedAt: now.toISOString(),
        reviewed: rows.filter(row => row.reviewed).length,
        total: rows.length,
        items: rows,
    };
}

/** The same export as a markdown checklist, grouped by section, notes indented under their item. */
export function coverageMarkdown(data: CoverageExport): string {
    const out = [
        '# Story review coverage',
        '',
        `Exported ${data.exportedAt}: ${data.reviewed} of ${data.total} reviewed.`,
    ];
    const sections = [...new Set(data.items.map(item => item.section))];
    for (const section of sections) {
        const rows = data.items.filter(item => item.section === section);
        out.push('', `## ${section} (${rows.filter(r => r.reviewed).length}/${rows.length})`, '');
        for (const row of rows) {
            out.push(`- [${row.reviewed ? 'x' : ' '}] ${row.title} \`${row.id}\``);
            for (const line of row.notes.split('\n').filter(l => l.trim())) out.push(`    - ${line.trim()}`);
        }
    }
    return out.join('\n') + '\n';
}
