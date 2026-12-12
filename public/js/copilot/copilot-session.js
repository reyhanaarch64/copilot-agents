async function loadCopilotChat(id, options = {}) {
  const loadSeq = ++CP.chatLoadSeq;
  let cached = null;
  if (window.CopilotFileCache) {
    try {
      if (await window.CopilotFileCache.hasPendingChatDeletion(id)) {
        removeCopilotChatFromList(id);
        return;
      }
      cached = await window.CopilotFileCache.getChat(id);
    }
    catch (error) { console.warn('[copilot] cache chat lokal gagal dibaca', error); }
  }
  if (cached && loadSeq === CP.chatLoadSeq) {
    setActiveCopilotChat(cached.id);
    showCopilotScreen('chat');
    CP.after = cached.eventSeq || 0;
    CP.replayUntil = 0;
    CP.replayAssistantThroughSeq = 0;
    renderCopilotHistory(cached);
    renderCopilotChats();
    updateCopilotControls();
  }
  try {
    const path = '/copilot/chats/' + encodeURIComponent(id);
    const url = cached
      ? path + '?ifUpdatedAt=' + encodeURIComponent(cached.updatedAt || 0) +
        '&ifEventSeq=' + encodeURIComponent(cached.eventSeq || 0) +
        '&ifContentRevision=' + encodeURIComponent(cached.contentRevision || 0) +
        '&sinceContentSeq=' + encodeURIComponent(cached.contentSeq || 0) +
        '&sinceUpdatedAt=' + encodeURIComponent(cached.updatedAt || 0)
      : path;
    let chat = await api('GET', url);
    if (loadSeq !== CP.chatLoadSeq) return;
    if (chat.fullRequired) chat = await api('GET', path);
    else if (chat.delta && cached) chat = mergeCopilotChatDelta(cached, chat);
    const listedChat = CP.chats.find(item => item.id === chat.id);
    if (listedChat) {
      listedChat.running = !!chat.running;
      listedChat.stopping = !!chat.stopping;
    }
    if (chat.unchanged && cached) {
      setActiveCopilotChat(chat.id);
      showCopilotScreen('chat');
      CP.after = chat.running ? Math.max(0, chat.turnStartSeq - 1) : chat.eventSeq;
      CP.replayUntil = chat.running ? chat.eventSeq : 0;
      CP.replayAssistantThroughSeq = 0;
      updateCopilotControls();
      if (chat.running) await copilotPoll();
      return;
    }
    setActiveCopilotChat(chat.id);
    showCopilotScreen('chat');
    CP.after = chat.running ? Math.max(0, chat.turnStartSeq - 1) : chat.eventSeq;
    CP.replayUntil = chat.running ? chat.eventSeq : 0;
    CP.replayAssistantThroughSeq = chat.running ? (chat.replayAssistantThroughSeq || 0) : 0;
    renderCopilotHistory(chat);
    renderCopilotChats();
    updateCopilotControls();
    if (window.CopilotFileCache) {
      window.CopilotFileCache.putChat(chat)
        .catch(error => console.warn('[copilot] cache chat lokal gagal disimpan', error));
      void cacheCopilotChatImages(chat);
    }
    if (chat.running) await copilotPoll();
  } catch (e) {
    if (loadSeq === CP.chatLoadSeq && cached && !e.status) {
      CP.offline = true;
      $('#copilotAuthText').textContent = 'offline · menampilkan percakapan yang tersimpan di perangkat ini';
      updateCopilotControls();
    } else if (loadSeq === CP.chatLoadSeq && !options.quiet) {
      toast(e.message || 'Chat Copilot gagal dibuka', 'err');
    }
  }
}
function mergeCopilotChatDelta(cached, delta) {
  const keyed = items => new Map(items.map((item, index) => {
    const seq = Number.isSafeInteger(item.seq) ? item.seq : index + 1;
    return [seq, Number.isSafeInteger(item.seq) ? item : { ...item, seq }];
  }));
  const messages = keyed(cached.messages || []);
  const activities = keyed(cached.activities || []);
  (delta.messages || []).forEach(message => messages.set(message.seq, message));
  (delta.activities || []).forEach(activity => activities.set(activity.seq, activity));
  const merged = {
    ...cached,
    ...delta,
    delta: false,
    messages: [...messages.values()].sort((a, b) => a.seq - b.seq),
    activities: [...activities.values()].sort((a, b) => a.seq - b.seq)
  };
  merged.uiMessages = window.projectCopilotChatMessages(merged.messages, merged.activities);
  return merged;
}
async function loadCopilot() {
  if (CP.loading) return;
  CP.loading = true;
  try {
    const status = await api('GET', '/copilot/status');
    CP.offline = false;
    CP.authenticated = !!status.authenticated;
    CP.scope = status.scope;
    CP.accounts = Array.isArray(status.accounts) ? status.accounts : [];
    CP.activeAccountId = status.activeAccountId || CP.accounts.find(account => account.active)?.id || null;
    CP.maxAccounts = Number.isInteger(status.maxAccounts) ? status.maxAccounts : 10;
    $('#copilotAuthText').textContent = CP.authenticated
      ? 'Login Copilot aktif · ' + (status.login || 'akun terpilih') +
        (status.authType ? ' • ' + status.authType : '')
      : 'Login Copilot diperlukan untuk menautkan akun ke aplikasi.';
    $('#copilotAuth').classList.toggle('warning', !CP.authenticated);
    if (status.loginFlow && status.loginFlow.id) {
      if (CP.loginJobId !== status.loginFlow.id) {
        CP.loginAfter = 0;
        CP.loginOutput = '';
      }
      CP.loginJobId = status.loginFlow.id;
      CP.loginAccountId = status.loginFlow.accountId || CP.activeAccountId;
      CP.loginCanceling = status.loginFlow.cancelling === true;
      $('#copilotLoginFlow').classList.remove('hidden');
      if (!CP.loginPollTimer) CP.loginPollTimer = setInterval(pollCopilotLogin, 700);
    } else if (CP.authenticated) {
      stopCopilotLoginPolling();
      CP.loginJobId = null;
      CP.loginAccountId = null;
      CP.loginCanceling = false;
      CP.loginOutput = '';
      $('#copilotLoginFlow').classList.add('hidden');
    } else {
      $('#copilotLoginFlow').classList.add('hidden');
    }
    renderCopilotAccounts();
    const remainingDeletions = new Set(await syncPendingCopilotChatDeletions());
    const [data, settingsResult] = await Promise.all([
      api('GET', '/copilot/chats'),
      api('GET', '/copilot/settings').catch(() => null)
    ]);
    CP.chats = (data.chats || []).filter(chat => !remainingDeletions.has(chat.id));
    if (settingsResult && settingsResult.settings) CP.settings = settingsResult.settings;
    CP.loaded = true;
    if (CP.active && !CP.chats.some(c => c.id === CP.active)) setActiveCopilotChat(null);
    if (!CP.active && CP.chats.length) setActiveCopilotChat(CP.chats[0].id);
    renderCopilotChats();
    updateCopilotControls();
    if (CP.autoOpenLastChat && CP.active) await loadCopilotChat(CP.active);
    else showCopilotScreen('home');
  } catch (e) {
    if (!e.status && window.CopilotFileCache) {
      try {
        const [cachedChats, pendingDeletions] = await Promise.all([
          window.CopilotFileCache.listChats(),
          window.CopilotFileCache.pendingChatDeletions()
        ]);
        const pendingIds = new Set(pendingDeletions.map(item => item.id));
        CP.offline = true;
        CP.chats = cachedChats.filter(chat => !pendingIds.has(chat.id)).map(chat => {
          const lastMessage = [...(chat.messages || [])].reverse()
            .find(message => message.role === 'user' || message.role === 'assistant');
          return {
            id: chat.id,
            title: chat.title || 'Chat baru',
            updatedAt: chat.updatedAt || chat.cachedAt,
            lastMessageAt: lastMessage && lastMessage.at,
            preview: lastMessage && typeof lastMessage.content === 'string'
              ? lastMessage.content.replace(/\s+/g, ' ').slice(0, 180)
              : '',
            running: false
          };
        }).sort((a, b) => b.updatedAt - a.updatedAt);
        CP.loaded = true;
        CP.authenticated = false;
        $('#copilotAuthText').textContent = 'offline · menampilkan percakapan yang tersimpan di perangkat ini';
        $('#copilotAuth').classList.add('warning');
        if (!CP.active || !CP.chats.some(chat => chat.id === CP.active)) {
          setActiveCopilotChat(CP.chats[0]?.id || null);
        }
        renderCopilotChats();
        updateCopilotControls();
        if (CP.autoOpenLastChat && CP.active) await loadCopilotChat(CP.active, { quiet: true });
        else showCopilotScreen('home');
        return;
      } catch (cacheError) {
        console.warn('[copilot] daftar chat lokal gagal dibaca', cacheError);
      }
    }
    $('#copilotAuthText').textContent = e.message || 'Tidak dapat memeriksa login Copilot.';
    $('#copilotAuth').classList.add('warning');
  } finally {
    CP.loading = false;
    updateCopilotControls();
  }
}
function renderCopilotAccounts() {
  const select = $('#copilotAccountSelect');
  if (!select) return;
  select.replaceChildren();
  CP.accounts.forEach(account => {
    const status = account.authenticated
      ? (account.login ? ' · ' + account.login : ' · siap')
      : ' · belum login';
    select.append(new Option((account.name || 'Akun Copilot') + status, account.id));
  });
  if (CP.activeAccountId) select.value = CP.activeAccountId;
  const selected = CP.accounts.find(account => account.id === select.value);
  const loginRunningForSelected = !!CP.loginJobId && CP.loginAccountId === selected?.id;
  select.disabled = CP.accountBusy || CP.accounts.length < 2;
  $('#copilotAddAccount').disabled = CP.accountBusy || !!CP.loginJobId ||
    CP.accounts.length >= CP.maxAccounts;
  $('#copilotRemoveAccount').disabled = CP.accountBusy || !selected ||
    selected.id === 'primary' || loginRunningForSelected || (selected.chatCount || 0) > 0;
  $('#copilotAccountHint').textContent = CP.accounts.length >= CP.maxAccounts
    ? 'Batas 10 akun tercapai. Akun tidak berganti otomatis saat terkena limit.'
    : selected && selected.chatCount
      ? 'Hapus chat milik akun ini dulu sebelum menghapus akunnya.'
    : loginRunningForSelected
      ? 'Batalkan login akun ini sebelum menghapusnya.'
    : selected && selected.id === CP.activeAccountId && selected.id !== 'primary'
      ? 'Menghapus akun aktif akan otomatis memindahkan aplikasi ke akun utama.'
    : 'Akun tidak berganti otomatis saat terkena limit.';
  const cancelButton = $('#copilotLoginCancel');
  cancelButton.disabled = CP.loginCanceling;
  cancelButton.textContent = CP.loginCanceling ? 'Membatalkan…' : 'Batalkan login';
  cancelButton.classList.toggle('hidden', !CP.loginJobId);
}
async function switchCopilotAccount() {
  const select = $('#copilotAccountSelect');
  const accountId = select.value;
  if (!accountId || accountId === CP.activeAccountId || CP.accountBusy) return;
  const confirmed = await confirmD(
    'Ganti akun Copilot?',
    'Sesi chat yang sedang berjalan harus selesai dulu. Sesi yang tidak aktif akan disambungkan ulang saat dibutuhkan.',
    'Ganti akun',
    true
  );
  if (!confirmed) {
    renderCopilotAccounts();
    return;
  }
  CP.accountBusy = true;
  renderCopilotAccounts();
  try {
    const result = await api('PUT', '/copilot/accounts/active', { accountId });
    CP.activeAccountId = result.activeAccountId;
    CP.authenticated = !!result.authenticated;
    CP.accounts = result.accounts || CP.accounts;
    await loadCopilot();
    toast('Akun Copilot diganti');
  } catch (error) {
    toast(error.message || 'Akun Copilot gagal diganti', 'err');
  } finally {
    CP.accountBusy = false;
    renderCopilotAccounts();
  }
}
async function addCopilotAccount() {
  if (CP.accountBusy || CP.loginJobId || CP.accounts.length >= CP.maxAccounts) return;
  const defaultName = 'Akun ' + (CP.accounts.length + 1);
  const name = window.prompt('Nama akun GitHub Copilot', defaultName);
  if (name === null) return;
  const confirmed = await confirmD(
    'Simpan token Copilot?',
    'Token akun akan disimpan sebagai plaintext di home akun terpisah ~/.copilot-agents/accounts/<id>/. Cara ini tidak memakai system keychain/keyring atau membutuhkan D-Bus; folder hanya bisa diakses user yang menjalankan aplikasi.',
    'Setuju & tambah akun',
    true
  );
  if (!confirmed) return;
  CP.accountBusy = true;
  renderCopilotAccounts();
  try {
    const result = await api('POST', '/copilot/accounts', { name, allowPlaintext: true });
    CP.loginJobId = result.id;
    CP.loginAccountId = result.account.id;
    CP.loginAfter = 0;
    CP.loginOutput = 'Menunggu kode verifikasi dari GitHub…\n';
    $('#copilotLoginFlow').classList.remove('hidden');
    showCopilotLoginOutput();
    stopCopilotLoginPolling();
    CP.loginPollTimer = setInterval(pollCopilotLogin, 700);
    await pollCopilotLogin();
    await loadCopilot();
  } catch (error) {
    toast(error.message || 'Akun Copilot gagal ditambahkan', 'err');
  } finally {
    CP.accountBusy = false;
    renderCopilotAccounts();
  }
}
async function removeCopilotAccount() {
  const account = CP.accounts.find(item => item.id === $('#copilotAccountSelect').value);
  if (!account || CP.accountBusy || account.id === 'primary' || (account.chatCount || 0) > 0 ||
      (CP.loginJobId && CP.loginAccountId === account.id)) return;
  const confirmed = await confirmD(
    'Hapus akun Copilot?',
    'Data login akun ini akan dihapus dari ~/.copilot-agents/accounts/. Jika akun ini aktif, aplikasi akan pindah ke akun utama. Chat tetap disimpan.',
    'Hapus akun',
    false
  );
  if (!confirmed) return;
  CP.accountBusy = true;
  renderCopilotAccounts();
  try {
    const result = await api('DELETE', '/copilot/accounts/' + encodeURIComponent(account.id));
    CP.accounts = CP.accounts.filter(item => item.id !== account.id);
    if (result.activeAccountId) CP.activeAccountId = result.activeAccountId;
    await loadCopilot();
    renderCopilotAccounts();
    toast('Akun Copilot dihapus');
  } catch (error) {
    toast(error.message || 'Akun Copilot gagal dihapus', 'err');
  } finally {
    CP.accountBusy = false;
    renderCopilotAccounts();
  }
}
function stopCopilotLoginPolling() {
  if (CP.loginPollTimer) clearInterval(CP.loginPollTimer);
  CP.loginPollTimer = null;
}
function showCopilotLoginOutput() {
  const clean = CP.loginOutput.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '\n');
  $('#copilotLoginOutput').textContent = clean;
  const url = clean.match(/https:\/\/github\.com\/login\/device(?:\?[^\s]*)?/i);
  const link = $('#copilotLoginUrl');
  if (url) {
    link.href = url[0].replace(/[.,;]+$/, '');
    link.classList.remove('hidden');
  } else link.classList.add('hidden');
  const code = clean.match(/\b[A-Z0-9]{4,8}-[A-Z0-9]{4,8}\b/i);
  $('#copilotLoginCode').textContent = code ? code[0] : '';
  $('#copilotLoginCopy').classList.toggle('hidden', !code);
}
async function startCopilotLogin() {
  if (CP.loginStarting || CP.authenticated) return;
  CP.loginStarting = true;
  updateCopilotControls();
  try {
    const allowPlaintext = await confirmD(
      'Simpan token Copilot?',
      'Token login akun aktif akan disimpan sebagai plaintext di home akun tersebut. Cara ini tidak memakai system keychain/keyring atau membutuhkan D-Bus; folder hanya bisa diakses user yang menjalankan aplikasi.',
      'Setuju & lanjutkan',
      true
    );
    if (!allowPlaintext) return;
    const result = await api('POST', '/copilot/login', { allowPlaintext: true });
    if (result.authenticated) {
      await loadCopilot();
      return;
    }
    CP.loginJobId = result.id;
    CP.loginAccountId = CP.activeAccountId;
    CP.loginAfter = 0;
    CP.loginOutput = 'Menunggu kode verifikasi dari GitHub…\n';
    $('#copilotLoginFlow').classList.remove('hidden');
    showCopilotLoginOutput();
    stopCopilotLoginPolling();
    CP.loginPollTimer = setInterval(pollCopilotLogin, 700);
    await pollCopilotLogin();
  } catch (e) {
    $('#copilotAuthText').textContent = e.message || 'Tidak dapat memulai login Copilot.';
    toast(e.message || 'Login Copilot gagal dimulai', 'err');
  } finally {
    CP.loginStarting = false;
    updateCopilotControls();
  }
}
async function pollCopilotLogin() {
  if (CP.loginPolling || !CP.loginJobId) return;
  CP.loginPolling = true;
  const id = CP.loginJobId;
  try {
    const result = await api('GET', '/copilot/login/' + encodeURIComponent(id) + '?after=' + CP.loginAfter);
    if (CP.loginJobId !== id) return;
    CP.loginOutput += result.output || '';
    CP.loginAfter = result.next;
    showCopilotLoginOutput();
    if (result.authenticated) {
      const completedAccountId = CP.loginAccountId;
      stopCopilotLoginPolling();
      CP.loginJobId = null;
      CP.loginAccountId = null;
      CP.loginCanceling = false;
      await loadCopilot();
      if (completedAccountId && completedAccountId !== CP.activeAccountId) {
        toast('Akun Copilot berhasil ditambahkan. Pilih akun untuk menggunakannya.');
      }
    } else if (result.done) {
      stopCopilotLoginPolling();
      CP.loginJobId = null;
      CP.loginAccountId = null;
      CP.loginCanceling = false;
      if (result.cancelled) {
        $('#copilotLoginFlow').classList.add('hidden');
        $('#copilotAuthText').textContent = 'Login dibatalkan.';
        await loadCopilot();
        toast('Login Copilot dibatalkan');
      } else {
        $('#copilotAuthText').textContent = result.error || 'Login belum berhasil. Coba mulai login lagi.';
        $('#copilotLogin').classList.remove('hidden');
        $('#copilotLogin').disabled = false;
      }
    }
  } catch (e) {
    if (e.status === 404) {
      stopCopilotLoginPolling();
      CP.loginJobId = null;
      CP.loginAccountId = null;
      CP.loginCanceling = false;
      $('#copilotLoginFlow').classList.add('hidden');
      await loadCopilot();
    }
    $('#copilotAuthText').textContent = e.message || 'Koneksi login Copilot terputus.';
  } finally {
    CP.loginPolling = false;
    renderCopilotAccounts();
    updateCopilotControls();
  }
}
async function cancelCopilotLogin() {
  if (!CP.loginJobId || CP.loginCanceling) return;
  const jobId = CP.loginJobId;
  CP.loginCanceling = true;
  renderCopilotAccounts();
  try {
    await api('DELETE', '/copilot/login/' + encodeURIComponent(jobId));
    CP.loginOutput += '\nPembatalan login diminta…\n';
    showCopilotLoginOutput();
    await pollCopilotLogin();
  } catch (error) {
    CP.loginCanceling = false;
    toast(error.message || 'Login Copilot gagal dibatalkan', 'err');
  } finally {
    renderCopilotAccounts();
    updateCopilotControls();
  }
}
async function refreshCopilotChatCache(id) {
  if (!window.CopilotFileCache) return;
  const cached = await window.CopilotFileCache.getChat(id);
  const path = '/copilot/chats/' + encodeURIComponent(id);
  const url = cached
    ? path + '?ifUpdatedAt=' + encodeURIComponent(cached.updatedAt || 0) +
      '&ifEventSeq=' + encodeURIComponent(cached.eventSeq || 0) +
      '&ifContentRevision=' + encodeURIComponent(cached.contentRevision || 0) +
      '&sinceContentSeq=' + encodeURIComponent(cached.contentSeq || 0) +
      '&sinceUpdatedAt=' + encodeURIComponent(cached.updatedAt || 0)
    : path;
  let chat = await api('GET', url);
  if (chat.unchanged) return;
  if (chat.fullRequired) chat = await api('GET', path);
  else if (chat.delta && cached) chat = mergeCopilotChatDelta(cached, chat);
  await window.CopilotFileCache.putChat(chat);
  void cacheCopilotChatImages(chat);
}
async function copilotPoll() {
  if (CP.polling || S.view !== 'copilot' || CP.screen !== 'chat' || !CP.active ||
      CP.active === CP.draftChatId) return;
  CP.polling = true;
  const id = CP.active;
  try {
    const result = await api('GET', '/copilot/chats/' + encodeURIComponent(id) + '/events?after=' + CP.after);
    if (id !== CP.active) return;
    (result.events || []).forEach(event => handleCopilotEvent(event));
    CP.after = result.next;
    const chat = CP.chats.find(c => c.id === id);
    if (chat) {
      chat.running = !!result.running;
      chat.stopping = !!result.stopping;
    }
    updateCopilotControls();
    if (!result.running && (result.events || []).some(e => e.type === 'turn_end')) {
      const data = await api('GET', '/copilot/chats');
      CP.chats = data.chats || [];
      renderCopilotChats();
      updateCopilotControls();
      refreshCopilotChatCache(id)
        .catch(error => console.warn('[copilot] cache chat lokal gagal disinkronkan', error));
    }
  } catch (e) {
    if (e.status !== 404) $('#copilotAuthText').textContent = e.message || 'Koneksi Copilot terputus.';
  } finally {
    CP.polling = false;
  }
}
function separateCopilotAssistantParts() {
  CP.assistantText = '';
  CP.assistantSegment = null;
  CP.workDrawer = null;
  CP.workList = null;
}
function handleCopilotEvent(event) {
  const data = event.data || {};
  CP.currentEventSeq = Number.isSafeInteger(event.seq) ? event.seq : 0;
  if (event.seq <= CP.replayAssistantThroughSeq &&
      ['turn_start', 'assistant_delta', 'assistant_final'].includes(event.type)) return;
  if ((event.type === 'tool_start' || event.type === 'tool_complete') && data.name === 'set_title') return;
  if (event.type === 'turn_start') {
    if (CP.assistantNode && CP.assistantNode.classList.contains('copilot-typing')) clearCopilotTyping();
    CP.assistantNode = null;
    ensureCopilotDateSeparator(event.at || Date.now());
    CP.workDrawer = null;
    CP.workList = null;
    CP.commandStates.clear();
    CP.assistantText = '';
    CP.assistantRawText = '';
    CP.assistantSegment = null;
    copilotTyping();
    if (data.turnId) CP.assistantNode.closest('.copilot-message').dataset.turnId = data.turnId;
  } else if (event.type === 'title_updated') {
    const chat = CP.chats.find(item => item.id === CP.active);
    if (chat && typeof data.title === 'string') chat.title = data.title;
    updateCopilotControls();
    renderCopilotChats();
  } else if (event.type === 'assistant_delta') {
    if (data.messageId && CP.assistantMessageIds.has(data.messageId)) return;
    if (!CP.assistantNode) CP.assistantNode = copilotMessage('assistant', '', event.at || Date.now());
    if (data.turnId) CP.assistantNode.closest('.copilot-message').dataset.turnId = data.turnId;
    const segment = ensureCopilotAssistantSegment();
    CP.assistantText += data.text || '';
    CP.assistantRawText += data.text || '';
    renderCopilotAssistantResponse(segment, CP.assistantText);
    orderCopilotVisualizationsAfterIntro(CP.assistantNode);
    const row = CP.assistantNode.closest('.copilot-message');
    if (row) {
      row.dataset.rawText = CP.assistantRawText;
      updateCopilotMessageActions(row);
    }
    copilotScroll();
  } else if (event.type === 'assistant_final') {
    if (data.messageId && CP.assistantMessageIds.has(data.messageId)) return;
    if (!CP.assistantNode) CP.assistantNode = copilotMessage('assistant', '', event.at || Date.now());
    if (data.turnId) CP.assistantNode.closest('.copilot-message').dataset.turnId = data.turnId;
    if (typeof data.content === 'string' && data.content) {
      if (CP.assistantText && CP.assistantRawText.endsWith(CP.assistantText)) {
        CP.assistantRawText = CP.assistantRawText.slice(0, -CP.assistantText.length) + data.content;
      } else if (!CP.assistantRawText.endsWith(data.content)) {
        CP.assistantRawText += data.content;
      }
      CP.assistantText = data.content;
    }
    if (CP.assistantText) {
      const segment = ensureCopilotAssistantSegment();
      renderCopilotAssistantResponse(segment, CP.assistantText, !data.continued);
      orderCopilotVisualizationsAfterIntro(CP.assistantNode);
      const row = CP.assistantNode.closest('.copilot-message');
      if (row) {
        row.dataset.rawText = CP.assistantRawText;
        updateCopilotMessageActions(row);
      }
    }
    if (data.continued) {
      CP.assistantText = '';
      CP.assistantSegment = null;
    } else {
      CP.assistantNode = null;
      CP.assistantSegment = null;
      CP.assistantText = '';
    }
    if (data.messageId) CP.assistantMessageIds.add(data.messageId);
  } else if (event.type === 'assistant_interrupted') {
    if (CP.assistantNode && CP.assistantNode.classList.contains('copilot-typing')) clearCopilotTyping();
    let row = CP.assistantNode && CP.assistantNode.closest('.copilot-message');
    if (!row && data.turnId) {
      row = [...$('#copilotMessages').querySelectorAll('.copilot-message.assistant')]
        .reverse().find(item => item.dataset.turnId === data.turnId);
    }
    if (!row) {
      const body = copilotMessage('assistant', '', data.at || Date.now());
      row = body.closest('.copilot-message');
    }
    if (data.turnId) row.dataset.turnId = data.turnId;
    if (CP.assistantSegment && CP.assistantText) {
      renderCopilotAssistantResponse(CP.assistantSegment, CP.assistantText);
    } else if (typeof data.content === 'string' && data.content && !row.dataset.rawText) {
      const body = $('.copilot-message-body', row);
      appendCopilotMarkdown(body, data.content, CP.currentEventSeq);
      CP.assistantRawText = data.content;
    }
    row.dataset.rawText = CP.assistantRawText || row.dataset.rawText || '';
    markCopilotMessageInterrupted(row);
    CP.assistantNode = null;
    CP.assistantText = '';
    CP.assistantRawText = '';
    CP.assistantSegment = null;
    copilotScroll();
  } else if (event.type === 'visualization') {
    if (data.id && CP.visualizations.has(data.id)) return;
    if (data.id) CP.visualizations.add(data.id);
    if (!CP.assistantNode) CP.assistantNode = copilotMessage('assistant', '', event.at || Date.now());
    if (CP.assistantNode.classList.contains('copilot-typing')) {
      CP.assistantNode.classList.remove('copilot-typing');
      CP.assistantNode.replaceChildren();
    }
    CP.workDrawer = null;
    CP.workList = null;
    const pending = data.id && CP.activities.get(data.id);
    const visualization = copilotVisualizationNode(data.spec, data.id);
    if (pending && pending.classList.contains('copilot-visualization-building')) {
      visualization.dataset.partSeq = pending.dataset.partSeq;
      pending.replaceWith(visualization);
      CP.activities.delete(data.id);
    } else {
      insertCopilotAssistantPart(CP.assistantNode, visualization, CP.currentEventSeq);
    }
    orderCopilotVisualizationsAfterIntro(CP.assistantNode);
    CP.assistantSegment = null;
    CP.assistantText = '';
    copilotScroll();
  } else if (event.type === 'visualization_quiz_result') {
    const card = [...$('#copilotMessages').querySelectorAll('.copilot-visualization')]
      .find(element => element.dataset.visualizationId === data.visualizationId);
    if (card) updateCopilotQuizResult(card, data.result || {});
  } else if (event.type === 'visualization_interaction_result') {
    const card = [...$('#copilotMessages').querySelectorAll('.copilot-visualization')]
      .find(element => element.dataset.visualizationId === data.visualizationId);
    if (card) updateCopilotInteractionResult(card, data.result || {});
  } else if (event.type === 'tool_start') {
    separateCopilotAssistantParts();
    if (data.name === 'render_visualization') {
      if (!CP.assistantNode) CP.assistantNode = copilotMessage('assistant', '', event.at || Date.now());
      if (CP.assistantNode.classList.contains('copilot-typing')) {
        CP.assistantNode.classList.remove('copilot-typing');
        CP.assistantNode.replaceChildren();
      }
      const building = h('div', 'copilot-visualization-building');
      building.setAttribute('role', 'status');
      building.append(h('span', 'ms', 'auto_awesome'), h('span', null, 'Menyusun visualisasi…'));
      insertCopilotAssistantPart(CP.assistantNode, building, CP.currentEventSeq);
      if (data.id) CP.activities.set(data.id, building);
      copilotScroll();
      return;
    } else if (data.name === 'run_command' || data.name === 'run_safe_command') {
      return;
    } else {
      const state = data.name === 'find_mcp_tools'
        ? 'Mencari tool MCP'
        : 'Berjalan';
      const node = copilotActivity(data.id, state);
      const args = data.args && typeof data.args === 'object' && !Array.isArray(data.args)
        ? data.args
        : {};
      copilotActivityText(node).textContent = JSON.stringify(args, null, 2);
      $('.copilot-tool-args-label', node).classList.toggle('hidden', !Object.keys(args).length);
      const toolLabel = data.toolName || data.name || 'MCP tool';
      $('.copilot-command-inline', node).textContent = data.serverName
        ? toolLabel + ' · ' + data.serverName
        : toolLabel;
      $('.copilot-command-meta', node).textContent = data.serverName ? 'Konektor MCP: ' + data.serverName : '';
    }
  } else if (event.type === 'tool_complete') {
    if (data.name === 'render_visualization') {
      const pending = data.id && CP.activities.get(data.id);
      if (pending && pending.classList.contains('copilot-visualization-building')) {
        pending.classList.add('failed');
        pending.replaceChildren(h('span', null, data.error || 'Visualisasi gagal dibuat.'));
        CP.activities.delete(data.id);
      }
      return;
    }
    if (data.name === 'run_command' || data.name === 'run_safe_command') return;
    const node = CP.activities.get(data.id) || copilotActivity(data.id);
    if (node.classList.contains('copilot-tool-drawer')) {
      node.classList.toggle('failed', !data.success);
      node.open = !data.success;
      $('.copilot-command-state', node).textContent = data.success ? 'Selesai' : 'Gagal';
      if (!$('.copilot-command-inline', node).textContent) {
        $('.copilot-command-inline', node).textContent = data.toolName || data.name || 'Tool';
      }
      renderCopilotToolResult(node, data.result,
        data.error || (!data.success ? 'tool gagal tanpa detail error dari Copilot SDK.' : ''), data.name);
    } else if (node.classList.contains('copilot-command-drawer')) {
      if (!data.success) node.classList.add('failed');
      if (data.error) appendCopilotCommandOutput(node, '\n' + data.error);
    }
  } else if (event.type === 'open_file') {
    separateCopilotAssistantParts();
    const node = copilotActivity(data.id, 'File siap dibuka di editor');
    node.open = true;
    $('.copilot-command-inline', node).textContent = 'File';
    copilotActivityText(node).textContent = data.path || '';
    const actions = h('div', 'copilot-approval-actions');
    const button = h('button', 'btn', 'Buka di editor');
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      try {
        const target = String(data.path || '');
        const slash = target.lastIndexOf('/');
        const directory = slash > 0 ? target.slice(0, slash) : '/';
        const name = target.slice(slash + 1);
        const chatId = CP.active;
        const listing = await api('GET', '/list?path=' + encodeURIComponent(directory));
        S.path = listing.path;
        S.scope = listing.scope;
        if (!(await openEditor(name, chatId))) button.disabled = false;
      } catch (e) {
        button.disabled = false;
        toast(e.message || 'File gagal dibuka di editor', 'err');
      }
    };
    actions.append(button);
    node.append(actions);
  } else if (event.type === 'command_start') {
    separateCopilotAssistantParts();
    const node = copilotCommandActivity(data.id, 'Berjalan', data.command || '', data.cwd || '');
    node.classList.remove('failed');
  } else if (event.type === 'command_output') {
    if (event.seq <= CP.replayUntil) return;
    const node = copilotCommandActivity(data.id, 'Berjalan');
    appendCopilotCommandOutput(node, data.text || '');
  } else if (event.type === 'command_end') {
    const label = data.error ? 'Gagal' : (data.signal ? 'Dihentikan' : (data.code === 0 ? 'Selesai' : 'Kode ' + data.code));
    const node = copilotCommandActivity(data.id, label);
    node.classList.toggle('failed', !!data.error || (data.code != null && data.code !== 0));
    if (data.error) appendCopilotCommandOutput(node, '\n' + data.error);
  } else if (event.type === 'approval_required' || event.type === 'mcp_approval_required') {
    separateCopilotAssistantParts();
    if (event.type === 'mcp_approval_required') {
      const node = copilotActivity(data.id, 'Menunggu persetujuan MCP');
      $('.copilot-command-inline', node).textContent =
        (data.toolName || 'MCP tool') + (data.serverName ? ' · ' + data.serverName : '');
      const args = data.args && typeof data.args === 'object' && !Array.isArray(data.args)
        ? data.args
        : {};
      copilotActivityText(node).textContent = JSON.stringify(args, null, 2);
      $('.copilot-tool-args-label', node).classList.toggle('hidden', !Object.keys(args).length);
      showMcpApproval(data, CP.active);
      return;
    }
    const isBrowser = data.kind === 'browser';
    const isCommand = !isBrowser;
    const node = isCommand
      ? copilotCommandActivity(data.id, 'Menunggu persetujuan', data.command || '', data.cwd || '')
      : copilotActivity(data.id, isBrowser ? 'Menunggu persetujuan browser' : 'Menunggu persetujuan command');
    if (isCommand || isBrowser) node.open = true;
    if (isBrowser) {
      $('.copilot-command-inline', node).textContent = 'Browser';
      copilotActivityText(node).textContent = (data.command || 'Aksi browser') + '\nURL: ' + (data.cwd || 'tidak tersedia');
    } else if (!isCommand) copilotActivityText(node).textContent = '$ ' + data.command + '\nDi: ' + data.cwd;
    const actions = h('div', 'copilot-approval-actions' + (isCommand ? ' copilot-command-actions' : ''));
    [['Izinkan sekali', true], ['Tolak', false]].forEach(([label, approve]) => {
      const button = h('button', approve ? 'btn' : 'btn secondary', label);
      button.type = 'button';
      button.onclick = async () => {
        button.disabled = true;
        try {
          await api('POST', '/copilot/chats/' + encodeURIComponent(CP.active) + '/approvals/' + encodeURIComponent(data.id), { approve });
          actions.replaceChildren(h('span', 'copilot-note', approve ? 'Disetujui' : 'Ditolak'));
        } catch (e) {
          button.disabled = false;
          toast(e.message || 'Persetujuan gagal', 'err');
        }
      };
      actions.append(button);
    });
    if (isCommand) {
      const oldActions = $('.copilot-command-actions', node);
      if (oldActions) oldActions.replaceWith(actions);
      else {
        const output = $('.copilot-command-output', node);
        $('.copilot-command-body', node).insertBefore(actions, output);
      }
    } else {
      const result = $('.copilot-tool-result', node);
      $('.copilot-command-body', node).insertBefore(actions, result);
    }
  } else if (event.type === 'approval_result') {
    if (CP.mcpApprovals.has(data.id)) {
      const entry = CP.mcpApprovals.get(data.id);
      const node = entry.node;
      if (node) {
        $('.copilot-command-state', node).textContent = data.approved ? 'Disetujui' : 'Ditolak';
        entry.actions.replaceChildren(h('span', 'copilot-note',
          (data.approved ? 'Disetujui' : 'Ditolak') + (data.reason ? ' · ' + data.reason : '')));
      }
      dismissMcpApproval(data.id);
      return;
    }
    const node = CP.activities.get(data.id);
    const actions = node && $('.copilot-approval-actions', node);
    if (node && node.classList.contains('copilot-command-drawer')) {
      $('.copilot-command-state', node).textContent = data.approved ? 'Disetujui' : 'Ditolak';
    } else if (node) {
      $('.copilot-command-state', node).textContent = data.approved ? 'Disetujui' : 'Ditolak';
    }
    if (actions) actions.replaceChildren(h('span', 'copilot-note', (data.approved ? 'Disetujui' : 'Ditolak') + (data.reason ? ' • ' + data.reason : '')));
  } else if (event.type === 'error' || event.type === 'storage_error') {
    clearCopilotTyping();
    copilotMessage('system', data.message || 'Terjadi kesalahan Copilot.');
  } else if (event.type === 'turn_end') {
    clearCopilotTyping();
    CP.assistantNode = null;
    CP.assistantText = '';
    CP.assistantRawText = '';
    CP.assistantSegment = null;
  }
}

function showMcpApproval(data, chatId) {
  if (!data || !data.id || CP.mcpApprovals.has(data.id)) return;
  const node = CP.activities.get(data.id) || copilotActivity(data.id, 'Menunggu persetujuan MCP');
  node.open = true;
  const body = $('.copilot-command-body', node);
  const approval = h('div', 'copilot-mcp-inline-approval');
  approval.append(h('strong', 'copilot-mcp-inline-title', 'Persetujuan MCP'));
  const target = h('div', 'copilot-mcp-approval-target');
  target.append(h('strong', null, data.serverName || 'MCP'), h('span', null, data.title || data.toolName || 'Tool'));
  const note = h('p', 'copilot-mcp-approval-note', data.readOnly
    ? 'Tool ini ditandai read-only oleh runtime. Opsi izin otomatis hanya berlaku untuk panggilan read-only tool ini; panggilan mutating atau unknown tetap meminta izin.'
    : 'Panggilan ini tidak ditandai read-only oleh runtime, jadi izin hanya berlaku sekali. Panggilan mutating atau unknown selalu perlu persetujuan.');
  const actions = h('div', 'copilot-mcp-approval-actions');
  const entry = { node, actions, done: false, chatId };
  const submit = async (approve, rememberReadOnly) => {
    if (entry.done) return;
    entry.done = true;
    actions.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      await api('POST', '/copilot/chats/' + encodeURIComponent(chatId) + '/approvals/' + encodeURIComponent(data.id), {
        approve,
        rememberReadOnly: !!rememberReadOnly
      });
      actions.replaceChildren(h('span', 'copilot-note', 'Keputusan dikirim; menunggu hasil tool…'));
    } catch (error) {
      entry.done = false;
      actions.querySelectorAll('button').forEach(button => { button.disabled = false; });
      toast(error.message || 'Persetujuan MCP gagal', 'err');
    }
  };
  [
    { label: 'Izinkan sekali', approve: true, remember: false, cls: 'copilot-mcp-approval-once' },
    ...(data.canRememberReadOnly ? [
      { label: 'Izinkan otomatis untuk read-only', approve: true, remember: true, cls: 'copilot-mcp-approval-always' }
    ] : []),
    { label: 'Tolak', approve: false, remember: false, cls: 'copilot-mcp-approval-reject' }
  ].forEach(action => {
    const button = h('button', action.cls, action.label);
    button.type = 'button';
    button.onclick = () => submit(action.approve, action.remember);
    actions.append(button);
  });
  approval.append(target, note, actions);
  body.insertBefore(approval, $('.copilot-tool-result', node));
  CP.mcpApprovals.set(data.id, entry);
}

function dismissMcpApproval(id) {
  const entry = CP.mcpApprovals.get(id);
  if (!entry) return;
  entry.done = true;
  CP.mcpApprovals.delete(id);
}
