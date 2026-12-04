import { create } from 'zustand';

/** A short message at the bottom of the screen (plain text, never HTML). */
interface ToastState {
  text: string | null;
  /** Bumped per message, so the same text shown twice restarts its timer. */
  seq: number;
  show(text: string): void;
  hide(): void;
}

export const TOAST_MS = 2200;

export const useToast = create<ToastState>((set) => ({
  text: null,
  seq: 0,
  show: (text) => set((s) => ({ text, seq: s.seq + 1 })),
  hide: () => set({ text: null }),
}));

export const showToast = (text: string): void => useToast.getState().show(text);
