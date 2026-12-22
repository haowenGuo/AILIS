"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
let service;
let queue = Promise.resolve();
let stopping = false;
const reply = (value) => { if (process.connected)
    process.send?.(value); };
async function stop() {
    if (stopping)
        return;
    stopping = true;
    try {
        await service?.dispose();
    }
    finally {
        process.exit(0);
    }
}
process.on('disconnect', () => { void stop(); });
process.on('SIGTERM', () => { void stop(); });
process.on('message', (message) => {
    if (!message || typeof message !== 'object')
        return;
    const request = message;
    if (!Number.isSafeInteger(request.id) || request.id < 1 || typeof request.method !== 'string' || request.method.length > 100)
        return;
    const execute = async () => {
        try {
            if (stopping)
                throw new Error('Outer service is stopping');
            let value;
            if (request.method === '$init') {
                if (service)
                    throw new Error('Outer service already initialized');
                const module = require(process.argv[2]);
                service = await module.createService(request.payload);
                if (!service || typeof service.dispose !== 'function' || !service.methods)
                    throw new Error('Invalid outer service API');
                value = { apiVersion: 1 };
            }
            else if (request.method === '$dispose') {
                await service?.dispose();
                service = undefined;
                value = { disposed: true };
            }
            else {
                if (!service || !Object.hasOwn(service.methods, request.method))
                    throw new Error('Unknown outer service method');
                value = await service.methods[request.method](request.payload);
            }
            reply({ id: request.id, ok: true, value });
        }
        catch (error) {
            reply({ id: request.id, ok: false, error: error instanceof Error ? error.message.slice(0, 1000) : 'Outer service failed' });
        }
    };
    // Serialize character-state writes; voice and asset reads must not block
    // each other during playback, microphone use, or renderer loading.
    if (request.method.startsWith('assets.') && request.method !== 'assets.resolve')
        queue = queue.then(execute);
    else
        void execute();
});
