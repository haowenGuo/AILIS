const { AjvJsonSchemaValidator } = require('@modelcontextprotocol/sdk/validation/ajv');
interface Spec { name: string; title: string; description: string; inputSchema: Record<string, unknown> }
interface Host {
    trusted(event: unknown): boolean;
    identity(): string;
    busy(): boolean;
    call(method: string, payload?: unknown): Promise<any>;
    confirm(event: unknown, spec: Spec): Promise<boolean>;
}
function limitedJson(value: unknown, limit: number): string {
    const encoded = JSON.stringify(value);
    if (typeof encoded !== 'string' || Buffer.byteLength(encoded) > limit) throw new Error('Outer extension data exceeds its limit');
    return encoded;
}
function specifications(value: unknown): Spec[] {
    limitedJson(value, 128 * 1024);
    if (!Array.isArray(value) || value.length > 64) throw new Error('Invalid outer extension list');
    const seen = new Set<string>();
    for (const spec of value) {
        if (!spec || Object.keys(spec).some(key => !['name', 'title', 'description', 'inputSchema'].includes(key)) ||
            !/^[a-z][a-z0-9_]{0,47}$/.test(spec.name) || seen.has(spec.name) ||
            typeof spec.title !== 'string' || !spec.title || spec.title.length > 100 ||
            typeof spec.description !== 'string' || spec.description.length > 1000 ||
            spec.inputSchema?.type !== 'object') throw new Error('Invalid outer extension declaration');
        seen.add(spec.name);
    }
    return value;
}
export function createOuterExtensionBridge(host: Host) {
    let pending = false;
    const validator = new AjvJsonSchemaValidator();
    return {
        async list(event: unknown) {
            if (!host.trusted(event)) return { ok: false, error: 'Untrusted outer window' };
            try { return { ok: true, extensions: specifications(await host.call('extensions.list')) }; }
            catch (error) { return { ok: false, error: (error as Error).message }; }
        },
        async invoke(event: unknown, request: any) {
            if (!host.trusted(event) || pending || host.busy()) return { ok: false, error: 'Outer extension is unavailable while a task, confirmation or switch is active' };
            pending = true;
            try {
                limitedJson(request, 64 * 1024);
                if (!request || Object.keys(request).some(key => !['name', 'arguments'].includes(key)) || typeof request.name !== 'string') throw new Error('Invalid outer extension request');
                const identity = host.identity();
                const spec = specifications(await host.call('extensions.list')).find(spec => spec.name === request.name);
                if (!spec) throw new Error('Outer extension is not registered');
                const checked = validator.getValidator(spec.inputSchema)(request.arguments || {});
                if (!checked.valid) throw new Error('Invalid outer extension arguments');
                const before = limitedJson(spec, 128 * 1024);
                if (!await host.confirm(event, spec)) return { ok: false, status: 'cancelled' };
                if (!host.trusted(event) || host.busy() || host.identity() !== identity) throw new Error('Outer version or task changed during confirmation');
                const current = specifications(await host.call('extensions.list')).find(spec => spec.name === request.name);
                if (limitedJson(current, 128 * 1024) !== before) throw new Error('Outer extension changed during confirmation');
                const result = await host.call('extensions.invoke', { name: spec.name, arguments: checked.data });
                limitedJson(result, 512 * 1024);
                return { ok: true, result };
            } catch (error) { return { ok: false, error: (error as Error).message }; }
            finally { pending = false; }
        }
    };
}
