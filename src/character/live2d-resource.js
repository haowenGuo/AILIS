// Hosted assets can share the connection with the model download. Measure
// inactivity, not a fixed deadline from the moment the browser queued a GET.
export async function readLive2DResource(url, label, consume, timeout = 15000) {
    if (globalThis.location?.protocol !== 'https:' || new URL(url, location.href).origin !== location.origin) {
        const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
        if (!response.ok) throw new Error(label + ' HTTP ' + response.status);
        return consume(response);
    }
    for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const abort = () => controller.abort();
        const deadline = setTimeout(abort, 90000);
        let idle;
        const progress = () => {
            clearTimeout(idle);
            idle = setTimeout(abort, 20000);
        };
        try {
            progress();
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) {
                if (!attempt && [502, 503, 504].includes(response.status)) {
                    controller.abort();
                    continue;
                }
                throw new Error(label + ' HTTP ' + response.status);
            }
            if (!response.body || typeof TransformStream !== 'function') {
                clearTimeout(idle);
                return await consume(response);
            }
            const stream = response.body.pipeThrough(new TransformStream({
                transform(chunk, sink) {
                    progress();
                    sink.enqueue(chunk);
                }
            }));
            return await consume(new Response(stream));
        } catch (error) {
            if (attempt || (!controller.signal.aborted && !(error instanceof TypeError))) throw error;
        } finally {
            clearTimeout(idle);
            clearTimeout(deadline);
        }
    }
}
