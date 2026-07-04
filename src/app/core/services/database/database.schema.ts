/** Main-quest unlock chain (doc 02): single doc, linear progression. */
export const pmdProgressSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 32,
        },
        highestUnlockedIndex: {
            type: 'number',
        },
        clearedIds: {
            type: 'array',
            items: {
                type: 'string',
            },
        },
        updatedAt: {
            type: 'string',
        },
    },
    required: ['id', 'highestUnlockedIndex', 'clearedIds', 'updatedAt'],
};

export const quizAnswerSchema = {
    version: 1,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100,
        },
        questionId: {
            type: 'string',
        },
        selectedOption: {
            type: 'number',
        },
        timestamp: {
            type: 'string',
        },
    },
    required: ['id', 'questionId', 'selectedOption', 'timestamp'],
};
