'use strict';

function wire() {
  $('#copilotNew').onclick = newCopilotChat;
  $('#copilotHomeNewChat').onclick = newCopilotChat;
  $('#copilotHomeBrand').onclick = () => {
    if (CP.active === CP.draftChatId) setActiveCopilotChat(null);
    showCopilotScreen('home');
    renderCopilotChats();
  };
  $('#copilotSidebarToggle').onclick = () => setCopilotSidebarOpen(true);
  $('#copilotSidebarScrim').onclick = () => setCopilotSidebarOpen(false);
  $('#copilotChatSearch').addEventListener('input', event => {
    CP.chatQuery = event.target.value;
    renderCopilotChats();
  });
  $('#copilotChatSelectToggle').onclick = toggleCopilotChatSelectionMode;
  $('#copilotChatSelectAll').onclick = selectAllCopilotChats;
  $('#copilotChatSelectionDelete').onclick = deleteSelectedCopilotChats;
  $('#copilotChatSelectionCancel').onclick = cancelCopilotChatSelection;
  $('#copilotLogin').onclick = startCopilotLogin;
  $('#copilotLoginCancel').onclick = cancelCopilotLogin;
  $('#copilotAccountSelect').onchange = switchCopilotAccount;
  $('#copilotAddAccount').onclick = addCopilotAccount;
  $('#copilotRemoveAccount').onclick = removeCopilotAccount;
  $('#copilotLoginCopy').onclick = () => copyText($('#copilotLoginCode').textContent)
    .then(() => toast('Kode verifikasi disalin'), () => toast('Gagal menyalin kode', 'err'));
  $('#copilotHomeSettings').onclick = openCopilotSettings;
  $('#copilotChatSettings').onclick = openCopilotSettings;
  $('#copilotTopSettings').onclick = openCopilotSettings;
  $('#copilotHomeSettingsShortcut').onclick = openCopilotSettings;
  const openMcpManager = () => $('#copilotMcpManage').click();
  $('#copilotMcpShortcut').onclick = openMcpManager;
  $('#copilotTopMcp').onclick = openMcpManager;
  $('#copilotHomeMcp').onclick = openMcpManager;
  $('#copilotThemeToggle').onclick = () => {
    const current = document.documentElement.dataset.theme ||
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    window.vpsTheme.set(current === 'dark' ? 'light' : 'dark');
  };
  $('#copilotSettingsBack').onclick = () => showCopilotScreen('home');
  $('#copilotDelete').onclick = deleteCopilotChat;
  $('#copilotComposer').addEventListener('submit', sendCopilotMessage);
  window.CopilotMcp.init({ api, toast, confirmD, openOv, closeOv });
  $('#copilotFileUpload').onclick = () => {
    $('#copilotPlusMenu').classList.add('hidden');
    $('#copilotFilePicker').click();
  };
  $('#copilotFilePicker').addEventListener('change', uploadCopilotFiles);
  const copilotInput = $('#copilotInput');
  copilotInput.addEventListener('input', handleCopilotMentionInput);
  copilotInput.addEventListener('blur', () => setTimeout(hideCopilotMentionSuggestions, 140));
  copilotInput.addEventListener('keydown', e => {
    if (handleCopilotMentionKeydown(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 &&
        !window.matchMedia('(max-width: 680px)').matches) {
      e.preventDefault();
      $('#copilotComposer').requestSubmit();
    }
  });
  $('#copilotShowList').onclick = () => {
    if (window.matchMedia('(max-width: 759px)').matches) {
      setCopilotSidebarOpen(true);
    } else {
      showCopilotScreen('home');
      renderCopilotChats();
      updateCopilotControls();
    }
  };

  $('#lgBtn').onclick = doLogin;
  $('#lgToken').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#lgEye').onclick = () => {
    const input = $('#lgToken');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('#lgEye').firstChild.textContent = show ? 'visibility_off' : 'visibility';
  };
}
