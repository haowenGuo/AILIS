'use strict';
class InputTap extends AudioWorkletProcessor {
    buffer = new Float32Array(320);
    index = 0;
    process(inputs) {
        const channel = inputs[0]?.[0];
        if (!channel) return true;
        for (const v of channel) {
            this.buffer[this.index++] = v;
            if (this.index === 320) {
                this.port.postMessage(this.buffer,[this.buffer.buffer]);
                this.buffer = new Float32Array(320);
                this.index = 0;
            }
        }
        return true; // output intentionally silent
    }
}
registerProcessor('input-tap',InputTap);
