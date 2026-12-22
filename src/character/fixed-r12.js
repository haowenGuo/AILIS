import { Live2DModelSystem } from './live2d-model-system.js';
import { connectMaid } from './r12-maid.js';
export function createR12() {
    const resource = name => window.ailisDesktop.resourceUrl('Resources/AilisR12/'+name);
    return new Live2DModelSystem({dedicatedCanvas:true,character:{modelUrl:resource('model/Ailis.model3.json'),
        waveHeartUrl:resource('model/WaveHeart.png'),
        connectMaid,
        live2dRuntime:{coreUrl:resource('runtime/core.js'),vendorUrl:resource('runtime/vendor.js')}}});
}
