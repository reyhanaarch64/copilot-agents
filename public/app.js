'use strict';

// Bootstrap runs after the categorized classic-script modules have initialized.
function boot() {
  const fr = () => document.documentElement.classList.add('fr');
  if (document.fonts && document.fonts.load) {
    document.fonts.load('24px "Material Symbols Rounded"', 'smart_toy')
      .then(fonts => {
        if (fonts.some(font => font.family === 'Material Symbols Rounded')) fr();
      })
      .catch(() => {});
  }
  try {
    if (window.dayjs) {
      if (window.dayjs_plugin_relativeTime) window.dayjs.extend(window.dayjs_plugin_relativeTime);
      window.dayjs.locale('id');
    }
  } catch (e) { /* tanpa dayjs */ }
  $('#lgTitle').textContent = 'Copilot';
  document.title = 'Copilot';
  wire();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('offline', () => {
    CP.offline = true;
    $('#copilotAuthText').textContent = 'offline · histori dan gambar tersimpan tetap bisa dibuka';
    updateCopilotControls();
  });
  window.addEventListener('online', () => {
    if (!CP.offline) return;
    const reopenChat = CP.screen === 'chat' && !CP.autoOpenLastChat;
    CP.offline = false;
    loadCopilot().then(() => {
      if (reopenChat && CP.active) return loadCopilotChat(CP.active, { quiet: true });
    });
  });
  if (!S.token) { showLogin(); return; }
  api('GET', '/ping', undefined, { quiet: true }).then(d => {
    S.scope = d.scope;
    showApp();
    setView('copilot');
  }).catch(e => {
    if (!e.status && window.CopilotFileCache) {
      CP.offline = true;
      showApp();
      setView('copilot');
      return;
    }
    showLogin(e.status === 401 ? 'Sesi habis, masuk lagi' : e.message);
  });
}

boot();
