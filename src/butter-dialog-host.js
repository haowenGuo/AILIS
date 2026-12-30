import { askButter } from './butter-dialog.js';

window.butterPrompt.receive(async options => {
    document.title = options.title;
    const answer = askButter(options);
    await document.fonts.ready;
    const dialog = document.querySelector('.butter-dialog');
    if (dialog) window.butterPrompt.ready(Math.ceil(dialog.getBoundingClientRect().height) + 36);
    window.butterPrompt.answer(await answer);
});
