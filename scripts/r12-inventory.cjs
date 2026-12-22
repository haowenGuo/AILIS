'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const inventory = require('../runtime/r12-inventory.json');

function verifyR12(dist) {
    const root = path.join(dist, 'Resources', 'AilisR12');
    const walk = folder => fs.readdirSync(folder, {withFileTypes:true}).flatMap(entry => {
        const name = path.join(folder, entry.name);
        if (entry.isSymbolicLink()) throw Error('Unexpected link: ' + name);
        return entry.isDirectory() ? walk(name) : [name];
    });
    const expected = new Set([...Object.keys(inventory.files), 'NOTICES.txt']);
    for (const file of walk(root)) {
        const name = path.relative(root, file).split(path.sep).join('/');
        if (!expected.delete(name)) throw Error('Unexpected R12 file: ' + name);
        if (name === 'NOTICES.txt') continue;
        const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        if (digest !== inventory.files[name]) throw Error('R12 checksum mismatch: ' + name);
    }
    if (expected.size) throw Error('Missing R12 files: ' + [...expected].join(', '));
    const legacy = walk(dist).find(file => /\.(?:vrm|vrma|gltf|glb|moc3)(?:\.gz)?$/i.test(file) && file !== path.join(root,'model','Ailis.moc3'));
    if (legacy) throw Error('Unexpected desktop avatar: ' + legacy);
    const model = JSON.parse(fs.readFileSync(path.join(root,'model','Ailis.model3.json')));
    const refs = model.FileReferences;
    const motions = Object.values(refs.Motions).flat();
    if (model.AilisPerformance !== 'silver-maid-05' || motions.length !== 21 || refs.Expressions.length !== 17)
        throw Error('Wrong R12 performance definition');
    if (refs.Motions.Idle?.length!==1 || refs.Motions.Idle[0].File!=='LivingIdle.motion3.json')
        throw Error('R12 default idle is not the accepted living idle');
    for (const file of [refs.Moc, refs.DisplayInfo, ...refs.Textures, ...motions.map(x=>x.File), ...refs.Expressions.map(x=>x.File)]) {
        if (!Object.hasOwn(inventory.files,'model/' + file)) throw Error('Unexpected model reference: ' + file);
    }
    return {id:inventory.id, verifiedFiles:Object.keys(inventory.files).length, motions:motions.length, expressions:refs.Expressions.length};
}
module.exports = {verifyR12};
