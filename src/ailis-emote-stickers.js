const STICKER_ASSET_ROOT = 'Resources/Emotes/ailis';
const STICKER_INLINE_ASSET_ROOT = 'Resources/Emotes/ailis-small';

export const AILIS_EMOTE_STICKERS = Object.freeze([
    {
        id: 'happy',
        label: 'AILIS 开心',
        asset: `${STICKER_ASSET_ROOT}/happy.png`,
        tokens: ['😊', '😄', '😃', '😁', '😆', '🙂', '☺️']
    },
    {
        id: 'shy',
        label: 'AILIS 害羞',
        asset: `${STICKER_ASSET_ROOT}/shy.png`,
        tokens: ['🥺', '🥹', '😳', '🙈', '(/ω＼)', '(*/ω＼*)']
    },
    {
        id: 'sparkle',
        label: 'AILIS 闪闪',
        asset: `${STICKER_ASSET_ROOT}/sparkle.png`,
        tokens: ['✨', '🌟', '💫', '⭐']
    },
    {
        id: 'love',
        label: 'AILIS 喜欢',
        asset: `${STICKER_ASSET_ROOT}/love.png`,
        tokens: ['💕', '💖', '💗', '💓', '🧡', '❤️', '♥️']
    },
    {
        id: 'sad',
        label: 'AILIS 委屈',
        asset: `${STICKER_ASSET_ROOT}/sad.png`,
        tokens: ['😢', '🥲', '😞', '😔', '☹️', '🙁', '呜呜', '呜…']
    },
    {
        id: 'surprised',
        label: 'AILIS 惊讶',
        asset: `${STICKER_ASSET_ROOT}/surprised.png`,
        tokens: ['😮', '😯', '😲', '😱']
    },
    {
        id: 'laugh',
        label: 'AILIS 笑哭',
        asset: `${STICKER_ASSET_ROOT}/laugh.png`,
        tokens: ['🤣', '😂', '😹', '哈哈哈', '哈哈']
    },
    {
        id: 'wink',
        label: 'AILIS 眨眼',
        asset: `${STICKER_ASSET_ROOT}/wink.png`,
        tokens: ['😉', '😜', '😝']
    },
    {
        id: 'kiss',
        label: 'AILIS 亲亲',
        asset: `${STICKER_ASSET_ROOT}/kiss.png`,
        tokens: ['😘', '😚', '😙', '😗', '💋']
    },
    {
        id: 'cool',
        label: 'AILIS 酷',
        asset: `${STICKER_ASSET_ROOT}/cool.png`,
        tokens: ['😎', '🕶️']
    },
    {
        id: 'thinking',
        label: 'AILIS 思考',
        asset: `${STICKER_ASSET_ROOT}/thinking.png`,
        tokens: ['🤔', '🧐']
    },
    {
        id: 'confused',
        label: 'AILIS 困惑',
        asset: `${STICKER_ASSET_ROOT}/confused.png`,
        tokens: ['😕', '🙃', '🤨', '😬']
    },
    {
        id: 'sweat',
        label: 'AILIS 冒汗',
        asset: `${STICKER_ASSET_ROOT}/sweat.png`,
        tokens: ['😅', '😓', '💦']
    },
    {
        id: 'worried',
        label: 'AILIS 担心',
        asset: `${STICKER_ASSET_ROOT}/worried.png`,
        tokens: ['😟', '😰', '😥', '😨']
    },
    {
        id: 'cry',
        label: 'AILIS 大哭',
        asset: `${STICKER_ASSET_ROOT}/cry.png`,
        tokens: ['😭', '😿']
    },
    {
        id: 'angry',
        label: 'AILIS 炸毛',
        asset: `${STICKER_ASSET_ROOT}/angry.png`,
        tokens: ['😤', '😠', '😡', '💢']
    },
    {
        id: 'sleepy',
        label: 'AILIS 困困',
        asset: `${STICKER_ASSET_ROOT}/sleepy.png`,
        tokens: ['😴', '🥱', '💤']
    },
    {
        id: 'calm',
        label: 'AILIS 放松',
        asset: `${STICKER_ASSET_ROOT}/calm.png`,
        tokens: ['😌', '😇']
    },
    {
        id: 'proud',
        label: 'AILIS 得意',
        asset: `${STICKER_ASSET_ROOT}/proud.png`,
        tokens: ['😏', '😼']
    },
    {
        id: 'party',
        label: 'AILIS 庆祝',
        asset: `${STICKER_ASSET_ROOT}/party.png`,
        tokens: ['🥳', '🎉', '🎊']
    },
    {
        id: 'thumbs_up',
        label: 'AILIS 点赞',
        asset: `${STICKER_ASSET_ROOT}/thumbs_up.png`,
        tokens: ['👍', '👍🏻', '👍🏼', '👍🏽', '👌']
    },
    {
        id: 'clap',
        label: 'AILIS 鼓掌',
        asset: `${STICKER_ASSET_ROOT}/clap.png`,
        tokens: ['👏', '👏🏻', '👏🏼', '👏🏽']
    },
    {
        id: 'thanks',
        label: 'AILIS 感谢',
        asset: `${STICKER_ASSET_ROOT}/thanks.png`,
        tokens: ['🙏', '🙏🏻', '🙇', '🙇‍♀️', '🙇‍♂️']
    },
    {
        id: 'wave',
        label: 'AILIS 挥手',
        asset: `${STICKER_ASSET_ROOT}/wave.png`,
        tokens: ['👋', '👋🏻', '👋🏼', '👋🏽']
    },
    {
        id: 'hug',
        label: 'AILIS 抱抱',
        asset: `${STICKER_ASSET_ROOT}/hug.png`,
        tokens: ['🤗', '🫂']
    },
    {
        id: 'dizzy',
        label: 'AILIS 晕乎乎',
        asset: `${STICKER_ASSET_ROOT}/dizzy.png`,
        tokens: ['😵‍💫', '😵', '🌀']
    },
    {
        id: 'neutral',
        label: 'AILIS 无语',
        asset: `${STICKER_ASSET_ROOT}/neutral.png`,
        tokens: ['😐', '😑', '😶', '🫥']
    },
    {
        id: 'eyes',
        label: 'AILIS 偷看',
        asset: `${STICKER_ASSET_ROOT}/eyes.png`,
        tokens: ['👀']
    },
    {
        id: 'idea',
        label: 'AILIS 灵光一闪',
        asset: `${STICKER_ASSET_ROOT}/idea.png`,
        tokens: ['💡']
    },
    {
        id: 'facepalm',
        label: 'AILIS 扶额',
        asset: `${STICKER_ASSET_ROOT}/facepalm.png`,
        tokens: ['🤦', '🤦‍♀️', '🤦‍♂️']
    }
]);

const TOKEN_TO_STICKER = new Map(
    AILIS_EMOTE_STICKERS.flatMap((sticker) => sticker.tokens.map((token) => [token, sticker]))
);

// Only test candidates beginning with this code point, longest variant first.
const TOKENS_BY_START = new Map();
for (const token of [...TOKEN_TO_STICKER.keys()].sort((a, b) => b.length - a.length)) {
    const start = token.codePointAt(0);
    if (!TOKENS_BY_START.has(start)) TOKENS_BY_START.set(start, []);
    TOKENS_BY_START.get(start).push(token);
}

function createResourceUrl(relativePath = '') {
    const normalizedPath = String(relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath) {
        return '';
    }
    if (typeof window !== 'undefined' && typeof window.ailisDesktop?.resourceUrl === 'function') {
        return window.ailisDesktop.resourceUrl(normalizedPath);
    }
    try {
        const configuredRoot = typeof document !== 'undefined'
            ? document.querySelector('meta[name="ailis-resource-root"]')?.content
            : '';
        const resourceRoot = configuredRoot || './';
        return new URL(`${resourceRoot}${normalizedPath}`, document.baseURI).href;
    } catch {
        return normalizedPath;
    }
}

function getInlineStickerAsset(sticker = {}) {
    const asset = String(sticker.inlineAsset || sticker.asset || '').replace(/\\/g, '/');
    if (!asset) {
        return '';
    }
    return asset.replace(`${STICKER_ASSET_ROOT}/`, `${STICKER_INLINE_ASSET_ROOT}/`);
}

export function resolveAilisEmoteSticker(token) {
    return TOKEN_TO_STICKER.get(token) || null;
}

export function splitTextByAilisEmoteTokens(text = '') {
    const source = String(text || '');
    const parts = [];
    let textStart = 0;
    let index = 0;

    const flushBuffer = () => {
        if (textStart < index) {
            parts.push({ type: 'text', text: source.slice(textStart, index) });
        }
    };

    while (index < source.length) {
        const point = source.codePointAt(index);
        const matchedToken = TOKENS_BY_START.get(point)?.find((token) => source.startsWith(token, index));
        if (matchedToken) {
            flushBuffer();
            parts.push({
                type: 'sticker',
                token: matchedToken,
                sticker: resolveAilisEmoteSticker(matchedToken)
            });
            index += matchedToken.length;
            textStart = index;
            continue;
        }

        // Advance one Unicode character without copying the remaining string.
        index += point > 0xffff ? 2 : 1;
    }

    flushBuffer();
    return parts;
}

export function appendTextWithAilisEmotes(parent, text = '', { enabled = false } = {}) {
    if (!parent) {
        return;
    }
    if (!enabled) {
        parent.appendChild(document.createTextNode(String(text || '')));
        return;
    }

    for (const part of splitTextByAilisEmoteTokens(text)) {
        if (part.type !== 'sticker' || !part.sticker) {
            parent.appendChild(document.createTextNode(part.text || ''));
            continue;
        }
        const image = document.createElement('img');
        const inlineAsset = getInlineStickerAsset(part.sticker);
        const fallbackAsset = part.sticker.asset;
        image.className = 'ailis-emote-sticker';
        image.src = createResourceUrl(inlineAsset || fallbackAsset);
        image.alt = part.sticker.label;
        image.title = `${part.sticker.label}（${part.token}）`;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.dataset.ailisEmote = part.sticker.id;
        image.dataset.originalToken = part.token;
        image.onerror = () => {
            const fallbackUrl = createResourceUrl(fallbackAsset);
            if (fallbackUrl && image.src !== fallbackUrl) {
                image.src = fallbackUrl;
            }
        };
        parent.appendChild(image);
    }
}
