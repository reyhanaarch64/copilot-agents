async function newCopilotChat() {
  const now = Date.now();
  const id = 'draft-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  CP.draftChatId = id;
  CP.chatLoadSeq++;
  setActiveCopilotChat(id);
  CP.after = 0;
  CP.replayUntil = 0;
  CP.replayAssistantThroughSeq = 0;
  showCopilotScreen('chat');
  renderCopilotHistory({
    id,
    title: 'Chat baru',
    createdAt: now,
    updatedAt: now,
    messages: [],
    activities: [],
    uiMessages: [],
    running: false,
    eventSeq: 0
  });
  renderCopilotChats();
  updateCopilotControls();
}

async function ensureCopilotDraftChatPersisted() {
  const draftId = CP.draftChatId;
  if (!draftId || CP.active !== draftId) return CP.active;
  const created = await api('POST', '/copilot/chats', {});
  if (CP.active !== draftId || CP.draftChatId !== draftId) {
    try {
      await api('DELETE', '/copilot/chats/' + encodeURIComponent(created.id));
    } catch (error) {
      if (error.status !== 404) {
        console.error('[copilot] draft chat kosong gagal dibersihkan', error);
        throw new Error('draft chat dibatalkan, tetapi chat kosong gagal dihapus dari server');
      }
    }
    throw new Error('draft chat sudah tidak aktif');
  }
  const pendingFiles = CP.pendingFiles;
  CP.draftChatId = null;
  CP.chats.unshift({
    id: created.id,
    title: created.title || 'Chat baru',
    updatedAt: Date.now(),
    running: false
  });
  setActiveCopilotChat(created.id);
  CP.pendingFiles = pendingFiles;
  CP.after = 0;
  CP.replayUntil = 0;
  CP.replayAssistantThroughSeq = 0;
  renderCopilotHistory({
    ...created,
    updatedAt: Date.now(),
    messages: [],
    activities: [],
    uiMessages: [],
    running: false,
    eventSeq: 0
  });
  renderCopilotChats();
  renderCopilotPendingFiles();
  updateCopilotControls();
  return created.id;
}
async function submitCopilotMessage(message, options = {}) {
  const input = $('#copilotInput');
  const fileIds = Array.isArray(options.fileIds) ? options.fileIds : [];
  const fileMentions = Array.isArray(options.fileMentions) ? options.fileMentions : [];
  if ((!message && !fileIds.length && !fileMentions.length) ||
      !CP.active || CP.busy || CP.uploadingFiles) return false;
  let chatId = CP.active;
  hideCopilotMentionSuggestions();
  CP.busy = true;
  updateCopilotControls();
  let optimisticRow = null;
  try {
    if (chatId === CP.draftChatId) chatId = await ensureCopilotDraftChatPersisted();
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
    if (CP.active === chatId && CP.draftChatId !== chatId) {
      await loadCopilotChat(chatId, { quiet: true });
    }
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
  const chatId = CP.active;
  if (!chatId) return;
  if (chatId === CP.draftChatId) {
    if (!(await confirmD('Buang draft chat?', 'Pesan belum dikirim dan draft ini belum disimpan.', 'Buang', true))) return;
    CP.chatLoadSeq++;
    setActiveCopilotChat(null);
    showCopilotScreen('home');
    renderCopilotChats();
    updateCopilotControls();
    return;
  }
  if (!(await confirmD('Hapus chat?', 'Riwayat chat dan aktivitasnya akan dihapus.', 'Hapus', true))) return;
  try {
    if (CP.offline) {
      if (!window.CopilotFileCache) throw new Error('cache lokal tidak tersedia untuk mengantrekan penghapusan');
      await window.CopilotFileCache.queueChatDeletion(chatId);
    } else {
      try {
        await api('DELETE', '/copilot/chats/' + encodeURIComponent(chatId));
      } catch (error) {
        if (error.status === 404) {
          // A previous delete may have reached the server before its response was lost.
        } else if (error.status || error.name === 'AbortError') {
          throw error;
        } else {
          if (!window.CopilotFileCache) throw error;
          CP.offline = true;
          updateCopilotControls();
          await window.CopilotFileCache.queueChatDeletion(chatId);
        }
      }
      if (!CP.offline && window.CopilotFileCache) {
        try {
          await window.CopilotFileCache.removeChat(chatId);
        } catch (error) {
          console.error('[copilot] cache chat lokal gagal dihapus', error);
          await window.CopilotFileCache.queueChatDeletion(chatId);
          toast('chat dihapus di server; penghapusan cache lokal akan diselesaikan saat online', 'err');
        }
      }
    }
    removeCopilotChatFromList(chatId);
    if (CP.offline) {
      toast('chat dihapus di perangkat; penghapusan server disinkronkan saat online');
    } else {
      await loadCopilot();
    }
  } catch (e) {
    toast(e.message || 'Chat gagal dihapus', 'err');
  }
}

function removeCopilotChatFromList(chatId) {
  if (CP.active === chatId) setActiveCopilotChat(null);
  CP.selectedChatIds.delete(chatId);
  CP.chats = CP.chats.filter(chat => chat.id !== chatId);
  renderCopilotChats();
  updateCopilotControls();
}

function scheduleCopilotChatDeletionSync() {
  if (CP.chatDeletionSyncTimer || CP.offline) return;
  CP.chatDeletionSyncTimer = setTimeout(() => {
    CP.chatDeletionSyncTimer = null;
    if (!CP.offline) {
      syncPendingCopilotChatDeletions()
        .catch(error => console.error('[copilot] pengulangan sinkronisasi penghapusan gagal', error));
    }
  }, 30000);
}

async function syncPendingCopilotChatDeletions() {
  if (CP.offline || !window.CopilotFileCache) return [];
  let pending;
  try {
    pending = await window.CopilotFileCache.pendingChatDeletions();
  } catch (error) {
    console.error('[copilot] antrean penghapusan chat gagal dibaca', error);
    toast('antrean penghapusan chat lokal gagal dibaca', 'err');
    throw error;
  }
  const remaining = new Set();
  for (const deletion of pending) {
    try {
      await api('DELETE', '/copilot/chats/' + encodeURIComponent(deletion.id));
    } catch (error) {
      if (error.status === 404) {
        // The chat is already absent on the server.
      } else {
        remaining.add(deletion.id);
        if (!error.status && error.name !== 'AbortError') {
          CP.offline = true;
          updateCopilotControls();
          for (const later of pending.slice(pending.indexOf(deletion) + 1)) remaining.add(later.id);
          break;
        }
        if (error.name !== 'AbortError') {
          console.error('[copilot] penghapusan chat tertunda gagal disinkronkan', deletion.id, error);
          toast(error.message || 'penghapusan chat tertunda gagal disinkronkan', 'err');
        }
        continue;
      }
    }
    try {
      await window.CopilotFileCache.acknowledgeChatDeletion(deletion.id);
    } catch (error) {
      remaining.add(deletion.id);
      console.error('[copilot] tanda penghapusan chat lokal gagal diperbarui', deletion.id, error);
    }
  }
  if (remaining.size) scheduleCopilotChatDeletionSync();
  else if (CP.chatDeletionSyncTimer) {
    clearTimeout(CP.chatDeletionSyncTimer);
    CP.chatDeletionSyncTimer = null;
  }
  return [...remaining];
}
