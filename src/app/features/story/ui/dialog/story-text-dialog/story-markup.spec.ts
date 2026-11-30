import { parseStoryMarkup, plainStoryText, storyMarkupCounts, storyMarkupProblems } from './story-markup';

describe('parseStoryMarkup', () => {
    it('reads a plain line as one plain run', () => {
        expect(parseStoryMarkup('Every Keeper holds a song.')).toEqual([{ text: 'Every Keeper holds a song.', mark: null }]);
    });

    it('reads an empty line as one empty run, so the box always has something to render', () => {
        expect(parseStoryMarkup('')).toEqual([{ text: '', mark: null }]);
    });

    it('splits a line into plain, item and key runs, the tags taken out', () => {
        expect(parseStoryMarkup('Take [item]a Badge[/item] to the [key]Old Well[/key].')).toEqual([
            { text: 'Take ', mark: null },
            { text: 'a Badge', mark: 'item' },
            { text: ' to the ', mark: null },
            { text: 'Old Well', mark: 'key' },
            { text: '.', mark: null },
        ]);
    });

    it('reads the buyer as a mark of its own, apart from a key term (owner 2026-11-29)', () => {
        expect(parseStoryMarkup("It's [buyer]the buyer[/buyer]. It took [key]a name[/key].")).toEqual([
            { text: "It's ", mark: null },
            { text: 'the buyer', mark: 'buyer' },
            { text: '. It took ', mark: null },
            { text: 'a name', mark: 'key' },
            { text: '.', mark: null },
        ]);
        expect(plainStoryText('[buyer]買い手[/buyer]のしわざだ。')).toBe('買い手のしわざだ。');
    });

    it('keeps a newline as text, inside a mark or out', () => {
        expect(parseStoryMarkup('Old pond\n[key]a frog\nleaps[/key]')).toEqual([
            { text: 'Old pond\n', mark: null },
            { text: 'a frog\nleaps', mark: 'key' },
        ]);
    });

    it('leaves brackets that are not a known tag as text', () => {
        expect(parseStoryMarkup('[E] Talk [b]bold[/b]')).toEqual([{ text: '[E] Talk [b]bold[/b]', mark: null }]);
    });

    it('never shows a bracket for a broken line: an unclosed tag marks the rest, a stray or nested tag is dropped', () => {
        expect(parseStoryMarkup('A [key]Refrain')).toEqual([
            { text: 'A ', mark: null },
            { text: 'Refrain', mark: 'key' },
        ]);
        expect(parseStoryMarkup('A[/key] song')).toEqual([
            { text: 'A', mark: null },
            { text: ' song', mark: null },
        ]);
        expect(plainStoryText('[key]a [item]b[/item] c[/key] d')).toBe('a b c d');
        expect(parseStoryMarkup('[key]a [item]b[/item] c[/key]').every(run => run.mark === 'key')).toBe(true);
    });

    it('works on any script: the tags are ASCII, the words between them are not read', () => {
        expect(parseStoryMarkup('[key]ともしびギルド[/key]へようこそ！')).toEqual([
            { text: 'ともしびギルド', mark: 'key' },
            { text: 'へようこそ！', mark: null },
        ]);
    });
});

describe('plainStoryText', () => {
    it('takes every tag out and keeps everything else', () => {
        expect(plainStoryText('Every Keeper holds a [key]Refrain[/key].\nYou heard it.')).toBe(
            'Every Keeper holds a Refrain.\nYou heard it.',
        );
    });

    it('is the identity on a line with no tags', () => {
        expect(plainStoryText('Hi, {{partner}}.')).toBe('Hi, {{partner}}.');
    });
});

describe('storyMarkupProblems', () => {
    it('finds nothing wrong with balanced, unnested tags', () => {
        expect(storyMarkupProblems('A [key]Refrain[/key] and [item]a Badge[/item].')).toEqual([]);
        expect(storyMarkupProblems('No tags at all.')).toEqual([]);
    });

    it('names an unclosed tag, a stray close, a crossed close and a nested open', () => {
        expect(storyMarkupProblems('A [key]Refrain')).toEqual(['[key] is never closed']);
        expect(storyMarkupProblems('A Refrain[/key]')).toEqual(['[/key] closes nothing']);
        expect(storyMarkupProblems('[key]A Refrain[/item]')).toEqual(['[/item] closes [key]', '[key] is never closed']);
        expect(storyMarkupProblems('[key]a [key]b[/key] c[/key]')).toEqual(['[key] opens inside [key]', '[/key] closes nothing']);
        expect(storyMarkupProblems('[buyer]the buyer[/key]')).toEqual(['[/key] closes [buyer]', '[buyer] is never closed']);
        expect(storyMarkupProblems('[key]the [buyer]buyer[/buyer][/key]')).toEqual(['[buyer] opens inside [key]', '[/buyer] closes [key]']);
    });

    it('names a mark with no words in it', () => {
        expect(storyMarkupProblems('A [key] [/key] song')).toEqual(['[key] marks no words']);
    });
});

describe('storyMarkupCounts', () => {
    it('counts each mark by its opening tags', () => {
        expect(storyMarkupCounts('[key]a[/key] [item]b[/item] [key]c[/key]')).toEqual({ item: 1, key: 2, buyer: 0 });
        expect(storyMarkupCounts('[buyer]The buyer[/buyer] took [key]a name[/key].')).toEqual({ item: 0, key: 1, buyer: 1 });
        expect(storyMarkupCounts('plain')).toEqual({ item: 0, key: 0, buyer: 0 });
    });
});
