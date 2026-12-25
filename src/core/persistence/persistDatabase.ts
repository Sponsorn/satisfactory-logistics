import { del, get, update } from 'idb-keyval';
import { v4 } from 'uuid';
import type {
  PersistDatabase,
  TabChannel,
  UnsavedJournal,
} from './tabSafeStorage';

export const STORE_KEY = 'zustand:persist';
export const STORE_VERSION = 11;

class Unchanged extends Error {}

export const persistDatabase: PersistDatabase = {
  read: async name => (await get<string>(name)) ?? null,
  update: async (name, change) => {
    try {
      await update<string>(name, stored => {
        const next = change(stored ?? null);
        // Throwing is the only way to make idb-keyval skip the write.
        if (next === null) throw new Unchanged();
        return next;
      });
    } catch (error) {
      if (!(error instanceof Unchanged)) throw error;
    }
  },
  remove: name => del(name),
};

export function createUnsavedJournal(name: string): UnsavedJournal | null {
  if (typeof window === 'undefined') return null;
  const prefix = `${name}:unsaved:`;
  const ownKey = prefix + v4();
  return {
    onLeave: listener => window.addEventListener('pagehide', listener),
    save: text => localStorage.setItem(ownKey, text),
    clear: () => localStorage.removeItem(ownKey),
    readAll: () =>
      Object.keys(localStorage)
        .filter(key => key.startsWith(prefix))
        .map(key => ({
          text: localStorage.getItem(key) ?? '',
          remove: () => localStorage.removeItem(key),
        }))
        .filter(entry => entry.text !== ''),
  };
}

export function createTabChannel(name: string): TabChannel | null {
  // Node also has BroadcastChannel, and an open one keeps the process alive.
  if (typeof window === 'undefined' || !('BroadcastChannel' in window))
    return null;
  const channel = new BroadcastChannel(name);
  return {
    announce: () => channel.postMessage('changed'),
    onAnnounced: listener => {
      channel.onmessage = listener;
    },
  };
}
