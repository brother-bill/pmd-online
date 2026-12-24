/** The banner lines for Pokémon the server reports away in another game, by game. */
export const AWAY_NOTICES = {
    brobot: { one: 'transfer.sync.droppedOne', many: 'transfer.sync.droppedMany' },
    minecraft: {
        one: 'transfer.sync.minecraftDroppedOne',
        many: 'transfer.sync.minecraftDroppedMany',
    },
} as const;
