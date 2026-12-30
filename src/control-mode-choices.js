// Keep the saved select values and their change handlers as the only settings contract.
const captions = {
    'speech-mode': {
        off: ['静音', '只看文字'],
        hosted: ['普通语音', '联网 · 免配置'],
        server: ['ElevenLabs', '自备 API Key'],
        cosyvoice3: ['CosyVoice3', '本地合成']
    },
    'recognition-mode': {
        'fast-vad': ['快速输入', '短暂停顿即发送'],
        'auto-vad': ['自然说话', '停顿稍久再发送'],
        continuous: ['持续监听', '唤醒后发送'],
        manual: ['手动录音', '点击开始和结束']
    }
};

export function installModeChoices(select) {
    const options = [...select.options];
    const labels = captions[select.id];
    if (!options.length || !options.every(option => labels[option.value])) return;
    const group = document.createElement('div');
    group.className = 'mode-choices';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-labelledby', select.getAttribute('aria-labelledby'));
    const inputs = options.map(option => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = select.id + '-choice';
        input.value = option.value;
        input.disabled = option.disabled;
        const title = document.createElement('strong');
        const subtitle = document.createElement('small');
        [title.textContent, subtitle.textContent] = labels[option.value];
        label.append(input, title, subtitle);
        group.append(label);
        return input;
    });
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'undo-choice';
    undo.textContent = '撤销选择';
    undo.hidden = true;
    select.closest('.field').querySelector('.field-label').after(undo);
    select.before(group);
    select.hidden = true;
    const choose = value => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    group.addEventListener('change', event => choose(event.target.value));
    undo.addEventListener('click', () => {
        choose(undo.value);
        inputs.find(input => input.checked)?.focus({ preventScroll: true });
    });
    return saved => {
        for (const input of inputs) input.checked = input.value === select.value;
        undo.value = saved || '';
        undo.hidden = saved === select.value || !options.some(option => option.value === saved);
    };
}
