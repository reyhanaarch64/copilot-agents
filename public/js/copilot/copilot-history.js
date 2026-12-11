function renderCopilotHistory(chat) {
  const box = $('#copilotMessages');
  if (box.dataset.followScrollBound !== 'true') {
    box.addEventListener('scroll', () => {
      CP.autoFollowChat = box.scrollHeight - box.scrollTop - box.clientHeight <= 120;
    }, { passive: true });
    box.dataset.followScrollBound = 'true';
  }
  const sameChat = box.dataset.chatId === chat.id;
  const previousScrollTop = box.scrollTop;
  const wasFollowing = CP.autoFollowChat;
  CP.suppressChatScroll = true;
  try {
    renderCopilotHistoryContent(chat, box);
  } finally {
    CP.suppressChatScroll = false;
    box.dataset.chatId = chat.id;
    CP.autoFollowChat = !sameChat || wasFollowing;
    requestAnimationFrame(() => {
      if (CP.active !== chat.id || box.dataset.chatId !== chat.id) return;
      if (CP.autoFollowChat) box.scrollTop = box.scrollHeight;
      else if (sameChat) box.scrollTop = previousScrollTop;
    });
  }
}
function renderCopilotHistoryContent(chat, box) {
  resetCopilotVisualizationRendering();
  box.replaceChildren();
  $('#copilotChatScreen').classList.remove('copilot-chat-empty');
  box.dataset.lastCopilotDate = '';
  CP.activities.clear();
  CP.mcpApprovals.clear();
  CP.workDrawer = null;
  CP.workList = null;
  CP.commandStates.clear();
  CP.assistantNode = null;
  CP.assistantText = '';
  CP.assistantRawText = '';
  CP.assistantSegment = null;
  CP.assistantMessageIds.clear();
  CP.visualizations.clear();
  if (Array.isArray(chat.uiMessages)) {
    renderCopilotProjectedHistory(chat, box);
    return;
  }
  const assistantTurns = new Map();
  const history = [
    ...(chat.messages || []).map(message => ({ kind: 'message', at: message.at || 0, message })),
    ...(chat.activities || []).map(activity => ({ kind: 'activity', at: activity.startedAt || activity.endedAt || 0, activity }))
  ].sort((a, b) => a.at - b.at);
  history.forEach(item => {
    if (item.kind === 'message') {
      if (item.message.role === 'user') {
        CP.workDrawer = null;
        CP.workList = null;
        CP.commandStates.clear();
        assistantTurns.clear();
      }
      if (item.message.role === 'assistant' && item.message.turnId) {
        if (item.message.messageId) CP.assistantMessageIds.add(item.message.messageId);
        let body = assistantTurns.get(item.message.turnId);
        if (!body) {
          body = copilotMessage('assistant', '', item.message.at);
          assistantTurns.set(item.message.turnId, body);
        }
        body.closest('.copilot-message').dataset.turnId = item.message.turnId;
        appendCopilotMarkdown(body, item.message.content || '');
      } else {
        const interaction = item.message.interaction ||
          (item.message.role === 'user' ? parseLegacyInteractionMessage(item.message.content) : null);
        const body = copilotMessage(item.message.role, item.message.content, item.message.at,
          item.message.files, interaction);
        if (item.message.role === 'assistant' && item.message.turnId) {
          body.closest('.copilot-message').dataset.turnId = item.message.turnId;
        }
      }
      if (item.message.role === 'assistant') {
        if (item.message.interrupted) {
          const row = item.message.turnId
            ? assistantTurns.get(item.message.turnId)?.closest('.copilot-message')
            : [...box.querySelectorAll('.copilot-message.assistant')].at(-1);
          markCopilotMessageInterrupted(row);
        }
        if (item.message.messageId) CP.assistantMessageIds.add(item.message.messageId);
        CP.workDrawer = null;
        CP.workList = null;
        CP.commandStates.clear();
      }
      return;
    }
    const a = item.activity;
    if (a.kind === 'tool' && a.name === 'set_title') return;
    if (a.kind === 'web_search') {
      const node = copilotActivity(a.id, 'Riwayat pencarian lama');
      $('.copilot-command-inline', node).textContent = 'Pencarian web (fitur dihapus)';
      $('.copilot-command-meta', node).textContent = a.query || '';
      copilotActivityText(node).textContent = a.query || 'Pencarian web dari riwayat lama.';
      const sources = Array.isArray(a.sources) ? a.sources : [];
      if (sources.length) {
        const links = h('div', 'copilot-legacy-search-links');
        sources.slice(0, 5).forEach(source => {
          if (!source || typeof source.url !== 'string') return;
          let url;
          try { url = new URL(source.url); }
          catch { return; }
          if (!['http:', 'https:'].includes(url.protocol)) return;
          const link = h('a', null, source.host || url.hostname);
          link.href = url.href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          links.append(link);
        });
        if (links.childElementCount) $('.copilot-tool-result', node).append(links);
      }
      return;
    } else if (a.kind === 'visualization') {
      if (a.id) CP.visualizations.add(a.id);
      let body = a.turnId && assistantTurns.get(a.turnId);
      if (!body) {
        body = copilotMessage('assistant', '', a.startedAt || a.endedAt || Date.now());
        if (a.turnId) assistantTurns.set(a.turnId, body);
      }
      body.append(copilotVisualizationNode(a.spec, a.id));
    } else if (a.kind === 'visualization_quiz_result') {
      const card = [...box.querySelectorAll('.copilot-visualization')]
        .find(element => element.dataset.visualizationId === a.visualizationId);
      if (card) updateCopilotQuizResult(card, a.result);
    } else if (a.kind === 'visualization_interaction_result') {
      const card = [...box.querySelectorAll('.copilot-visualization')]
        .find(element => element.dataset.visualizationId === a.visualizationId);
      if (card) updateCopilotInteractionResult(card, a.result || {});
    } else if (a.kind === 'command') {
      const label = a.running ? 'Berjalan' : (a.error ? 'Gagal' : (a.signal ? 'Dihentikan' : (a.code === 0 ? 'Selesai' : 'Kode ' + a.code)));
      const node = copilotCommandActivity(a.id, label, a.command, a.cwd);
      if (a.error || (a.code != null && a.code !== 0)) node.classList.add('failed');
      appendCopilotCommandOutput(node, a.output || '');
      if (a.error) appendCopilotCommandOutput(node, '\n' + a.error);
    } else {
      const node = copilotActivity(a.id, a.success ? 'Selesai' : 'Gagal');
      const toolLabel = a.toolName || a.name || 'MCP tool';
      $('.copilot-command-inline', node).textContent = a.serverName
        ? toolLabel + ' · ' + a.serverName
        : toolLabel;
      $('.copilot-command-meta', node).textContent = a.serverName ? 'Konektor MCP: ' + a.serverName : '';
      const args = a.args && typeof a.args === 'object' && !Array.isArray(a.args) ? a.args : {};
      $('.copilot-tool-args', node).textContent = JSON.stringify(args, null, 2);
      $('.copilot-tool-args-label', node).classList.toggle('hidden', !Object.keys(args).length);
      renderCopilotToolResult(node, a.result || { contents: [{ type: 'text', text: a.output || '' }] }, a.error, a.name);
      if (!a.success) node.classList.add('failed');
    }
  });
  if (!(chat.messages || []).length && !(chat.activities || []).length) {
    const empty = h('div', 'copilot-empty-state');
    const emblem = h('div', 'copilot-empty-emblem');
    emblem.setAttribute('aria-hidden', 'true');
    emblem.append(h('span', 'ms copilot-empty-robot', 'smart_toy'));
    empty.append(
      emblem,
      h('span', 'copilot-empty-kicker', 'COPILOT · SIAP MEMBANTU'),
      h('h2', null, 'Mulai dari satu ide.'),
      h('p', null, 'Tanya apa saja, jelajahi web, atau minta bantuan mengelola file.')
    );
    box.append(empty);
    $('#copilotChatScreen').classList.add('copilot-chat-empty');
  }
}
function renderCopilotProjectedHistory(chat, box) {
  for (const message of chat.uiMessages) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
    if (message.role === 'user') {
      CP.workDrawer = null;
      CP.workList = null;
      CP.commandStates.clear();
      const interaction = message.interaction || parseLegacyInteractionMessage(message.content);
      copilotMessage('user', message.content || '', message.at, message.files, interaction);
      continue;
    }

    const body = copilotMessage('assistant', '', message.at);
    const row = body.closest('.copilot-message');
    if (message.turnId) row.dataset.turnId = message.turnId;
    if (Array.isArray(message.messageIds)) {
      message.messageIds.forEach(id => CP.assistantMessageIds.add(id));
    }
    CP.assistantNode = body;
    CP.workDrawer = null;
    CP.workList = null;
    const rawText = [];
    for (const part of message.parts || []) {
      const partSeq = Number.isSafeInteger(part.displaySeq)
        ? part.displaySeq
        : (Number.isSafeInteger(part.seq) ? part.seq : 0);
      CP.currentEventSeq = partSeq;
      if (part.type === 'text') {
        rawText.push(part.text || '');
        appendCopilotMarkdown(body, part.text || '', partSeq);
      } else if (part.type === 'visualization') {
        CP.workDrawer = null;
        CP.workList = null;
        if (part.id) CP.visualizations.add(part.id);
        insertCopilotAssistantPart(body, copilotVisualizationNode(part.spec, part.id), partSeq);
      } else if (part.type === 'activity' && part.activity) {
        CP.workDrawer = null;
        CP.workList = null;
        renderCopilotHistoryActivity(part.activity);
      }
    }
    row.dataset.rawText = rawText.join('\n\n');
    updateCopilotMessageActions(row);
    if (message.interrupted) markCopilotMessageInterrupted(row);
    CP.assistantNode = null;
    CP.workDrawer = null;
    CP.workList = null;
  }

  for (const activity of chat.activities || []) {
    if (activity.kind === 'visualization_quiz_result') {
      const card = [...box.querySelectorAll('.copilot-visualization')]
        .find(element => element.dataset.visualizationId === activity.visualizationId);
      if (card) updateCopilotQuizResult(card, activity.result);
    } else if (activity.kind === 'visualization_interaction_result') {
      const card = [...box.querySelectorAll('.copilot-visualization')]
        .find(element => element.dataset.visualizationId === activity.visualizationId);
      if (card) updateCopilotInteractionResult(card, activity.result || {});
    }
  }

  if (!chat.uiMessages.length) {
    const empty = h('div', 'copilot-empty-state');
    const emblem = h('div', 'copilot-empty-emblem');
    emblem.setAttribute('aria-hidden', 'true');
    emblem.append(h('span', 'ms copilot-empty-robot', 'smart_toy'));
    empty.append(
      emblem,
      h('span', 'copilot-empty-kicker', 'COPILOT · SIAP MEMBANTU'),
      h('h2', null, 'Mulai dari satu ide.'),
      h('p', null, 'Tanya apa saja, jelajahi web, atau minta bantuan mengelola file.')
    );
    box.append(empty);
    $('#copilotChatScreen').classList.add('copilot-chat-empty');
  }
}
function renderCopilotHistoryActivity(activity) {
  if (activity.kind === 'tool' && activity.name === 'set_title') return;
  if (activity.kind === 'approval') {
    const labels = {
      pending: 'Menunggu persetujuan',
      approved: 'Disetujui',
      rejected: 'Ditolak',
      interrupted: 'Terhenti'
    };
    const node = copilotActivity(activity.id, labels[activity.approvalState] || 'Status persetujuan');
    $('.copilot-command-inline', node).textContent =
      activity.toolName || activity.command || activity.approvalType || 'Persetujuan';
    $('.copilot-command-meta', node).textContent = [
      activity.serverName ? 'Konektor MCP: ' + activity.serverName : '',
      activity.cwd ? 'Di: ' + activity.cwd : '',
      activity.reason || ''
    ].filter(Boolean).join(' · ');
    copilotActivityText(node).textContent = activity.args
      ? JSON.stringify(activity.args, null, 2)
      : activity.command || '';
    return;
  }
  if (activity.kind === 'web_search') {
    const node = copilotActivity(activity.id, 'Riwayat pencarian lama');
    $('.copilot-command-inline', node).textContent = 'Pencarian web (fitur dihapus)';
    $('.copilot-command-meta', node).textContent = activity.query || '';
    copilotActivityText(node).textContent = activity.query || 'Pencarian web dari riwayat lama.';
    const links = h('div', 'copilot-legacy-search-links');
    (Array.isArray(activity.sources) ? activity.sources : []).slice(0, 5).forEach(source => {
      if (!source || typeof source.url !== 'string') return;
      let url;
      try { url = new URL(source.url); }
      catch { return; }
      if (!['http:', 'https:'].includes(url.protocol)) return;
      const link = h('a', null, source.host || url.hostname);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      links.append(link);
    });
    if (links.childElementCount) $('.copilot-tool-result', node).append(links);
  } else if (activity.kind === 'command') {
    const label = activity.running ? 'Berjalan' : (activity.error ? 'Gagal' :
      (activity.signal ? 'Dihentikan' : (activity.code === 0 ? 'Selesai' : 'Kode ' + activity.code)));
    const node = copilotCommandActivity(activity.id, label, activity.command, activity.cwd);
    if (activity.approval) {
      const state = activity.approval.state || 'unknown';
      $('.copilot-command-meta', node).textContent +=
        ' · Persetujuan: ' + state +
        (activity.approval.reason ? ' (' + activity.approval.reason + ')' : '');
    }
    if (activity.error || (activity.code != null && activity.code !== 0)) node.classList.add('failed');
    appendCopilotCommandOutput(node, activity.output || '');
    if (activity.error) appendCopilotCommandOutput(node, '\n' + activity.error);
  } else {
    const node = copilotActivity(activity.id, activity.success === false ? 'Gagal' :
      (activity.endedAt ? 'Selesai' : 'Berjalan'));
    const toolLabel = activity.toolName || activity.name || 'MCP tool';
    $('.copilot-command-inline', node).textContent = activity.serverName
      ? toolLabel + ' · ' + activity.serverName
      : toolLabel;
    $('.copilot-command-meta', node).textContent = activity.serverName
      ? 'Konektor MCP: ' + activity.serverName
      : '';
    if (activity.approval) {
      $('.copilot-command-meta', node).textContent +=
        (activity.serverName ? ' · ' : '') + 'Persetujuan: ' + (activity.approval.state || 'unknown') +
        (activity.approval.reason ? ' (' + activity.approval.reason + ')' : '');
    }
    const args = activity.args && typeof activity.args === 'object' && !Array.isArray(activity.args)
      ? activity.args
      : {};
    $('.copilot-tool-args', node).textContent = JSON.stringify(args, null, 2);
    $('.copilot-tool-args-label', node).classList.toggle('hidden', !Object.keys(args).length);
    renderCopilotToolResult(node, activity.result || {
      contents: [{ type: 'text', text: activity.output || '' }]
    }, activity.error || (activity.success === false
      ? 'tool gagal tanpa detail error dari Copilot SDK.'
      : ''), activity.name);
    if (activity.success === false) {
      node.classList.add('failed');
      node.open = true;
    }
  }
}
function renderCopilotChats() {
  const list = $('#copilotChatList');
  list.replaceChildren();
  $('#copilotDashboardChats').textContent = String(CP.chats.length);
  for (const id of CP.selectedChatIds) {
    if (!CP.chats.some(chat => chat.id === id)) CP.selectedChatIds.delete(id);
  }
  const query = CP.chatQuery.trim().toLocaleLowerCase('id');
  const visibleChats = query
    ? CP.chats.filter(chat => (chat.title || '').toLocaleLowerCase('id').includes(query) ||
      (chat.preview || '').toLocaleLowerCase('id').includes(query))
    : CP.chats;
  if (!visibleChats.length) {
    list.append(h('div', 'copilot-empty small',
      query ? 'Tidak ada percakapan yang cocok.' : 'Belum ada chat.'));
    updateCopilotChatSelectionUI();
    return;
  }
  visibleChats.forEach(chat => {
    const item = h('button', 'copilot-chat-item' + (chat.id === CP.active ? ' active' : ''));
    item.type = 'button';
    item.dataset.chatId = chat.id;
    const selected = CP.selectedChatIds.has(chat.id);
    item.classList.toggle('selected', selected);
    item.setAttribute('aria-pressed', String(selected));
    const selectedIcon = h('span', 'ms copilot-chat-selected-icon', 'check_circle');
    selectedIcon.setAttribute('aria-hidden', 'true');
    item.append(selectedIcon);
    const heading = h('span', 'copilot-chat-item-head');
    heading.append(h('strong', null, chat.title || 'Chat baru'));
    const date = new Date(chat.lastMessageAt || chat.updatedAt);
    const time = h('time', 'copilot-chat-item-time',
      Number.isFinite(date.getTime())
        ? date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' · ' +
          date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false })
        : '');
    if (Number.isFinite(date.getTime())) time.dateTime = date.toISOString();
    time.title = fmtDate(chat.lastMessageAt || chat.updatedAt);
    heading.append(time);
    item.append(heading);
    item.append(h('span', 'copilot-chat-preview',
      chat.preview || (chat.directory ? chat.directory : 'Belum ada pesan')));
    if (chat.running) item.append(h('small', 'copilot-chat-status', 'Sedang berjalan'));
    item.addEventListener('pointerdown', event => {
      if (CP.chatSelectionMode || event.isPrimary === false || event.button !== 0) return;
      clearTimeout(CP.chatPressTimer);
      CP.chatPressStart = { id: chat.id, x: event.clientX, y: event.clientY };
      const pointerId = event.pointerId;
      const finishPointer = pointerEvent => {
        if (pointerEvent.pointerId !== pointerId) return;
        document.removeEventListener('pointerup', finishPointer);
        document.removeEventListener('pointercancel', finishPointer);
        cancelLongPress(pointerEvent);
      };
      document.addEventListener('pointerup', finishPointer);
      document.addEventListener('pointercancel', finishPointer);
      CP.chatPressTimer = setTimeout(() => {
        CP.chatPressTimer = null;
        CP.chatPressStart = null;
        CP.suppressChatClickId = chat.id;
        selectCopilotChat(chat.id, item);
      }, 500);
    });
    item.addEventListener('pointermove', event => {
      if (!CP.chatPressStart || CP.chatPressStart.id !== chat.id) return;
      if (Math.hypot(event.clientX - CP.chatPressStart.x, event.clientY - CP.chatPressStart.y) > 12) {
        clearTimeout(CP.chatPressTimer);
        CP.chatPressTimer = null;
        CP.chatPressStart = null;
      }
    });
    const cancelLongPress = event => {
      clearTimeout(CP.chatPressTimer);
      CP.chatPressTimer = null;
      CP.chatPressStart = null;
      if (event.type === 'pointercancel' && CP.suppressChatClickId === chat.id) {
        CP.suppressChatClickId = null;
      } else if (event.type === 'pointerup' && CP.suppressChatClickId === chat.id) {
        clearTimeout(CP.chatClickSuppressTimer);
        CP.chatClickSuppressTimer = setTimeout(() => {
          CP.suppressChatClickId = null;
          CP.chatClickSuppressTimer = null;
        }, 0);
      }
    };
    item.onclick = event => {
      if (CP.suppressChatClickId === chat.id) {
        event.preventDefault();
        CP.suppressChatClickId = null;
        clearTimeout(CP.chatClickSuppressTimer);
        CP.chatClickSuppressTimer = null;
        return;
      }
      if (CP.chatSelectionMode) toggleCopilotChatSelection(chat.id, item);
      else loadCopilotChat(chat.id);
    };
    list.append(item);
  });
  updateCopilotChatSelectionUI();
}
function updateCopilotChatSelectionUI() {
  const selecting = CP.chatSelectionMode;
  $('#copilotHomeActions').classList.toggle('hidden', selecting);
  $('#copilotChatSelectionToolbar').classList.toggle('hidden', !selecting);
  $('#copilotChatSelectToggle').textContent = selecting ? 'Batal' : 'Pilih';
  $('#copilotChatSelectToggle').setAttribute('aria-pressed', String(selecting));
  $('#copilotChatSelectionCount').textContent = CP.selectedChatIds.size + ' dipilih';
  $('#copilotChatSelectAll').disabled = CP.bulkDeletingChats ||
    !CP.chats.length || CP.selectedChatIds.size === CP.chats.length;
  $('#copilotChatSelectionDelete').disabled = CP.bulkDeletingChats || !CP.selectedChatIds.size;
  $('#copilotChatSelectionCancel').disabled = CP.bulkDeletingChats;
}
function toggleCopilotChatSelectionMode() {
  if (CP.chatSelectionMode) {
    cancelCopilotChatSelection();
    return;
  }
  CP.chatSelectionMode = true;
  updateCopilotChatSelectionUI();
}
function syncCopilotChatItemSelection(item, chatId) {
  const selected = CP.selectedChatIds.has(chatId);
  item.classList.toggle('selected', selected);
  item.setAttribute('aria-pressed', String(selected));
}
function selectCopilotChat(chatId, item) {
  CP.chatSelectionMode = true;
  CP.selectedChatIds.add(chatId);
  syncCopilotChatItemSelection(item, chatId);
  updateCopilotChatSelectionUI();
}
function toggleCopilotChatSelection(chatId, item) {
  if (CP.bulkDeletingChats) return;
  if (CP.selectedChatIds.has(chatId)) CP.selectedChatIds.delete(chatId);
  else CP.selectedChatIds.add(chatId);
  syncCopilotChatItemSelection(item, chatId);
  updateCopilotChatSelectionUI();
}
function cancelCopilotChatSelection() {
  if (CP.bulkDeletingChats) return;
  clearTimeout(CP.chatPressTimer);
  clearTimeout(CP.chatClickSuppressTimer);
  CP.chatPressTimer = null;
  CP.chatPressStart = null;
  CP.chatClickSuppressTimer = null;
  CP.suppressChatClickId = null;
  CP.chatSelectionMode = false;
  CP.selectedChatIds.clear();
  renderCopilotChats();
}
function selectAllCopilotChats() {
  CP.chats.forEach(chat => CP.selectedChatIds.add(chat.id));
  renderCopilotChats();
}
async function deleteSelectedCopilotChats() {
  const selectedIds = [...CP.selectedChatIds];
  if (!selectedIds.length || CP.bulkDeletingChats) return;
  const runningCount = selectedIds.filter(id => CP.chats.find(chat => chat.id === id)?.running).length;
  const warning = runningCount
    ? ' ' + runningCount + ' chat yang sedang berjalan akan dilewati.'
    : '';
  if (!(await confirmD(
    'Hapus ' + selectedIds.length + ' chat?',
    'Riwayat chat dan aktivitasnya akan dihapus.' + warning,
    'Hapus',
    true
  ))) return;

  CP.bulkDeletingChats = true;
  updateCopilotChatSelectionUI();
  const deletedIds = [];
  const failures = [];
  const queuedIds = new Set();
  for (const id of selectedIds) {
    const chat = CP.chats.find(item => item.id === id);
    if (!chat || chat.running) continue;
    try {
      if (CP.offline) {
        if (!window.CopilotFileCache) throw new Error('cache lokal tidak tersedia untuk mengantrekan penghapusan');
        await window.CopilotFileCache.queueChatDeletion(id);
        queuedIds.add(id);
      } else {
        try {
          await api('DELETE', '/copilot/chats/' + encodeURIComponent(id));
        } catch (error) {
          if (error.status === 404) {
            // A previous delete may have reached the server before its response was lost.
          } else {
            if (error.status || error.name === 'AbortError' || !window.CopilotFileCache) throw error;
            CP.offline = true;
            updateCopilotControls();
            await window.CopilotFileCache.queueChatDeletion(id);
            queuedIds.add(id);
          }
        }
      }
      deletedIds.push(id);
    } catch (error) {
      failures.push({ title: chat.title || 'Chat', message: error.message || 'gagal dihapus' });
    }
  }

  if (deletedIds.includes(CP.active)) setActiveCopilotChat(null);
  if (window.CopilotFileCache) {
    for (const id of deletedIds.filter(chatId => !queuedIds.has(chatId))) {
      try {
        await window.CopilotFileCache.removeChat(id);
      } catch (error) {
        console.error('[copilot] cache chat lokal gagal dihapus', id, error);
        try {
          await window.CopilotFileCache.queueChatDeletion(id);
          queuedIds.add(id);
        } catch (queueError) {
          failures.push({
            title: CP.chats.find(chat => chat.id === id)?.title || 'Chat',
            message: queueError.message || 'cache lokal gagal dihapus'
          });
        }
      }
    }
  }
  CP.selectedChatIds.clear();
  CP.chatSelectionMode = false;
  CP.chats = CP.chats.filter(chat => !deletedIds.includes(chat.id));
  if (!CP.offline) {
    try {
      const data = await api('GET', '/copilot/chats');
      const pending = window.CopilotFileCache
        ? new Set((await window.CopilotFileCache.pendingChatDeletions()).map(item => item.id))
        : new Set();
      CP.chats = (data.chats || []).filter(chat => !pending.has(chat.id));
      if (CP.active && !CP.chats.some(chat => chat.id === CP.active)) setActiveCopilotChat(null);
    } catch (error) {
      if (!error.status && error.name !== 'AbortError') {
        CP.offline = true;
        updateCopilotControls();
      } else {
        failures.push({ title: 'Daftar chat', message: error.message || 'gagal diperbarui' });
      }
    }
  }
  CP.bulkDeletingChats = false;
  renderCopilotChats();
  updateCopilotControls();

  const skippedCount = runningCount;
  if (failures.length) {
    const detail = failures[0].title + ': ' + failures[0].message;
    toast(deletedIds.length + ' chat dihapus, ' + failures.length + ' gagal. ' + detail, 'err');
  } else if (queuedIds.size) {
    toast(queuedIds.size + ' chat dihapus di perangkat; penghapusan server disinkronkan saat online');
  } else {
    toast(deletedIds.length + ' chat dihapus' +
      (skippedCount ? ', ' + skippedCount + ' chat berjalan dilewati' : ''));
  }
}
