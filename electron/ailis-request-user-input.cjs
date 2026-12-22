'use strict';

// Codex request_user_input_spec.rs at c0cc9fc820f62e4dbdde68214dd6d792d6c8a7ee.
// Only availability differs: AILIS exposes this in its interactive desktop loop.
const requestUserInputSpec = {
    type: 'function',
    name: 'request_user_input',
    description: 'Request user input for one to three short questions and wait for the response. This tool is only available in interactive desktop conversations.',
    strict: false,
    parameters: {
        type: 'object', additionalProperties: false, required: ['questions'],
        properties: {
            questions: {
                type: 'array', description: 'Questions to show the user. Prefer 1 and do not exceed 3',
                items: {
                    type: 'object', additionalProperties: false, required: ['id', 'header', 'question', 'options'],
                    properties: {
                        header: { type: 'string', description: 'Short header label shown in the UI (12 or fewer chars).' },
                        id: { type: 'string', description: 'Stable identifier for mapping answers (snake_case).' },
                        options: {
                            type: 'array',
                            description: 'Provide 2-3 mutually exclusive choices. Put the recommended option first and suffix its label with "(Recommended)". Do not include an "Other" option in this list; the client will add a free-form "Other" option automatically.',
                            items: {
                                type: 'object', additionalProperties: false, required: ['label', 'description'],
                                properties: {
                                    description: { type: 'string', description: 'One short sentence explaining impact/tradeoff if selected.' },
                                    label: { type: 'string', description: 'User-facing label (1-5 words).' }
                                }
                            }
                        },
                        question: { type: 'string', description: 'Single-sentence prompt shown to the user.' }
                    }
                }
            }
        }
    }
};

function validateQuestions({ questions } = {}) {
    if (!Array.isArray(questions) || !questions.length) return ['questions must not be empty'];
    const ids = new Set();
    for (const question of questions) {
        if (typeof question?.id !== 'string' || !question.id.trim() || ids.has(question.id)) return ['question ids must be non-empty and unique'];
        ids.add(question.id);
        if (!Array.isArray(question.options) || !question.options.length) return ['options must be non-empty'];
    }
    return [];
}

function validateAnswers(questions, answers) {
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
    const ids = questions.map(question => question.id);
    return Object.keys(answers).length === ids.length && ids.every(id => {
        if (!Object.hasOwn(answers, id)) return false;
        const entry = answers[id];
        return entry && Object.keys(entry).length === 1 && Array.isArray(entry.answers) &&
            entry.answers.length > 0 && entry.answers.every(value => typeof value === 'string' && value.trim());
    });
}

module.exports = { requestUserInputSpec, validateQuestions, validateAnswers };
