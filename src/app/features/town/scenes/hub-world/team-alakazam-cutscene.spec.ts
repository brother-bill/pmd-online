import { describe, expect, it, vi } from 'vitest';
import { GUILD_POINTER_WAYS, guildPointerWay, playTeamAlakazamIntro, type TeamAlakazamContext } from './team-alakazam-cutscene';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Doc 15 A1-2, the Team Alakazam scene body, over a stage that works or one
 * whose sprite load fails (the CDN flake the old `hub-cutscene` e2e accepted
 * either way). WHEN it plays and the `team-alakazam-intro` flag it leaves are
 * `hub-story-moments.spec.ts`; this is WHAT it plays and that it always
 * hands the square back.
 */
function context(options: { spawns?: boolean; npcs?: string[]; desk?: { x: number; y: number } } = {}) {
    const log: string[] = [];
    const said: string[] = [];
    const npcs = new Set(options.npcs ?? ['team', 'quiz', 'storage', 'guild']);
    const desk = options.desk ?? { x: 760, y: 479 };
    const actor = (species: string) => ({
        species,
        sprite: { x: 0, y: 0 },
        walkTo: vi.fn(async () => void log.push(`walk:${species}`)),
        faceToward: vi.fn(),
    });
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const spawn = vi.fn(async (species: string) => {
        log.push(`spawn:${species}`);
        return options.spawns === false ? null : actor(species);
    });
    const ctx: TeamAlakazamContext = {
        stage: {
            spawn,
            destroyAll: vi.fn(() => void log.push('destroyAll')),
        } as unknown as TeamAlakazamContext['stage'],
        director: {
            flashWhite: vi.fn(async () => undefined),
            panTo: vi.fn(async () => undefined),
            emote: vi.fn(async () => undefined),
            exclaim: vi.fn(async () => undefined),
            wait: vi.fn(async () => undefined),
        } as unknown as TeamAlakazamContext['director'],
        script: new StoryScript({ instant: (key: string, params?: object) => (key === 'story.act1.alakazam.after.2' ? `${key}:${(params as { way?: string })?.way}` : key) }, { hero, partner }),
        speciesName: species => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) said.push(typeof line === 'string' ? line : line.text);
            log.push('say');
            return {};
        }),
        waypoint: (_name, dx = 0, dy = 0) => ({ x: 300 + dx, y: 100 + dy }),
        npcAt: station => (!npcs.has(station) ? null : station === 'guild' ? { ...desk } : { x: 10, y: 10 }),
        playerSprite: { x: 300, y: 260 },
        playSfx: vi.fn(),
        playSting: vi.fn(() => void log.push('sting')),
        endSting: vi.fn(() => void log.push('endSting')),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
    };
    return { ctx, log, said, spawn };
}

describe('playTeamAlakazamIntro — the gold-rank team in the square', () => {
    it('stages all three, opens on the witness naming them, says every line and hands the square back', async () => {
        const { ctx, log, said, spawn } = context();
        await playTeamAlakazamIntro(ctx);

        expect(spawn.mock.calls.map(([species]) => species)).toEqual(['Alakazam', 'Charizard', 'Tyranitar']);
        // Chansey's "That's Team Alakazam!" first, the Partner's aside last.
        expect(said[0]).toBe('story.act1.alakazam.react.1');
        expect(said).toEqual(expect.arrayContaining([
            'story.act1.alakazam.walk.1',
            'story.act1.alakazam.meet.1',
            'story.act1.alakazam.meet.7',
        ]));
        // The Partner's aside, then the pointer to the guild desk, last.
        expect(said.slice(-2)).toEqual(['story.act1.alakazam.after.1', 'story.act1.alakazam.after.2:story.act1.alakazam.way.southeast']);
        // The townsfolk react: at most two emotes, over NPCs the map has.
        expect(ctx.director.emote).toHaveBeenCalledWith({ x: 10, y: 10 }, '!');
        // The sting is ended, the actors gone, and the camera is the player's.
        expect(log.indexOf('endSting')).toBeGreaterThan(log.indexOf('sting'));
        expect(log.indexOf('destroyAll')).toBeGreaterThan(-1);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('keeps the beat as dialog only when the leader sprite fails to load', async () => {
        const { ctx, log, said } = context({ spawns: false });
        await playTeamAlakazamIntro(ctx);

        // The fallback the e2e accepted: the "forest had gone silent" lines.
        // The pointer to the guild still ends it: a pan needs no sprite.
        expect(said).toEqual([
            'story.act1.alakazam.meet.2',
            'story.act1.alakazam.meet.2b',
            'story.act1.alakazam.meet.3',
            'story.act1.alakazam.meet.3b',
            'story.act1.alakazam.after.2:story.act1.alakazam.way.southeast',
        ]);
        expect(ctx.director.panTo).toHaveBeenCalledTimes(1);
        expect(ctx.director.panTo).toHaveBeenCalledWith({ x: 760, y: 479 }, 900);
        expect(ctx.playSting).not.toHaveBeenCalled();
        expect(log.slice(-3)).toEqual(['destroyAll', 'say', 'restoreCamera']);
    });

    it('still names the team when the register has moved districts', async () => {
        const { ctx, said } = context({ npcs: ['storage'] });
        await playTeamAlakazamIntro(ctx);
        expect(said[0]).toBe('story.act1.alakazam.react.1');
        expect(ctx.director.emote).toHaveBeenCalledTimes(2); // one '!' and the player's '?' (no guild desk here)
    });

    it("ends on the guild desk: the camera on Ampharos, a '!' over him, and the way in words (owner 2026-11-22)", async () => {
        const { ctx, log, said } = context();
        await playTeamAlakazamIntro(ctx);
        expect(ctx.director.panTo).toHaveBeenLastCalledWith({ x: 760, y: 479 }, 900);
        expect(ctx.director.emote).toHaveBeenLastCalledWith({ x: 760, y: 479 }, '!');
        // From the player at (300,260) the desk is down and to the right.
        expect(said.at(-1)).toBe('story.act1.alakazam.after.2:story.act1.alakazam.way.southeast');
        expect(log.slice(-2)).toEqual(['say', 'restoreCamera']);
    });

    it('points wherever the square stands the desk: the live contract still has it on the crossroads', async () => {
        // The player north of the crossroads desk (476,340): it is south of them.
        const { ctx, said } = context({ desk: { x: 300, y: 400 } });
        await playTeamAlakazamIntro(ctx);
        expect(ctx.director.panTo).toHaveBeenLastCalledWith({ x: 300, y: 400 }, 900);
        expect(said.at(-1)).toBe('story.act1.alakazam.after.2:story.act1.alakazam.way.south');
    });

    it('skips the pointer on a square with no guild desk', async () => {
        const { ctx, said } = context({ npcs: ['team'] });
        await playTeamAlakazamIntro(ctx);
        expect(said.at(-1)).toBe('story.act1.alakazam.after.1');
    });

    it('names the eight ways clockwise from east, a sector of 45 degrees each', () => {
        const at = { x: 0, y: 0 };
        expect(guildPointerWay(at, { x: 10, y: 0 })).toBe('story.act1.alakazam.way.east');
        expect(guildPointerWay(at, { x: 10, y: 10 })).toBe('story.act1.alakazam.way.southeast');
        expect(guildPointerWay(at, { x: 0, y: 10 })).toBe('story.act1.alakazam.way.south');
        expect(guildPointerWay(at, { x: -10, y: 10 })).toBe('story.act1.alakazam.way.southwest');
        expect(guildPointerWay(at, { x: -10, y: 0 })).toBe('story.act1.alakazam.way.west');
        expect(guildPointerWay(at, { x: -10, y: -10 })).toBe('story.act1.alakazam.way.northwest');
        expect(guildPointerWay(at, { x: 0, y: -10 })).toBe('story.act1.alakazam.way.north');
        expect(guildPointerWay(at, { x: 10, y: -10 })).toBe('story.act1.alakazam.way.northeast');
        // 22 degrees off east is still east; 23 is south-east.
        expect(guildPointerWay(at, { x: 100, y: Math.tan((22 * Math.PI) / 180) * 100 })).toBe('story.act1.alakazam.way.east');
        expect(guildPointerWay(at, { x: 100, y: Math.tan((23 * Math.PI) / 180) * 100 })).toBe('story.act1.alakazam.way.southeast');
        expect(new Set(GUILD_POINTER_WAYS).size).toBe(8);
    });
});
