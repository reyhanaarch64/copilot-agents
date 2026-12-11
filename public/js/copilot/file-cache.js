(function (root) {
'use strict';

let databasePromise = null;
function openDatabase() {
  if (!root.indexedDB) return Promise.reject(new Error('IndexedDB tidak tersedia di browser ini'));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = root.indexedDB.open('vpsacc-copilot-file-cache', 3);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('images')) {
          database.createObjectStore('images', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('chats')) {
          database.createObjectStore('chats', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('deletions')) {
          database.createObjectStore('deletions', { keyPath: 'id' });
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error('gagal membuka cache gambar'));
    }).catch(error => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

function request(storeName, mode, run) {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const result = run(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(result && result.result);
    transaction.onerror = () => reject(transaction.error || new Error('gagal mengakses cache gambar'));
    transaction.onabort = () => reject(transaction.error || new Error('akses cache gambar dibatalkan'));
  }));
}

root.CopilotFileCache = {
  get(id) {
    return request('images', 'readonly', store => store.get(id));
  },
  put(file) {
    return request('images', 'readwrite', store => store.put(file));
  },
  remove(id) {
    return request('images', 'readwrite', store => store.delete(id));
  },
  getChat(id) {
    return request('chats', 'readonly', store => store.get(id))
      .then(record => record && record.chat || null);
  },
  putChat(chat) {
    const localBytes = new Blob([JSON.stringify(chat)]).size;
    return request('chats', 'readwrite', store => store.put({
      id: chat.id, chat, localBytes, cachedAt: Date.now()
    }));
  },
  removeChat(id) {
    return deleteChatLocally(id, false);
  },
  queueChatDeletion(id) {
    return deleteChatLocally(id, true);
  },
  pendingChatDeletions() {
    return request('deletions', 'readonly', store => store.getAll());
  },
  hasPendingChatDeletion(id) {
    return request('deletions', 'readonly', store => store.get(id))
      .then(record => !!record);
  },
  acknowledgeChatDeletion(id) {
    return request('deletions', 'readwrite', store => store.delete(id));
  },
  listChats() {
    return request('chats', 'readonly', store => store.getAll())
      .then(records => records.map(record => record.chat));
  },
  async usage() {
    const [chats, images] = await Promise.all([
      request('chats', 'readonly', store => store.getAll()),
      request('images', 'readonly', store => store.getAll())
    ]);
    return {
      chats: chats.map(record => ({
        id: record.id,
        title: record.chat.title || 'Chat baru',
        bytes: record.localBytes || 0,
        updatedAt: record.chat.updatedAt || record.cachedAt,
        imageIds: [...new Set((record.chat.messages || [])
          .flatMap(message => Array.isArray(message.files) ? message.files : [])
          .filter(file => file && file.category === 'images')
          .map(file => file.id))]
      })),
      images: images.map(image => ({ id: image.id, bytes: image.blob && image.blob.size || 0 })),
      imageBytes: images.reduce((total, image) => total + (image.blob && image.blob.size || 0), 0)
    };
  }
};

function deleteChatLocally(id, queueForServer) {
    return openDatabase().then(database => new Promise((resolve, reject) => {
      const transaction = database.transaction(['chats', 'images', 'deletions'], 'readwrite');
      const chats = transaction.objectStore('chats');
      const images = transaction.objectStore('images');
      const deletions = transaction.objectStore('deletions');
      const currentRequest = chats.get(id);
      currentRequest.onsuccess = () => {
        const record = currentRequest.result;
        const removedIds = new Set((record?.chat?.messages || [])
          .flatMap(message => Array.isArray(message.files) ? message.files : [])
          .filter(file => file && file.category === 'images')
          .map(file => file.id));
        chats.getAll().onsuccess = event => {
          const stillUsed = new Set(event.target.result
            .filter(other => other.id !== id)
            .flatMap(other => (other.chat.messages || [])
              .flatMap(message => Array.isArray(message.files) ? message.files : []))
            .filter(file => file && file.category === 'images')
            .map(file => file.id));
          images.getAll().onsuccess = imageEvent => {
            imageEvent.target.result.forEach(image => {
              const isOwned = image.chatId === id || removedIds.has(image.id);
              if (isOwned && !stillUsed.has(image.id)) images.delete(image.id);
            });
          };
        };
        chats.delete(id);
        if (queueForServer) deletions.put({ id, deletedAt: Date.now() });
        else deletions.delete(id);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('gagal menghapus cache chat'));
      transaction.onabort = () => reject(transaction.error || new Error('penghapusan cache chat dibatalkan'));
    }));
}
})(window);
