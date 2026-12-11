function showCopilotScreen(screen) {
  CP.screen = screen;
  setCopilotSidebarOpen(false);
  const mobile = window.matchMedia('(max-width: 759px)').matches;
  $('#copilotHome').classList.toggle('hidden', mobile);
  $('#copilotHomeScreen').classList.toggle('hidden', screen !== 'home');
  $('#copilotSettingsScreen').classList.toggle('hidden', screen !== 'settings');
  $('#copilotChatScreen').classList.toggle('hidden', screen !== 'chat');
  document.body.classList.toggle('copilot-home-screen', screen === 'home');
  $('.copilot-main').classList.toggle('chat-mode', screen === 'chat');
  $('#copilotPageTitle').textContent = screen === 'settings' ? 'Pengaturan' : screen === 'chat' ? 'Chat' : 'Beranda';
}
window.addEventListener('resize', () => {
  if (document.body.dataset.appMode !== 'copilot') return;
  $('#copilotHome').classList.toggle('hidden', window.matchMedia('(max-width: 759px)').matches);
  setCopilotSidebarOpen(false);
});
function setCopilotSidebarOpen(open) {
  const mobile = window.matchMedia('(max-width: 759px)').matches;
  const sidebar = $('#copilotHome');
  sidebar.classList.toggle('hidden', mobile && !open);
  sidebar.classList.toggle('open', mobile && open);
  $('#copilotSidebarScrim').classList.toggle('open', mobile && open);
  $('#copilotSidebarToggle').setAttribute('aria-expanded', String(mobile && open));
}
async function refreshCopilotHome() {
  if (CP.homePolling || Date.now() - CP.homeRefreshAt < 2500 || S.view !== 'copilot' || CP.screen !== 'home') return;
  CP.homePolling = true;
  CP.homeRefreshAt = Date.now();
  try {
    const data = await api('GET', '/copilot/chats');
    if (S.view !== 'copilot' || CP.screen !== 'home') return;
    CP.chats = data.chats || [];
    if (CP.active && !CP.chats.some(chat => chat.id === CP.active)) setActiveCopilotChat(null);
    renderCopilotChats();
  } catch (error) {
    console.warn('[copilot] gagal memperbarui daftar chat', error);
  } finally {
    CP.homePolling = false;
  }
}
