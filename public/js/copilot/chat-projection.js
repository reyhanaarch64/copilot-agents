(function (root, factory) {
'use strict';
  const project = factory();
  if (typeof module === 'object' && module.exports) module.exports = project;
  else root.projectCopilotChatMessages = project;
})(typeof globalThis === 'object' ? globalThis : this, function () {
'use strict';

function projectChatMessages(messages, activities) {
  const projected = [];
  const turns = new Map();
  const activityParts = new Map();
  const ordered = [
    ...(Array.isArray(messages) ? messages : []).map((message, index) => ({
      seq: Number.isSafeInteger(message.seq) ? message.seq : index + 1,
      kind: 'message',
      value: message,
      index
    })),
    ...(Array.isArray(activities) ? activities.map((activity, index) => ({
      seq: Number.isSafeInteger(activity.seq) ? activity.seq : index + 1,
      kind: 'activity',
      value: activity,
      index
    })) : [])
  ].sort((left, right) => left.seq - right.seq ||
    (left.kind === right.kind ? left.index - right.index : left.kind === 'message' ? -1 : 1));

  let currentUserSeq = null;
  let currentUserTurnId = null;
  function assistantTurn(key, turnId, at, seq) {
    let turn = turns.get(key);
    if (!turn) {
      turn = { role: 'assistant', turnId: turnId || null, at, parts: [], seq, userSeq: currentUserSeq };
      turns.set(key, turn);
      projected.push(turn);
    } else if (!turn.turnId && turnId) {
      turn.turnId = turnId;
    }
    return turn;
  }

  for (const item of ordered) {
    if (item.kind === 'message') {
      const message = item.value;
      if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
      if (message.role === 'user') {
        currentUserSeq = item.seq;
        currentUserTurnId = typeof message.turnId === 'string' ? message.turnId : null;
        projected.push({
          ...message,
          seq: item.seq,
          parts: [{ type: 'text', seq: item.seq, text: message.content || '' }]
        });
        continue;
      }
      const turnKey = currentUserSeq === null
        ? message.turnId || 'assistant-' + item.seq
        : 'user-' + currentUserSeq;
      const turnId = currentUserTurnId || message.turnId || null;
      const turn = assistantTurn(turnKey, turnId, message.at, item.seq);
      if (typeof message.content === 'string' && message.content) {
        turn.parts.push({ type: 'text', seq: item.seq, text: message.content });
      }
      if (message.interrupted) turn.interrupted = true;
      if (message.messageId) {
        turn.messageIds = turn.messageIds || [];
        turn.messageIds.push(message.messageId);
      }
      continue;
    }

    const activity = item.value;
    if (!activity || typeof activity.kind !== 'string' ||
        (activity.kind === 'tool' && activity.name === 'set_title') ||
        activity.kind === 'visualization_interaction_result' ||
        activity.kind === 'visualization_quiz_result') continue;
    const turnKey = currentUserSeq === null
      ? activity.turnId || 'assistant-' + item.seq
      : 'user-' + currentUserSeq;
    const turnId = currentUserTurnId || activity.turnId || null;
    const turn = assistantTurn(turnKey, turnId, activity.startedAt || activity.endedAt, item.seq);
    if (activity.kind === 'visualization') {
      turn.parts.push({
        type: 'visualization',
        seq: item.seq,
        id: activity.id,
        spec: activity.spec
      });
    } else {
      const key = activity.id
        ? turnKey + '\u0000' + activity.id
        : String(item.seq);
      const existing = activityParts.get(key);
      if (activity.kind === 'approval' && existing) {
        existing.activity = {
          ...existing.activity,
          approval: {
            type: activity.approvalType,
            state: activity.approvalState,
            reason: activity.reason,
            startedAt: activity.startedAt,
            endedAt: activity.endedAt
          }
        };
        existing.seq = Math.min(existing.seq, item.seq);
      } else if (activity.kind !== 'approval' && existing &&
          existing.activity.kind === 'approval') {
        existing.activity = {
          ...activity,
          approval: {
            type: existing.activity.approvalType,
            state: existing.activity.approvalState,
            reason: existing.activity.reason,
            startedAt: existing.activity.startedAt,
            endedAt: existing.activity.endedAt
          }
        };
      } else {
        const part = { type: 'activity', seq: item.seq, activity };
        turn.parts.push(part);
        if (activity.id) activityParts.set(key, part);
      }
    }
  }

  return projected.map(message => {
    if (message.role !== 'assistant') return message;
    const parts = message.parts.slice().sort((left, right) => left.seq - right.seq);
    const firstTextIndex = parts.findIndex(part =>
      part.type === 'text' && typeof part.text === 'string' && part.text.trim()
    );
    if (firstTextIndex > 0) {
      const firstText = parts[firstTextIndex];
      const leadingVisualizations = parts
        .slice(0, firstTextIndex)
        .filter(part => part.type === 'visualization');
      if (leadingVisualizations.length) {
        const reordered = parts.filter(part => !leadingVisualizations.includes(part));
        reordered.splice(reordered.indexOf(firstText) + 1, 0, ...leadingVisualizations);
        parts.splice(0, parts.length, ...reordered);
      }
    }
    return {
      ...message,
      parts: parts.map((part, index) => ({ ...part, displaySeq: index + 1 }))
    };
  }).sort((left, right) => left.seq - right.seq);
}

return projectChatMessages;
});
