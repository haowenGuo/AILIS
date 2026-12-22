'use strict';

const { createHash } = require('node:crypto');
const { modelInputImageUrl } = require('./ailis-model-input-builder.cjs');

// This adapts only the outgoing observation, never the durable history or original file.
function imageSource(part) {
    let source;
    if (part?.type === 'image_url') source = part.image_url?.url || part.url;
    else if (part?.type === 'input_image') source = part.image_url || part.url || (part.file_id ? `file_id:${part.file_id}` : '');
    else return '';
    return typeof source === 'string' && source ? source : '__invalid_image_source__';
}

function imageDimensions(bytes) {
    if (bytes.length >= 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
        return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), format: 'png' };
    }
    if (bytes.length >= 10 && ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString())) {
        return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8), format: 'gif' };
    }
    if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
        const kind = bytes.toString('ascii', 12, 16);
        if (kind === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1, format: 'webp' };
        if (kind === 'VP8 ' && bytes.toString('hex', 23, 26) === '9d012a') {
            return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, format: 'webp' };
        }
        if (kind === 'VP8L' && bytes[20] === 0x2f) {
            const bits = bytes.readUInt32LE(21);
            return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, format: 'webp' };
        }
    }
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        let at = 2;
        while (at + 4 <= bytes.length && bytes[at] === 0xff) {
            while (bytes[at] === 0xff) at++;
            const marker = bytes[at++];
            if (marker === 0xda || marker === 0xd9) break;
            if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
            if (at + 2 > bytes.length) break;
            const length = bytes.readUInt16BE(at);
            if (length < 2 || at + length > bytes.length) break;
            if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
                return { width: bytes.readUInt16BE(at + 5), height: bytes.readUInt16BE(at + 3), format: 'jpeg' };
            }
            at += length;
        }
    }
    return null;
}

function desktopImageEngine() {
    try { return require('electron').nativeImage || null; } catch { return null; }
}

function prepareModelImagePayload(payload, policy = {}, { forceOmit = false, nativeImage = desktopImageEngine() } = {}) {
    const observations = [];
    const cache = new Map();
    let imageCount = 0;
    const sourceLane = Array.isArray(payload.input) ? 'input' : 'messages';
    function count(value) {
        if (!value || typeof value !== 'object') return;
        if (imageSource(value)) imageCount++;
        else for (const child of Object.values(value)) count(child);
    }
    count(payload[sourceLane]);
    // DeepSeek lowers the dimension limit for requests containing 15+ images.
    const maxDimension = policy.largeBatchDimension && imageCount >= 15 ? policy.largeBatchDimension : policy.maxDimension;
    function adapt(part) {
        const source = imageSource(part);
        if (!source) return [part];
        const id = createHash('sha256').update(source).digest('hex').slice(0, 16);
        const text = message => ({ type: part.type === 'input_image' ? 'input_text' : 'text', text: message });
        function omit(reason) {
            observations.push({ code: reason, imageRef: id });
            return [text(`[Image observation unavailable; ref=${id}] ${reason}. Image pixels were not inspected by this model. The original image remains in the local tool/attachment record; do not infer its contents from its filename or metadata.`)];
        }
        if (forceOmit || policy.vision === false) return omit(forceOmit ? 'provider_rejected_image_input' : 'model_does_not_support_images');
        if (source === '__invalid_image_source__') return omit('invalid_image_source');
        if (part.file_id && !part.image_url && !part.url) return [part];
        let prepared = cache.get(source);
        if (!prepared) {
            let url = source;
            try { if (maxDimension) url = modelInputImageUrl(source); }
            catch { return omit('local_image_could_not_be_read'); }
            const match = url.match(/^data:([^;,]+);base64,([\s\S]*)$/);
            if (!match) {
                prepared = /^data:/i.test(url) ? { reason: 'invalid_image_encoding' } : { url };
            } else {
                const raw = match[2];
                if (!raw || raw.length % 4 === 1 || /[^A-Za-z0-9+/=]/.test(raw) || /=.+[^=]/.test(raw)) {
                    prepared = { reason: 'invalid_image_encoding' };
                } else {
                    const bytes = Buffer.from(raw, 'base64');
                    const size = imageDimensions(bytes);
                    if (!size || !size.width || !size.height) prepared = { reason: 'invalid_or_unsupported_image_format' };
                    else if (policy.maxBytes && bytes.length > policy.maxBytes) prepared = { reason: 'image_exceeds_provider_byte_limit' };
                    else if (maxDimension && (size.width > maxDimension || size.height > maxDimension)) {
                        try {
                            // Bound native decoder allocation as well as the encoded file size.
                            if (!nativeImage || size.width * size.height > 40_000_000) throw new Error('decoder unavailable or image too large');
                            const decoded = nativeImage.createFromBuffer(bytes);
                            if (decoded.isEmpty()) throw new Error('image decoding failed');
                            const scale = maxDimension / Math.max(size.width, size.height);
                            const width = Math.max(1, Math.floor(size.width * scale));
                            const height = Math.max(1, Math.floor(size.height * scale));
                            const resized = decoded.resize({ width, height, quality: 'best' }).toPNG();
                            const verified = imageDimensions(resized);
                            if (!verified || verified.width > maxDimension || verified.height > maxDimension ||
                                (policy.maxBytes && resized.length > policy.maxBytes)) throw new Error('resized output invalid');
                            prepared = { url: `data:image/png;base64,${resized.toString('base64')}`,
                                note: `Image adapted for provider limits: ${size.width}x${size.height} -> ${verified.width}x${verified.height}. Original file unchanged; fine detail may be reduced${size.format === 'gif' ? '; only the first frame is supplied' : ''}.`,
                                original: { width: size.width, height: size.height }, adapted: verified };
                        } catch { prepared = { reason: 'image_exceeds_provider_dimensions_and_could_not_be_adapted' }; }
                    } else prepared = { url };
                }
            }
            cache.set(source, prepared);
        }
        if (prepared.reason) return omit(prepared.reason);
        const image = part.type === 'input_image'
            ? { ...part, image_url: prepared.url }
            : { ...part, image_url: { ...part.image_url, url: prepared.url } };
        if (!prepared.note) return [image];
        observations.push({ code: 'image_resized', imageRef: id, original: prepared.original, adapted: prepared.adapted });
        return [text(`[Image observation; ref=${id}] ${prepared.note}`), image];
    }
    function visit(value) {
        if (Array.isArray(value)) return value.flatMap(child => imageSource(child) ? adapt(child) : [visit(child)]);
        if (!value || typeof value !== 'object') return value;
        return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    }
    return { payload: imageCount ? { ...payload, [sourceLane]: visit(payload[sourceLane]) } : payload, imageCount, observations };
}

// Retry only an explicit image-input rejection, never credentials, transport, cancellation or ordinary schema errors.
function isImageInputRejection(result) {
    if (result?.code === 'vision_unsupported') return true;
    return result?.ok === false && [400, 415, 422].includes(result.status) &&
        /(?:unsupported|invalid|not support|exceed|too (?:large|many)|limit|maximum|must be|cannot|could not|unable to|failed to)/i.test(result.error || '') &&
        /(?:image|vision|multimodal)/i.test(result.error || '');
}

module.exports = { imageDimensions, prepareModelImagePayload, isImageInputRejection };
