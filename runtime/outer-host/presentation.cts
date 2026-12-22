export interface WindowPresentation { title: string; backgroundColor: string; resizable: boolean; alwaysOnTop: boolean }
export function validatePresentation(value: unknown): Record<string, WindowPresentation> {
    if (!value || typeof value !== 'object') throw new Error('Invalid native presentation');
    const result: Record<string, WindowPresentation> = {};
    for (const name of ['pet', 'chat', 'control', 'agentLab']) {
        const row = (value as Record<string, unknown>)[name];
        if (!row || typeof row !== 'object') throw new Error(`Missing window presentation: ${name}`);
        const data = row as Record<string, unknown>;
        if (Object.keys(data).some(key => !['title', 'backgroundColor', 'resizable', 'alwaysOnTop'].includes(key))
            || typeof data.title !== 'string' || !data.title || data.title.length > 100
            || typeof data.backgroundColor !== 'string' || !/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(data.backgroundColor)
            || typeof data.resizable !== 'boolean' || typeof data.alwaysOnTop !== 'boolean') throw new Error(`Invalid window presentation: ${name}`);
        result[name] = data as unknown as WindowPresentation;
    }
    return result;
}
