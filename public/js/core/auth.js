'use strict';

function showLogin(msg) {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#lgErr').textContent = msg || '';
  $('#lgToken').value = '';
}
function showApp() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
}
async function doLogin() {
  const t = $('#lgToken').value.trim();
  if (!t) return;
  $('#lgErr').textContent = '';
  busy(1);
  try {
    S.token = t;
    const d = await api('GET', '/ping', undefined, { quiet: true });
    LS.set('vpsacc_token', t);
    S.scope = d.scope;
    showApp();
    setView('copilot');
  } catch (e) {
    S.token = '';
    $('#lgErr').textContent = e.status === 401 ? 'Token salah' : e.message;
  } finally {
    busy(-1);
  }
}
function doLogout(msg) {
  S.token = '';
  LS.del('vpsacc_token');
  if (CP.pollTimer) { clearInterval(CP.pollTimer); CP.pollTimer = null; }
  if (CP.loginPollTimer) { clearInterval(CP.loginPollTimer); CP.loginPollTimer = null; }
  CP.loginJobId = null;
  closeAllOv();
  showLogin(msg);
}
