function updateCopilotControls() {
  const chat = CP.chats.find(x => x.id === CP.active);
  const isDraft = CP.active && CP.active === CP.draftChatId;
  $('#copilotTitle').textContent = chat ? chat.title || 'Chat baru' : isDraft ? 'Chat baru' : 'Pilih atau buat chat';
  const chatOpen = CP.screen === 'chat' && (!!chat || isDraft);
  const isRunning = !!chat?.running;
  const isStopping = !!chat?.stopping || CP.stoppingChatId === CP.active;
  const send = $('#copilotSend');
  $('#copilotDelete').disabled = !chatOpen || CP.busy || CP.uploadingFiles || !!chat?.running;
  $('#copilotInput').disabled = CP.offline || !chatOpen || !CP.authenticated || CP.busy || !!chat?.running;
  send.classList.toggle('stopping', isRunning);
  send.title = isRunning ? (isStopping ? 'Menghentikan respons…' : 'Hentikan respons') : 'Kirim';
  send.setAttribute('aria-label', send.title);
  $('.ms', send).textContent = isRunning ? 'stop_circle' : 'send';
  send.disabled = isRunning
    ? CP.offline || !chatOpen || !CP.authenticated || isStopping
    : $('#copilotInput').disabled || CP.uploadingFiles;
  $('#copilotPlus').disabled = CP.offline || !chatOpen || !CP.authenticated || CP.loading || CP.busy ||
    CP.uploadingFiles || !!chat?.running;
  $('#copilotNew').disabled = CP.offline || !CP.authenticated || CP.busy || CP.uploadingFiles || !!CP.loading;
  $('#copilotHomeNewChat').disabled = CP.offline || !CP.authenticated || CP.busy || CP.uploadingFiles || !!CP.loading;
  $('#copilotLogin').disabled = CP.offline || !!CP.loading || CP.loginStarting || !!CP.loginJobId;
  $('#copilotLogin').classList.toggle('hidden', CP.authenticated);
  const allowAll = CP.settings && CP.settings.approvalMode === 'allowAll';
  const scopeText = CP.scope ? 'Scope ' + CP.scope : '';
  $('#copilotScope').textContent = allowAll
    ? (scopeText ? scopeText + ' · semua tool' : 'semua tool aktif')
    : scopeText;
  $('#copilotScope').classList.toggle('full', CP.scope === '/' || allowAll);
  $('#copilotScope').title = allowAll
    ? 'Mode izinkan semua tool aktif: shell dan MCP jalan tanpa konfirmasi'
    : (CP.scope ? 'Scope filesystem: ' + CP.scope : '');
  const statusText = CP.offline ? 'Offline · hanya baca'
    : CP.authenticated ? 'Copilot terhubung' : 'Login diperlukan';
  $('#copilotTopStatus').textContent = statusText;
  $('#copilotSidebarStatus').textContent = statusText;
  $('#copilotDashboardScope').textContent = CP.scope || '—';
  $('#copilotMessages').querySelectorAll('.copilot-approval-actions button').forEach(button => {
    button.disabled = CP.offline;
  });
  $('#copilotMessages').querySelectorAll(
    '.copilot-visualization button, .copilot-mcp-inline-approval button'
  ).forEach(button => { button.disabled = CP.offline; });
}
function formatCopilotBytes(value) {
  if (!Number.isFinite(value) || value <= 0) return '0 b';
  const units = ['b', 'kb', 'mb', 'gb', 'tb'];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit++;
  }
  return amount.toFixed(unit === 0 || amount >= 10 ? 0 : 1) + ' ' + units[unit];
}
async function updateCopilotStorage(content) {
  content.replaceChildren(h('div', 'copilot-settings-loading', 'Menghitung pemakaian storage…'));
  let estimate = null;
  let local = null;
  let server = null;
  const errors = [];
  try {
    if (navigator.storage && navigator.storage.estimate) estimate = await navigator.storage.estimate();
  } catch (error) { errors.push(error.message || 'estimasi storage browser gagal'); }
  try {
    if (window.CopilotFileCache) local = await window.CopilotFileCache.usage();
  } catch (error) { errors.push(error.message || 'cache lokal gagal dibaca'); }
  if (!CP.offline) {
    try { server = await api('GET', '/copilot/storage'); }
    catch (error) { errors.push(error.message || 'ukuran server gagal dibaca'); }
  }
  const imageBytes = new Map((local?.images || []).map(image => [image.id, image.bytes]));
  const localChats = new Map((local?.chats || []).map(chat => [chat.id, {
    title: chat.title || 'Chat',
    bytes: chat.bytes + chat.imageIds.reduce((total, id) => total + (imageBytes.get(id) || 0), 0)
  }]));
  const serverChats = new Map((server?.chats || []).map(chat => [chat.id, chat]));
  const allIds = new Set([...localChats.keys(), ...serverChats.keys()]);
  const rows = [...allIds].map(id => ({
    title: serverChats.get(id)?.title || localChats.get(id)?.title || 'Chat',
    localBytes: localChats.get(id)?.bytes || 0,
    serverBytes: serverChats.get(id)?.bytes || 0
  })).sort((a, b) => a.title.localeCompare(b.title, 'id'));
  const summary = h('div', 'copilot-storage-summary');
  summary.append(
    h('div', 'copilot-storage-total', 'lokal · ' +
      formatCopilotBytes(estimate?.usage ?? ((local?.imageBytes || 0) +
        (local?.chats || []).reduce((total, chat) => total + chat.bytes, 0)))),
    h('div', 'copilot-storage-total', 'server · ' +
      (server ? formatCopilotBytes(server.server.totalBytes) : 'perlu koneksi'))
  );
  const list = h('div', 'copilot-storage-chat-list');
  rows.forEach(row => {
    const item = h('div', 'copilot-storage-chat');
    item.append(
      h('strong', null, row.title),
      h('span', null, 'lokal · ' + formatCopilotBytes(row.localBytes)),
      h('span', null, 'server · ' + (server ? formatCopilotBytes(row.serverBytes) : '—'))
    );
    list.append(item);
  });
  content.replaceChildren(summary, list);
  if (errors.length) content.append(h('small', 'copilot-settings-hint', errors.join(' · ')));
}
function copilotStorageSection() {
  const section = h('section', 'copilot-settings-section');
  section.append(h('h2', 'copilot-settings-section-title', 'Penyimpanan'));
  section.append(h('p', 'copilot-settings-hint',
    'Lokal mencakup data origin web di browser; server mencakup database chat dan file chat.'));
  const content = h('div', 'copilot-storage-content');
  section.append(content);
  void updateCopilotStorage(content);
  return section;
}
async function openCopilotSettings() {
  showCopilotScreen('settings');
  const content = $('#copilotSettingsContent');
  if (CP.offline) {
    content.replaceChildren(copilotStorageSection());
    return;
  }
  content.replaceChildren(h('div', 'copilot-settings-loading', 'Memuat pengaturan…'));
  try {
    const result = await api('GET', '/copilot/settings');
    const settings = result.settings;
    const form = h('div', 'copilot-settings-form');
    const toggleField = (title, description, checked) => {
      const field = h('label', 'copilot-setting-toggle');
      const copy = h('span', 'copilot-setting-toggle-copy');
      copy.append(h('strong', null, title), h('small', null, description));
      const input = h('input', 'copilot-setting-toggle-input');
      input.type = 'checkbox';
      input.checked = checked;
      field.append(copy, input);
      return { field, input };
    };
    const navigationSection = h('section', 'copilot-settings-section');
    navigationSection.append(h('h2', 'copilot-settings-section-title', 'Tampilan chat'));
    const autoOpen = toggleField(
      'Otomatis masuk obrolan terakhir',
      'Saat Copilot dibuka, langsung lanjutkan chat terakhir.',
      CP.autoOpenLastChat
    );
    navigationSection.append(autoOpen.field);
    const privacySection = h('section', 'copilot-settings-section');
    privacySection.append(h('h2', 'copilot-settings-section-title', 'Privasi · Beta'));
    const timeContext = toggleField(
      'Time Context',
      'Kirim tanggal, jam, menit, dan jeda percakapan ke AI. Hanya berlaku untuk chat baru. Tidak mencakup lokasi atau nama kota.',
      !!settings.timeContext
    );
    privacySection.append(timeContext.field);
    const behaviorSection = h('section', 'copilot-settings-section');
    behaviorSection.append(h('h2', 'copilot-settings-section-title', 'Perilaku Copilot'));
    const hint = h('div', 'copilot-settings-hint',
      'Auto read-only MCP hanya berlaku untuk tools yang diizinkan dan ditandai read-only oleh runtime. Command preset aktif memakai executable dan argumen tetap di dalam scope; run_command bebas dan operasi MCP mutating/unknown tetap meminta izin. Preset checks menjalankan kode tes repo, jadi aktifkan hanya untuk repo tepercaya.');
    const activeCommandProfiles = new Set(
      Array.isArray(settings.autoCommandProfiles) ? settings.autoCommandProfiles : ['inspection']
    );
    const autoInspection = toggleField(
      'Preset inspection',
      'Izinkan perintah inspeksi tetap, termasuk git status dan git diff --stat, tanpa konfirmasi.',
      activeCommandProfiles.has('inspection')
    );
    const autoChecks = toggleField(
      'Preset checks',
      'Izinkan node --test di direktori kerja yang dipilih, tanpa konfirmasi.',
      activeCommandProfiles.has('checks')
    );
    const selectField = (label, current, options) => {
      const field = h('label', 'copilot-setting-field');
      field.append(h('span', 'copilot-setting-label', label));
      const select = h('select', 'copilot-setting-select');
      options.forEach(([value, name]) => {
        const option = h('option', null, name);
        option.value = value;
        select.append(option);
      });
      select.value = current;
      field.append(select);
      return { field, select };
    };
    const language = selectField('Bahasa jawaban', settings.language, [
      ['auto', 'Ikuti bahasa chat'],
      ['id', 'Bahasa Indonesia'],
      ['en', 'English']
    ]);
    const verbosity = selectField('Panjang jawaban', settings.verbosity, [
      ['concise', 'Ringkas'],
      ['balanced', 'Seimbang'],
      ['detailed', 'Rinci']
    ]);
    const approvalMode = selectField('Mode persetujuan tool', settings.approvalMode || 'manual', [
      ['manual', 'Manual · selalu minta izin'],
      ['readOnly', 'Otomatis baca saja · tool yang diizinkan'],
      ['allowAll', 'Izinkan semua tool · tanpa konfirmasi (berisiko)']
    ]);
    const maxBrowserTabs = selectField(
      'Maksimum tab browser',
      String(settings.maxBrowserTabs || 2),
      Array.from({ length: 8 }, (_, index) => {
        const value = String(index + 1);
        return [value, value + ' tab'];
      })
    );
    const customLabel = h('label', 'copilot-setting-field');
    customLabel.append(h('span', 'copilot-setting-label', 'Prompt tambahan (system prompt)'));
    const instructions = h('textarea', 'copilot-setting-instructions');
    instructions.rows = 8;
    instructions.maxLength = 12000;
    instructions.placeholder = 'Contoh: utamakan langkah praktis, gunakan Bahasa Indonesia, dan jelaskan perubahan file secara singkat.';
    instructions.value = settings.instructions || '';
    customLabel.append(instructions);
    const save = h('button', 'btn copilot-settings-save', 'Simpan pengaturan');
    save.type = 'button';
    behaviorSection.append(
      hint, language.field, verbosity.field, approvalMode.field, maxBrowserTabs.field,
      autoInspection.field, autoChecks.field, customLabel
    );
    form.append(navigationSection, privacySection, behaviorSection, copilotStorageSection(), save);
    content.replaceChildren(form);
    save.onclick = async () => {
      save.disabled = true;
      try {
        const nextMode = approvalMode.select.value;
        if (nextMode === 'allowAll' && (settings.approvalMode || 'manual') !== 'allowAll') {
          const ok = await confirmD(
            'Aktifkan izinkan semua tool?',
            'Mode ini mengizinkan Copilot menjalankan perintah shell, menulis/menghapus file, dan memanggil semua tool MCP tanpa meminta izin lagi. Risiko tinggi. Hanya aktifkan jika kamu memahami risikonya.',
            'Ya, aktifkan',
            true
          );
          if (!ok) {
            approvalMode.select.value = settings.approvalMode || 'manual';
            save.disabled = false;
            return;
          }
        }
        const updated = await api('PUT', '/copilot/settings', {
          language: language.select.value,
          verbosity: verbosity.select.value,
          instructions: instructions.value,
          approvalMode: nextMode,
          timeContext: timeContext.input.checked,
          maxBrowserTabs: Number.parseInt(maxBrowserTabs.select.value, 10),
          autoCommandProfiles: [
            ...(autoInspection.input.checked ? ['inspection'] : []),
            ...(autoChecks.input.checked ? ['checks'] : [])
          ]
        });
        CP.settings = updated.settings;
        CP.autoOpenLastChat = autoOpen.input.checked;
        LS.set('vpsacc_copilot_auto_open_last', CP.autoOpenLastChat ? '1' : '0');
        chrome();
        updateCopilotControls();
        showCopilotScreen('settings');
        toast('Pengaturan Copilot disimpan');
      } catch (e) {
        toast(e.message || 'Pengaturan Copilot gagal disimpan', 'err');
      } finally {
        save.disabled = false;
      }
    };
  } catch (e) {
    content.replaceChildren(h('div', 'copilot-settings-error',
      e.message || 'Pengaturan Copilot gagal dibuka. Coba muat ulang halaman.'));
    toast(e.message || 'Pengaturan Copilot gagal dibuka', 'err');
  }
}
