import test from 'node:test';
import assert from 'node:assert/strict';
import { readLive2DResource } from '../src/character/live2d-resource.js';

const url = 'https://example.test/runtime/vendor.js';
function fixture(t, handler) {
    t.after(() => { delete globalThis.location; });
    globalThis.location = new URL('https://example.test/pet.html');
    return t.mock.method(globalThis, 'fetch', handler);
}

test('a slow hosted body stays alive as long as it progresses', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    let stream;
    const request = fixture(t, () => new Response(new ReadableStream({start(c){ stream = c; }})));
    const result = readLive2DResource(url, 'runtime', r => r.text());
    for (let i=0; i<4; i++) {
        t.mock.timers.tick(12000);
        stream.enqueue(new Uint8Array([65]));
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(request.mock.calls[0].arguments[1].signal.aborted,false);
    }
    stream.close();
    assert.equal(await result, 'AAAA');
    assert.equal(request.mock.callCount(),1);
});

test('a stalled hosted request is aborted and retried just once', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    let first = true;
    const request = fixture(t, (_, {signal}) => {
        if (!first) return new Response('ok');
        first = false;
        return new Promise((_,reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    });
    const result = readLive2DResource(url, 'runtime', r => r.text());
    t.mock.timers.tick(20001);
    assert.equal(await result,'ok');
    assert.equal(request.mock.callCount(),2);
});

test('transient HTTP errors have a retry limit; 404, invalid JSON and desktop failures do not retry', async t => {
    let status = 503;
    const request = fixture(t, () => new Response('invalid', {status}));
    for (const [next, calls] of [[503,2],[404,1],[200,1]]) {
        status = next;
        request.mock.resetCalls();
        await assert.rejects(readLive2DResource(url,'runtime', r => r.json()));
        assert.equal(request.mock.callCount(),calls);
    }
    globalThis.location = new URL('file:///app/pet.html');
    status = 503;
    request.mock.resetCalls();
    await assert.rejects(readLive2DResource(url,'runtime', r => r.text()), /HTTP 503/);
    assert.equal(request.mock.callCount(),1);
});
