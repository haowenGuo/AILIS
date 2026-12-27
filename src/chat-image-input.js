// Clipboard images often have no filesystem path. Read their bytes into the same
// vision attachment shape used by screen capture, not into a path-only file card.
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_TYPES = new Map([
    ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
    ['webp', 'image/webp'], ['gif', 'image/gif'], ['bmp', 'image/bmp']
]);

export function isImageFile(file) {
    return file.type?.startsWith('image/') || IMAGE_TYPES.has(file.name?.split('.').pop().toLowerCase());
}

function readDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('无法读取图片'));
        reader.onabort = () => reject(new Error('图片读取已取消'));
        reader.readAsDataURL(blob);
    });
}

export async function imageFileToAttachment(file, source) {
    if (!file.size) throw new Error('图片内容为空');
    if (file.size > MAX_IMAGE_BYTES) throw new Error('图片超过 12 MiB');
    let mimeType = file.type || IMAGE_TYPES.get(file.name?.split('.').pop().toLowerCase());
    if (![...IMAGE_TYPES.values()].includes(mimeType)) throw new Error('请使用 PNG、JPEG、WebP、GIF 或 BMP 图片');
    let bitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error('图片无法解码，请重新复制或选择图片'); }
    try {
        const { width, height } = bitmap;
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 240 / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const thumbnailDataUrl = canvas.toDataURL('image/png');
        let blob = file.slice(0, file.size, mimeType);
        // The host accepts PNG/JPEG/WebP. Convert other raster formats to a still
        // PNG; keep supported original bytes and resolution unchanged.
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
            if (width * height > 32 * 1024 * 1024) throw new Error('图片尺寸过大，请转为 PNG 或 JPEG 后添加');
            canvas.width = width; canvas.height = height;
            canvas.getContext('2d').drawImage(bitmap, 0, 0);
            blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!blob || blob.size > MAX_IMAGE_BYTES) throw new Error('图片转换后超过 12 MiB');
            mimeType = 'image/png';
        }
        return {
            type: 'vision', id: crypto.randomUUID(), source,
            label: file.name || '粘贴图片', mimeType, width, height,
            dataUrl: await readDataUrl(blob), thumbnailDataUrl,
            createdAt: new Date().toISOString()
        };
    } finally { bitmap.close(); }
}
