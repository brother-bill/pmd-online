import { describe, expect, it, vi } from 'vitest';
import type { Direction8 } from '../../types/grid';
import {
    TalkStaging,
    directionToward,
    matchTalkBody,
    spriteTalkBody,
    stageActorTalkBody,
    talkSpeakerKey,
} from './talk-staging';
import type { TalkBody, TalkSpeaker } from './talk-staging';

interface FakeBody extends TalkBody {
    dir: Direction8;
    x: number;
    y: number;
    moving: boolean;
    gone: boolean;
    /** A script's turn: a counted one for a body that counts. */
    scriptFace(direction: Direction8): void;
}

function body(species: string, x: number, y: number, opts: { who?: string; counts?: boolean; persistent?: boolean; dexNo?: number } = {}): FakeBody {
    let turns = 0;
    const self: FakeBody = {
        ref: {},
        species,
        ...(opts.who ? { who: opts.who } : {}),
        ...(opts.dexNo !== undefined ? { dexNo: opts.dexNo } : {}),
        ...(opts.persistent ? { persistent: true } : {}),
        dir: 'down',
        x,
        y,
        moving: false,
        gone: false,
        at: () => (self.gone ? null : { x: self.x, y: self.y }),
        facing: () => self.dir,
        turn: direction => {
            self.dir = direction;
        },
        busy: () => self.moving,
        ...(opts.counts ? { scriptTurns: () => turns } : {}),
        scriptFace: direction => {
            turns += 1;
            self.dir = direction;
        },
    };
    return self;
}

function rig(bodies: FakeBody[], hero?: TalkSpeaker) {
    let speaker: TalkSpeaker | null = null;
    const onLine = vi.fn();
    const talk = new TalkStaging({
        bodies: () => bodies,
        speaker: () => speaker,
        ...(hero ? { hero: () => hero } : {}),
        onLine,
    });
    const say = (next: TalkSpeaker | null) => {
        speaker = next;
        talk.step();
    };
    return { talk, say, onLine };
}

const HERO: TalkSpeaker = { who: 'hero', species: 'Pikachu' };
const PARTNER: TalkSpeaker = { who: 'partner', species: 'Eevee' };
const SPINDA: TalkSpeaker = { who: 'spinda', species: 'Spinda' };

describe('talk staging (owner R2: speakers face each other)', () => {
    it('turns the first speaker to the hero and the hero back', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const spinda = body('Spinda', 100, 40);
        const { say, onLine } = rig([hero, spinda]);
        say(SPINDA);
        expect(spinda.dir).toBe('down');
        expect(hero.dir).toBe('up');
        expect(onLine).toHaveBeenCalledWith(spinda, hero);
    });

    it('turns each speaker to the one who spoke before, and that one back', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const partner = body('Eevee', 140, 100);
        const spinda = body('Spinda', 100, 40);
        const { say } = rig([hero, partner, spinda]);
        say(SPINDA);
        say(PARTNER);
        expect(partner.dir).toBe('up-left');
        expect(spinda.dir).toBe('down-right');
        // The hero was not part of that exchange, and still faces Spinda.
        expect(hero.dir).toBe('up');
    });

    it('keeps the conversation over narration and the gap between boxes', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const partner = body('Eevee', 40, 100);
        const spinda = body('Spinda', 160, 100);
        const { say } = rig([hero, partner, spinda]);
        say(SPINDA);
        say(null);
        say(PARTNER);
        expect(partner.dir).toBe('right');
        expect(spinda.dir).toBe('left');
    });

    it('does nothing for a second line by the same speaker', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const spinda = body('Spinda', 100, 40);
        const { say, onLine } = rig([hero, spinda]);
        say({ ...SPINDA });
        hero.dir = 'left';
        say({ ...SPINDA });
        expect(onLine).toHaveBeenCalledTimes(1);
    });

    it('finds the hero actor by species when the stage named nobody', () => {
        const hero = body('Pikachu', 100, 100);
        const latias = body('Latias', 60, 100);
        const { say } = rig([hero, latias], HERO);
        say({ species: 'Latias', who: 'latias' });
        expect(latias.dir).toBe('right');
        expect(hero.dir).toBe('left');
    });

    it('lets the script win: a body it turned keeps that facing for one turn', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero', counts: true });
        const partner = body('Eevee', 140, 100, { counts: true });
        const latias = body('Latias', 100, 40, { counts: true });
        const { say } = rig([hero, partner, latias]);
        say({ species: 'Latias' });
        expect(latias.dir).toBe('down');
        latias.scriptFace('up');
        say(PARTNER);
        // Partner turns to Latias, who keeps looking where the script sent her.
        expect(partner.dir).toBe('up-left');
        expect(latias.dir).toBe('up');
        // The next line is talk staging's again.
        say({ species: 'Latias' });
        expect(latias.dir).toBe('down-right');
    });

    it('notices a turn on a body that does not count turns, by its facing between frames', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const keeper = body('Spinda', 100, 40, { persistent: true });
        const { talk, say } = rig([hero, keeper]);
        talk.step();
        keeper.dir = 'left';
        say(SPINDA);
        expect(keeper.dir).toBe('left');
        expect(hero.dir).toBe('up');
    });

    it('counts a turn made the same tick a counting body spawned', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const nib = body('Bidoof', 100, 40, { counts: true });
        nib.scriptFace('left');
        const { say } = rig([hero, nib]);
        say({ species: 'Bidoof' });
        expect(nib.dir).toBe('left');
    });

    it('never turns a body mid-walk, and its walk is not the script facing it', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const spinda = body('Spinda', 100, 40);
        const { talk, say } = rig([hero, spinda]);
        talk.step();
        hero.moving = true;
        hero.dir = 'right';
        say(SPINDA);
        expect(hero.dir).toBe('right');
        hero.moving = false;
        say(HERO);
        expect(hero.dir).toBe('up');
    });

    it('turns nobody for a speaker it cannot place', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const bidoofA = body('Bidoof', 40, 100);
        const bidoofB = body('Bidoof', 160, 100);
        const { say, onLine } = rig([hero, bidoofA, bidoofB]);
        say({ species: 'Bidoof' });
        say({ name: 'Everyone' });
        expect(onLine).not.toHaveBeenCalled();
        expect(hero.dir).toBe('down');
    });

    it('turns a persistent keeper back at the end, unless the script turned it since', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero' });
        const keeper = body('Spinda', 100, 40, { persistent: true });
        const other = body('Kecleon', 40, 40, { persistent: true });
        const { talk, say } = rig([hero, keeper, other]);
        keeper.dir = 'left';
        talk.step();
        say(SPINDA);
        expect(keeper.dir).toBe('down');
        say({ species: 'Kecleon' });
        other.dir = 'up';
        talk.step();
        talk.end();
        expect(keeper.dir).toBe('left');
        expect(other.dir).toBe('up');
    });
});

describe('talk staging hands persistent bodies back', () => {
    it('turns a body back to the facing the scene gave it, a walk included', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero', persistent: true });
        const partner = body('Eevee', 130, 100, { persistent: true });
        const boss = body('Lugia', 100, 20);
        const { talk, say } = rig([hero, partner, boss]);
        talk.step();
        // The walk-in turns both up the arena: the scene's facing, not a script's turn.
        hero.moving = partner.moving = true;
        hero.dir = partner.dir = 'up';
        talk.step();
        hero.moving = partner.moving = false;
        say(PARTNER);
        expect(hero.dir).toBe('right');
        expect(partner.dir).toBe('left');
        talk.end();
        expect(hero.dir).toBe('up');
        expect(partner.dir).toBe('up');
    });

    it('leaves a body the scene turned after talk staging did', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero', persistent: true });
        const partner = body('Eevee', 130, 100);
        const { talk, say } = rig([hero, partner]);
        say(PARTNER);
        expect(hero.dir).toBe('right');
        hero.scriptFace('down');
        talk.step();
        talk.end();
        expect(hero.dir).toBe('down');
    });

    it('never touches a body that is not persistent, nor one talk staging did not turn', () => {
        const hero = body('Pikachu', 100, 100, { who: 'hero', persistent: true });
        const partner = body('Eevee', 130, 100);
        const { talk, say } = rig([hero, partner]);
        hero.dir = 'left';
        talk.step();
        say({ species: 'Lugia' });
        talk.end();
        expect(hero.dir).toBe('left');
        say(PARTNER);
        expect(partner.dir).toBe('down');
    });
});

describe('talk staging matches', () => {
    it('reads who, then species, then dex number', () => {
        const a = body('Bidoof', 0, 0, { who: 'nib' });
        const b = body('Bidoof', 10, 0);
        const c = body('', 20, 0, { dexNo: 327 });
        expect(matchTalkBody({ who: 'nib', species: 'Bidoof' }, [a, b, c])).toBe(a);
        expect(matchTalkBody({ species: 'bidoof' }, [a, b, c])).toBeNull();
        expect(matchTalkBody({ who: 'other', species: 'Bidoof' }, [a, b, c])).toBe(b);
        expect(matchTalkBody({ dexNo: 327 }, [a, b, c])).toBe(c);
        b.gone = true;
        expect(matchTalkBody({ species: 'Bidoof' }, [a, b, c])).toBe(a);
    });

    it('keys speakers the same way', () => {
        expect(talkSpeakerKey({ who: 'hero', species: 'Pikachu' })).toBe('who:hero');
        expect(talkSpeakerKey({ species: 'Mr. Mime' })).toBe('species:mrmime');
        expect(talkSpeakerKey({ name: 'Everyone' })).toBe('name:Everyone');
        expect(talkSpeakerKey(null)).toBeNull();
    });

    it('has no facing for two bodies on one spot', () => {
        expect(directionToward({ x: 1, y: 1 }, { x: 1.2, y: 1 })).toBeNull();
        expect(directionToward({ x: 0, y: 0 }, { x: 0, y: -10 })).toBe('up');
    });
});

describe('talk bodies', () => {
    const sprite = (over: Partial<{ visible: boolean; alpha: number; active: boolean }> = {}) => ({
        x: 10, y: 20, visible: true, alpha: 1, active: true, displayWidth: 40, displayHeight: 40, originX: 0.5, originY: 1, ...over,
    });

    it('stands a stage actor on stage while it is drawn, and turns it without counting', () => {
        const actor = {
            sprite: sprite(),
            cast: { species: 'Latias' },
            direction: 'down' as Direction8,
            moving: false,
            scriptTurns: 0,
            driver: { posed: false },
            turnForTalk: vi.fn(function (this: void, direction: Direction8) { actor.direction = direction; }),
        };
        const talk = stageActorTalkBody(actor);
        expect(talk.at()).toEqual({ x: 10, y: 20 });
        expect(talk.bounds?.()).toEqual({ x: -10, y: -20, width: 40, height: 40 });
        talk.turn('left');
        expect(actor.direction).toBe('left');
        expect(talk.scriptTurns?.()).toBe(0);
        actor.driver.posed = true;
        expect(talk.busy?.()).toBe(true);
        actor.sprite = sprite({ alpha: 0 });
        expect(stageActorTalkBody(actor).at()).toBeNull();
    });

    it('remembers its own turn for a driver that cannot say which way it faces', () => {
        const setIdle = vi.fn();
        const talk = spriteTalkBody({ sprite: sprite(), species: 'Celebi', facing: () => undefined, turn: setIdle });
        expect(talk.facing()).toBe('down');
        talk.turn('up-left');
        expect(setIdle).toHaveBeenCalledWith('up-left');
        expect(talk.facing()).toBe('up-left');
        expect(spriteTalkBody({ sprite: sprite({ visible: false }), species: 'x', facing: () => 'down', turn: setIdle }).at()).toBeNull();
    });
});
