import { describe, expect, it } from 'vitest';

import { searchText } from './search-text';

describe('searchText', () => {
    it('finds a name with an apostrophe however it is typed', () => {
        for (const typed of ["children's", 'children’s', 'Childrens']) expect(searchText("Children's Drawing 2")).toContain(searchText(typed));
    });
});
