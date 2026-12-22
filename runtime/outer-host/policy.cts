export const OUTER_FORMAT = 'ailis-outer-v1' as const;

export interface SourceChange {
    path: string;
    kind: 'added' | 'modified' | 'deleted';
}

export type SourceRole = 'outer' | 'test' | 'generated' | 'kernel-reference';

// This is an ownership allowlist, not a list of forbidden kernel filenames.
export function sourceRole(file: string, pages: Record<string, string>): SourceRole {
    if (file.startsWith('dist/')) return 'generated';
    if (file.startsWith('tests/')) return 'test';
    if (file.startsWith('src/') || file.startsWith('outer/') || Object.values(pages).includes(file)) return 'outer';
    return 'kernel-reference';
}

export function isEditable(file: string, pages: Record<string, string>): boolean {
    const role = sourceRole(file, pages);
    return (role === 'outer' || role === 'test') && /\.(?:[cm]?js|[cm]?tsx?|css|json|md|html|txt|py)$/.test(file);
}

export function assertOuterChanges(changes: SourceChange[], pages: Record<string, string>): void {
    const protectedFiles = changes.filter(change => !isEditable(change.path, pages));
    if (protectedFiles.length) throw Object.assign(new Error(
        `Fixed kernel/build inputs cannot be changed: ${protectedFiles.map(change => change.path).join(', ')}`
    ), { code: 'protected_source' });
}
