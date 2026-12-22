"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OUTER_FORMAT = void 0;
exports.sourceRole = sourceRole;
exports.isEditable = isEditable;
exports.assertOuterChanges = assertOuterChanges;
exports.OUTER_FORMAT = 'ailis-outer-v1';
// This is an ownership allowlist, not a list of forbidden kernel filenames.
function sourceRole(file, pages) {
    if (file.startsWith('dist/'))
        return 'generated';
    if (file.startsWith('tests/'))
        return 'test';
    if (file.startsWith('src/') || file.startsWith('outer/') || Object.values(pages).includes(file))
        return 'outer';
    return 'kernel-reference';
}
function isEditable(file, pages) {
    const role = sourceRole(file, pages);
    return (role === 'outer' || role === 'test') && /\.(?:[cm]?js|[cm]?tsx?|css|json|md|html|txt|py)$/.test(file);
}
function assertOuterChanges(changes, pages) {
    const protectedFiles = changes.filter(change => !isEditable(change.path, pages));
    if (protectedFiles.length)
        throw Object.assign(new Error(`Fixed kernel/build inputs cannot be changed: ${protectedFiles.map(change => change.path).join(', ')}`), { code: 'protected_source' });
}
