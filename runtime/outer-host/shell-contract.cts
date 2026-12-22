export type WindowId = 'pet' | 'chat' | 'control' | 'agentLab';
export type ShellAction = { op: 'show' | 'hide' | 'focus'; target: WindowId } | { op: 'quit' } |
    { op: 'preference'; key: string; value: string | number | boolean };
export interface ShellMenuItem { label?: string; type?: string; checked?: boolean; enabled?: boolean; role?: string;
    submenu?: ShellMenuItem[]; actions?: ShellAction[] }
const windows = new Set(['pet', 'chat', 'control', 'agentLab']);
function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid outer shell record');
    return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[]): void {
    if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error('Unsupported outer shell field');
}
export function validateShellActions(value: unknown): ShellAction[] {
    if (!Array.isArray(value) || value.length > 16) throw new Error('Invalid outer shell actions');
    return value.map(raw => {
        const action = record(raw);
        if (action.op === 'quit') { keys(action, ['op']); return { op: 'quit' }; }
        if (['show', 'hide', 'focus'].includes(String(action.op)) && windows.has(String(action.target))) {
            keys(action, ['op', 'target']); return { op: action.op, target: action.target } as ShellAction;
        }
        if (action.op === 'preference') {
            keys(action, ['op', 'key', 'value']);
            const valid = action.key === 'petSkipTaskbar' ? typeof action.value === 'boolean'
                : action.key === 'petScale' ? typeof action.value === 'number' && Number.isFinite(action.value) && action.value >= 0.25 && action.value <= 4
                : action.key === 'uiLanguage' ? ['zh-CN', 'en', 'ja', 'ko'].includes(String(action.value))
                : action.key === 'speechMode' && ['off', 'hosted', 'server', 'cosyvoice3'].includes(String(action.value));
            if (valid) return { op: 'preference', key: action.key, value: action.value } as ShellAction;
        }
        throw new Error('Unsupported outer shell action');
    });
}
export function validateShellMenu(value: unknown): ShellMenuItem[] {
    let count = 0;
    const visit = (items: unknown, depth: number): ShellMenuItem[] => {
        if (!Array.isArray(items) || depth > 4) throw new Error('Invalid outer shell menu');
        return items.map(raw => {
            if (++count > 128) throw new Error('Outer shell menu is too large');
            const item = record(raw);
            keys(item, ['label', 'type', 'checked', 'enabled', 'role', 'submenu', 'actions']);
            if (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 160)) throw new Error('Invalid menu label');
            if (item.type !== undefined && !['separator', 'radio', 'checkbox'].includes(String(item.type))) throw new Error('Invalid menu type');
            for (const key of ['checked', 'enabled']) if (item[key] !== undefined && typeof item[key] !== 'boolean') throw new Error('Invalid menu state');
            if (item.role !== undefined && !['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(String(item.role))) throw new Error('Invalid native menu role');
            const result = { ...item } as ShellMenuItem;
            if (item.submenu !== undefined) result.submenu = visit(item.submenu, depth + 1);
            if (item.actions !== undefined) result.actions = validateShellActions(item.actions);
            return result;
        });
    };
    return visit(value, 0);
}
