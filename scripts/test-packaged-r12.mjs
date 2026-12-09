import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
const electron=createRequire(import.meta.url)('electron');
const appPath=process.platform==='win32'?'win-unpacked/resources':process.platform==='linux'?'linux-unpacked/resources':
    (process.arch==='arm64'?'mac-arm64':'mac')+'/AILIS.app/Contents/Resources';
const args=['tests/r12-desktop-smoke.cjs'];
const isLinux=process.platform==='linux';
const result=spawnSync(isLinux?'xvfb-run':electron,isLinux?['-a',electron,...args]:args,{
    env:{...process.env,AILIS_R12_SMOKE_APP:path.resolve('release',appPath,'app.asar.unpacked')},
    stdio:'inherit',windowsHide:true,timeout:90000
});
if(result.error) throw result.error;
process.exitCode=result.status??1;
