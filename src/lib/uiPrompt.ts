import type { AuthUser } from '@/types/media';

export type AuthPromptMode = 'login' | 'register';

export interface AuthPromptRequest {
  mode?: AuthPromptMode;
  reason?: string;
  onSuccess?: (user?: AuthUser) => void;
}

export type ToastVariant = 'default' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

type AuthPromptListener = (req: AuthPromptRequest) => void;
type ToastListener = (items: ToastItem[]) => void;

const authPromptListeners = new Set<AuthPromptListener>();
const toastListeners = new Set<ToastListener>();
let toasts: ToastItem[] = [];
let nextToastId = 1;

export function openAuthPrompt(req: AuthPromptRequest = {}): void {
  for (const listener of authPromptListeners) {
    listener(req);
  }
}

export function subscribeAuthPrompt(listener: AuthPromptListener): () => void {
  authPromptListeners.add(listener);
  return () => {
    authPromptListeners.delete(listener);
  };
}

function emitToasts(): void {
  const snapshot = [...toasts];
  for (const listener of toastListeners) {
    listener(snapshot);
  }
}

export function dismissToast(id: number): void {
  const next = toasts.filter((t) => t.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    emitToasts();
  }
}

export function showToast(message: string, variant: ToastVariant = 'default'): void {
  const id = nextToastId++;
  toasts = [...toasts.slice(-2), { id, message, variant }];
  emitToasts();
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      dismissToast(id);
    }, 3200);
  }
}

export function subscribeToasts(listener: ToastListener): () => void {
  toastListeners.add(listener);
  listener([...toasts]);
  return () => {
    toastListeners.delete(listener);
  };
}
