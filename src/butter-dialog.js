// One accessible view for in-page confirmations and isolated desktop prompts.
// All strings (including model names, paths and server messages) are plain text.
function part(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text) element.textContent = text;
    return element;
}

export function askButter({ title = 'AILIS', message, detail, buttons, cancelId, defaultId, primaryId, dangerId, closeLabel }) {
    if (document.querySelector('dialog.butter-dialog')) return Promise.resolve(cancelId);
    const dialog = part('dialog', 'butter-dialog');
    const header = part('div', 'butter-heading');
    const brand = part('span', 'butter-brand');
    brand.setAttribute('aria-hidden', 'true');
    const close = part('button', 'butter-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', closeLabel || buttons[cancelId]);
    header.append(brand, part('strong', 'butter-name', title), close);
    const content = part('div', 'butter-copy');
    const heading = part('h2', '', message);
    heading.id = 'butter-question';
    dialog.setAttribute('aria-labelledby', heading.id);
    content.append(heading);
    if (detail) {
        const copy = part('p', '', detail);
        copy.id = 'butter-detail';
        content.append(copy);
        dialog.setAttribute('aria-describedby', copy.id);
    }
    const actions = part('div', 'butter-actions');
    const finish = index => { if (dialog.open) dialog.close(String(index)); };
    buttons.forEach((label, index) => {
        const button = part('button', index === dangerId ? 'is-danger' : index === primaryId ? 'is-primary' : '', label);
        button.type = 'button';
        button.autofocus = index === defaultId;
        button.onclick = () => finish(index);
        actions.append(button);
    });
    close.onclick = () => finish(cancelId);
    dialog.append(header, content, actions);
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(cancelId); });
    const leave = () => finish(cancelId);
    const answer = new Promise(resolve => {
        dialog.onclose = () => {
            window.removeEventListener('pagehide', leave);
            dialog.remove();
            resolve(dialog.returnValue === '' ? cancelId : Number(dialog.returnValue));
        };
    });
    document.body.append(dialog);
    dialog.showModal();
    window.addEventListener('pagehide', leave, { once: true });
    return answer;
}

export async function confirmButter(text, action, { danger = false } = {}) {
    const [message, ...lines] = text.split('\n');
    const language = document.documentElement.lang.split('-')[0];
    const [cancel, ok] = { en: ['Cancel', 'Confirm'], ja: ['キャンセル', '確認'], ko: ['취소', '확인'] }[language] || ['取消', '确定'];
    return await askButter({ message, detail: lines.join('\n').trim(),
        buttons: [cancel, language === 'zh' && action ? action : ok],
        defaultId: 0, cancelId: 0, primaryId: 1, dangerId: danger ? 1 : undefined }) === 1;
}
