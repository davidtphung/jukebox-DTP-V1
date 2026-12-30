import { useSyncExternalStore } from 'react';

/** The smallest store that works: a value, a way to change it, and a way to hear about changes. */
export class Store<T extends object> {
  value: T;
  private listeners = new Set<() => void>();
  constructor(value: T) { this.value = value; }
  set(patch: Partial<T>) { this.value = { ...this.value, ...patch }; for (const l of [...this.listeners]) l(); }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
}
export function useStore<T extends object, S>(store: Store<T>, pick: (v: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => pick(store.value));
}
