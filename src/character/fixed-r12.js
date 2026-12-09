import { Live2DModelSystem } from './live2d-model-system.js';
export function createR12() {
    const resource = name => window.ailisDesktop.resourceUrl('Resources/AilisR12/'+name);
    return new Live2DModelSystem({character:{modelUrl:resource('model/Ailis.model3.json'),
        live2dRuntime:{coreUrl:resource('runtime/core.js'),vendorUrl:resource('runtime/vendor.js')}}});
}
