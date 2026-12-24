import { CompanionSceneState } from './chat-companion-state.js';
import { createR12 } from './character/fixed-r12.js';

// A second view of R12. Only the desktop voice pipeline decides how to speak/act.
export function installChatCompanion({root,toggle,translate=t=>t}={}) {
    const state = new CompanionSceneState();
    if (!root || typeof window.ailisDesktop?.resourceUrl !== 'function') {
        // Browser previews have no Electron resource protocol or bundled Core.
        if (root) root.hidden = true;
        if (toggle) (toggle.closest('label') || toggle).hidden = true;
        return {state, dispose(){}};
    }
    const avatar = createR12(), status = root.querySelector('[role=status]');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let loading, ready=false, disposed=false, enabled=localStorage.getItem('ailis-chat-companion-motion')!=='off';
    let revision=-1, activity='', session='', voice='';
    const visible=()=>!document.hidden && root.clientWidth>0 && root.clientHeight>0;
    function update() {
        if (!ready || disposed) return;
        if (session!==state.sessionId) {
            avatar.applyPersonaSurfacePayload({surface:{source:'r12-spoken-end',interrupted:true}});
            avatar.stopSpeaking(); avatar.setAvatarActivity('idle');
            revision=-1; activity=''; voice=''; session=state.sessionId;
        }
        if (activity!==state.activity) {activity=state.activity; avatar.setAvatarActivity(activity);}
        if (revision!==state.cueRevision) {
            revision=state.cueRevision;
            if(state.surface) avatar.applyPersonaSurfacePayload({surface:state.surface},{allowExpressiveMotion:true});
        }
        if (state.voiceId!==voice) {
            voice=state.voiceId;
            if(voice) avatar.startAudioDrivenSpeech(); else avatar.stopSpeaking();
        }
        if(voice) avatar.setLipSyncValue(state.frame().level);
    }
    function wake() {
        if (disposed || !visible()) { if(ready) avatar.app.ticker.stop(); return; }
        if (!ready) {
            if (!loading) loading=(async()=>{
                await avatar.mount('companion-avatar'); if(disposed)return;
                if (avatar.kind === 'static') {
                    status.textContent='';
                    root.dataset.ready='true';
                    root.title=translate('WebGL 不可用，已显示静态人物。聊天功能不受影响。');
                    if (toggle) {
                        toggle.disabled=true;
                        toggle.checked=false;
                        toggle.title=root.title;
                    }
                    return;
                }
                // Consume the latest voice frame before Cubism's normal-priority update.
                avatar.app.ticker.add(update, undefined, 50);
                ready=true; status.textContent=''; root.dataset.ready='true'; wake();
            })().catch(e=>{ if(!disposed){status.textContent=translate('人物加载失败');console.error('R12 chat view:',e);} });
            return;
        }
        if(enabled&&!reduced.matches) {
            update(); avatar.app.ticker.start();
        } else {
            voice=''; avatar.stopSpeaking(); avatar.app.ticker.stop();
            avatar.model.update(0); avatar.app.renderer.render(avatar.app.stage);
        }
    }
    function change(){enabled=toggle.checked;localStorage.setItem('ailis-chat-companion-motion',enabled?'on':'off');wake();}
    if(toggle){toggle.checked=enabled;toggle.addEventListener('change',change);}
    const observer=new ResizeObserver(wake);observer.observe(root);
    document.addEventListener('visibilitychange',wake);reduced.addEventListener('change',wake);wake();
    return {state,get loaded(){return loading;},dispose(){
        disposed=true;observer.disconnect();document.removeEventListener('visibilitychange',wake);
        if(ready)avatar.app.ticker.remove(update);
        reduced.removeEventListener('change',wake);toggle?.removeEventListener('change',change);
        if(loading) void loading.finally(()=>avatar.dispose());
    }};
}
