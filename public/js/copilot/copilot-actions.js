async function newCopilotChat() {
  try {
    const chat = await api('POST', '/copilot/chats', {});
    setActiveCopilotChat(chat.id);
    CP.chats.unshift({ id: chat.id, title: chat.title || 'Chat baru', updatedAt: Date.now(), running: false });
    renderCopilotChats();
    await loadCopilotChat(chat.id);
  } catch (e) {
    toast(e.message || 'Chat baru gagal dibuat', 'err');
  }
}
async function submitCopilotMessage(message, options = {}) {
  const input = $('#copilotInput');
  const fileIds = Array.isArray(options.fileIds) ? options.fileIds : [];
  const fileMentions = Array.isArray(options.fileMentions) ? options.fileMentions : [];
  if ((!message && !fileIds.length && !fileMentions.length) ||
      !CP.active || CP.busy || CP.uploadingFiles) return false;
  const chatId = CP.active;
  hideCopilotMentionSuggestions();
  CP.busy = true;
  updateCopilotControls();
  let optimisticRow = null;
  try {
    const selectedFileIds = new Set(fileIds);
    const selectedMentionPaths = new Set(
      fileMentions.filter(file => file && typeof file.path === 'string').map(file => file.path)
    );
    const optimisticFiles = CP.pendingFiles.filter(file =>
      (file.id && selectedFileIds.has(file.id)) ||
      (file.source === 'mention' && selectedMentionPaths.has(file.path))
    );
    if (CP.active === chatId) {
      CP.autoFollowChat = true;
      const body = copilotMessage('user', message, Date.now(), optimisticFiles);
      optimisticRow = body.closest('.copilot-message');
    }
    await api('POST', '/copilot/chats/' + encodeURIComponent(chatId) + '/messages', {
      message,
      fileIds,
      fileMentions,
      timezoneOffset: new Date().getTimezoneOffset()
    });
    if (options.clearInput !== false && CP.active === chatId && input.value.trim() === message) input.value = '';
    if (options.clearFiles && CP.active === chatId) {
      CP.pendingFiles = [];
      renderCopilotPendingFiles();
    }
    const chat = CP.chats.find(c => c.id === chatId);
    if (chat) chat.running = true;
    updateCopilotControls();
    if (CP.active === chatId) await loadCopilotChat(chatId);
    return true;
  } catch (e) {
    optimisticRow?.remove();
    if (CP.active === chatId) await loadCopilotChat(chatId, { quiet: true });
    toast(e.message || 'Pesan gagal dikirim', 'err');
    return false;
  } finally {
    CP.busy = false;
    updateCopilotControls();
  }
}
async function sendCopilotMessage(event) {
  event.preventDefault();
  const chat = CP.chats.find(item => item.id === CP.active);
  if (chat?.running) {
    await stopCopilotResponse();
    return;
  }
  await submitCopilotMessage($('#copilotInput').value.trim(), {
    fileIds: CP.pendingFiles.filter(file => file.source !== 'mention').map(file => file.id),
    fileMentions: CP.pendingFiles.filter(file => file.source === 'mention').map(file => ({
      path: file.path, size: file.size, modified: file.modified
    })),
    clearFiles: true
  });
}
async function stopCopilotResponse() {
  const chatId = CP.active;
  const chat = CP.chats.find(item => item.id === chatId);
  if (!chatId || !chat?.running || CP.stoppingChatId === chatId) return;
  CP.stoppingChatId = chatId;
  updateCopilotControls();
  try {
    const result = await api('POST', '/copilot/chats/' + encodeURIComponent(chatId) + '/stop', {});
    if (CP.active === chatId && !result.running) {
      const data = await api('GET', '/copilot/chats');
      CP.chats = data.chats || [];
      renderCopilotChats();
      await loadCopilotChat(chatId, { quiet: true });
    }
  } catch (error) {
    toast(error.message || 'Respons Copilot gagal dihentikan', 'err');
  } finally {
    if (CP.stoppingChatId === chatId) CP.stoppingChatId = null;
    updateCopilotControls();
  }
}
async function deleteCopilotChat() {
  if (!CP.active || !(await confirmD('Hapus chat?', 'Riwayat chat dan aktivitasnya akan dihapus.', 'Hapus', true))) return;
  try {
    await api('DELETE', '/copilot/chats/' + encodeURIComponent(CP.active));
    if (window.CopilotFileCache) {
      await window.CopilotFileCache.removeChat(CP.active)
        .catch(error => console.warn('[copilot] cache chat lokal gagal dihapus', error));
    }
    setActiveCopilotChat(null);
    await loadCopilot();
  } catch (e) {
    toast(e.message || 'Chat gagal dihapus', 'err');
  }
}
