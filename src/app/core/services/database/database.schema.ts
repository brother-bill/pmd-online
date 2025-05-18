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
