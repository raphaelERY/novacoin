'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiBase, type MiningStatus } from './api';

interface Live { connected: boolean; version: number; mining: MiningStatus | null; lastEvent: { type: string; height?: number } | null }
const Ctx = createContext<Live>({ connected: false, version: 0, mining: null, lastEvent: null });
export const useLive = () => useContext(Ctx);

/** WebSocket vers le nœud : incrémente `version` à chaque bloc/tx/réorg pour rafraîchir les vues. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [s, set] = useState<Live>({ connected: false, version: 0, mining: null, lastEvent: null });
  useEffect(() => {
    let ws: WebSocket | null = null;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const open = () => {
      ws = new WebSocket(apiBase().replace(/^http/, 'ws') + '/ws');
      ws.onopen = () => set((p) => ({ ...p, connected: true, version: p.version + 1 }));
      ws.onclose = () => { set((p) => ({ ...p, connected: false })); if (!stop) timer = setTimeout(open, 2000); };
      ws.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.type === 'mining') set((p) => ({ ...p, mining: e.status }));
        else set((p) => ({ ...p, version: p.version + 1, lastEvent: e }));
      };
    };
    open();
    return () => { stop = true; clearTimeout(timer); ws?.close(); };
  }, []);
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>;
}
