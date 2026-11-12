// Thin wrapper over the preload bridge (window.focusApi).

interface FocusBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on(event: string, cb: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    focusApi?: FocusBridge;
  }
}

function bridge(): FocusBridge {
  if (!window.focusApi) throw new Error('Focus Browser API unavailable');
  return window.focusApi;
}

export function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return bridge().invoke(channel, payload) as Promise<T>;
}

export function on<T = unknown>(event: string, cb: (payload: T) => void): () => void {
  return bridge().on(event, cb as (p: unknown) => void);
}

/** Strips Electron's "Error invoking remote method 'x': Error: " prefix. */
export function errorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
