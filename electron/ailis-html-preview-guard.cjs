// CSP blocks subresources, not iframe self-navigation. Keep executed srcdoc documents offline.
function guardHtmlPreviewNavigation(webContents) {
    const guard = event => { if (event.frame?.url === 'about:srcdoc' && event.url !== 'about:srcdoc') event.preventDefault(); };
    webContents.on('will-frame-navigate', guard);
    return () => webContents.off('will-frame-navigate', guard);
}
module.exports = { guardHtmlPreviewNavigation };
