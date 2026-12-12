'use strict';

function chrome() {
  $('#copilotView').classList.toggle('hidden', S.view !== 'copilot');
}

function setView(view) {
  S.view = 'copilot';
  showCopilotScreen(view === 'copilot' ? 'home' : view);
  chrome();
  if (CP.pollTimer) { clearInterval(CP.pollTimer); CP.pollTimer = null; }
  loadCopilot();
  CP.pollTimer = setInterval(() => {
    if (CP.screen === 'chat') copilotPoll();
    else if (CP.screen === 'home') refreshCopilotHome();
  }, 350);
}

const CP = {
  chats: [], active: LS.get('vpsacc_copilot_active', null), draftChatId: null, after: 0, replayUntil: 0, replayAssistantThroughSeq: 0, pollTimer: null, polling: false, loaded: false, chatLoadSeq: 0,
  chatSelectionMode: false, selectedChatIds: new Set(), chatQuery: '', chatPressTimer: null, chatPressStart: null, suppressChatClickId: null, chatClickSuppressTimer: null, bulkDeletingChats: false,
  chatDeletionSyncTimer: null,
  assistantNode: null, assistantText: '', assistantRawText: '', assistantSegment: null, currentEventSeq: 0, activities: new Map(), workDrawer: null, workList: null, commandStates: new Map(),
  autoFollowChat: true, suppressChatScroll: false,
  mcpApprovals: new Map(), assistantMessageIds: new Set(), visualizations: new Set(), busy: false, stoppingChatId: null, authenticated: false,
  mentionServers: [], mentionServersAt: 0, mentionServersPromise: null,
  mentionChoices: [], mentionChoiceIndex: 0, mentionToken: null,
  settings: null, screen: 'home', autoOpenLastChat: LS.get('vpsacc_copilot_auto_open_last', '0') === '1',
  homePolling: false, homeRefreshAt: 0, offline: false,
  loginJobId: null, loginAfter: 0, loginOutput: '', loginPollTimer: null, loginPolling: false, loginStarting: false, loginCanceling: false,
  loginAccountId: null, accounts: [], activeAccountId: null, maxAccounts: 10, accountBusy: false,
  pendingFiles: [], uploadingFiles: false, fileObjectUrls: new Map()
};
let copilotDiagramSeq = 0;
