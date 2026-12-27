import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {compileR12Motion} from './compile-r12-motion.mjs';
const require = createRequire(import.meta.url);
const inventory = require('../runtime/r12-inventory.json');
const {verifyR12} = require('./r12-inventory.cjs');
const root = fileURLToPath(new URL('../',import.meta.url));
const dist = path.resolve(root,process.argv[2] || 'dist'), target = path.join(dist,'Resources','AilisR12');
const urls = {
    'runtime/core.js':'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js',
    'runtime/vendor.js':'https://raw.githubusercontent.com/A8Chann/dsh-pet-live2d/33af35439802d0558a1c5d98528256679070aa21/dsh-live2d-pet/lib/live2d-vendor.js'
};
for (const [name, digest] of Object.entries(inventory.files)) {
    const bytes = name === 'runtime/motions.f32' ? await compileR12Motion(path.join(target,'model'))
        : name.startsWith('model/')
        ? await fs.readFile(path.join(root,'Resources','AilisR12',name.slice(6)))
        : process.env.AILIS_R12_RUNTIME_DIR
            ? await fs.readFile(path.join(process.env.AILIS_R12_RUNTIME_DIR,path.basename(name)))
            : execFileSync(process.platform==='win32'?'curl.exe':'curl',['--fail','--silent','--show-error','--location','--proto','=https','--proto-redir','=https','--max-time','60','--retry','2',urls[name]],{maxBuffer:2*1024*1024,windowsHide:true});
    if (createHash('sha256').update(bytes).digest('hex')!==digest) throw Error('Wrong pinned input: '+name);
    await fs.mkdir(path.dirname(path.join(target,name)),{recursive:true});
    await fs.writeFile(path.join(target,name),bytes);
}
await fs.copyFile(path.join(root,'installer','R12-THIRD-PARTY-NOTICES.txt'),path.join(target,'NOTICES.txt'));
await fs.cp(path.join(root,'Resources','Emotes'),path.join(dist,'Resources','Emotes'),{recursive:true});
console.log(JSON.stringify(verifyR12(dist)));
