import { describe, expect, it } from 'vitest';
import { itemSentence } from './item-sentence';

const rows: Record<string, string> = {
    end: 'Drop: {{item}} ×{{qty}}',
    start: '{{item}} ({{qty}}) dropped',
    named: 'Learned: {{name}}',
    none: 'Nothing here',
};
const t = (key: string, params?: Record<string, string | number>) =>
    rows[key].replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));

describe('itemSentence', () => {
    it('cuts the sentence where the language puts the item, the other params filled', () => {
        expect(itemSentence('end', { qty: 2 }, t)).toEqual({ before: 'Drop: ', after: ' ×2' });
        expect(itemSentence('start', { qty: 2 }, t)).toEqual({ before: '', after: ' (2) dropped' });
    });

    it('takes the name of the param the item goes in', () => {
        expect(itemSentence('named', {}, t, 'name')).toEqual({ before: 'Learned: ', after: '' });
    });

    it('keeps a row that names no item whole', () => {
        expect(itemSentence('none', {}, t)).toEqual({ before: 'Nothing here', after: '' });
    });
});
