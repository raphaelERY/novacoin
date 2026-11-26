'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Cpu, Gauge, Hash, Pickaxe, Play, Square, Timer, Trophy } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { formatAmount, isValidAddress } from '@nova/shared';
import { post, useApi, type MiningStatus } from '@/lib/api';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { Amount, Button, Card, ErrorBox, PageHeader, Stat, formatHashrate, formatNumber, short, timeAgo } from '@/components/ui';

const dur = (ms: number) => { const s = Math.floor(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };

function Core({ running, hashrate }: { running: boolean; hashrate: number }) {
  return (
    <div className="relative mx-auto grid h-64 w-64 place-items-center">
      {[0, 1, 2].map((i) => (
        <motion.div key={i} className="absolute rounded-full border border-nova-violet/30"
          style={{ inset: i * 22 }}
          animate={running ? { rotate: i % 2 ? -360 : 360, borderColor: ['rgba(139,92,246,.3)', 'rgba(59,130,246,.6)', 'rgba(139,92,246,.3)'] } : { rotate: 0 }}
          transition={{ duration: 6 - i * 1.5, repeat: running ? Infinity : 0, ease: 'linear' }}>
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-nova-cyan shadow-[0_0_12px_#22d3ee]" />
        </motion.div>
      ))}
      <motion.div className="grid h-28 w-28 place-items-center rounded-full bg-gradient-to-br from-nova-violet to-nova-blue shadow-[0_0_60px_rgba(139,92,246,.5)]"
        animate={running ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={{ duration: 1.2, repeat: running ? Infinity : 0 }}>
        <div className="text-center">
          <Pickaxe className="mx-auto h-7 w-7" />
          <div className="mt-1 text-xs font-semibold">{running ? formatHashrate(hashrate) : 'En pause'}</div>
        </div>
      </motion.div>
    </div>
  );
}

export default function MiningPage() {
  const { address } = useWallet();
  const live = useLive();
  const initial = useApi<MiningStatus>('/mining');
  const st = live.mining ? { ...initial.data, ...live.mining } as MiningStatus : initial.data;
  const [minerAddr, setMinerAddr] = useState('');
  const [threads, setThreads] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ t: number; h: number }[]>([]);
  const [now, setNow] = useState(Date.now());
  const lastMined = useRef<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // pendant un minage on affiche l'adresse réellement récompensée, sinon celle du wallet local
  useEffect(() => { const a = st?.running ? st.address : address; if (!minerAddr && a) setMinerAddr(a); }, [address, st?.address, st?.running, minerAddr]);
  useEffect(() => { if (!threads && st?.maxThreads) setThreads(st.threads || Math.max(1, Math.floor(st.maxThreads / 2))); }, [st?.maxThreads, st?.threads, threads]);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { if (live.mining?.running) setHistory((h) => [...h.slice(-59), { t: Date.now(), h: live.mining!.hashrate }]); }, [live.mining]);
  useEffect(() => {
    const top = st?.mined[0]?.hash;
    if (top && lastMined.current && top !== lastMined.current) { setFlash(top); setTimeout(() => setFlash(null), 3000); }
    if (top) lastMined.current = top;
  }, [st?.mined]);

  const toggle = async () => {
    setBusy(true); setErr('');
    try {
      if (st?.running) await post('/mining/stop', {});
      else {
        if (!isValidAddress(minerAddr.trim())) throw new Error('Adresse de récompense invalide');
        await post('/mining/start', { address: minerAddr.trim(), threads });
        setHistory([]);
      }
      await initial.reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const running = !!st?.running;
  const diff = st?.currentJob?.difficulty ?? st?.difficulty ?? 0;
  const eta = running && st!.hashrate > 0 ? diff / st!.hashrate : null;

  return (
    <div>
      <PageHeader title="Minage Proof of Work" subtitle="SHA-256 sur Worker Threads — vraie recherche de nonce sur ce nœud" />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="relative overflow-hidden">
          <AnimatePresence>
            {flash && (
              <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute inset-x-4 top-4 z-10 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 p-3 text-sm text-emerald-200">
                <Trophy className="h-4 w-4" /> Bloc trouvé ! <span className="font-mono">{short(flash, 8)}</span>
              </motion.div>
            )}
          </AnimatePresence>
          <Core running={running} hashrate={st?.hashrate ?? 0} />
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat icon={<Gauge className="h-3.5 w-3.5" />} label="Difficulté" value={formatNumber(diff)} />
            <Stat icon={<Hash className="h-3.5 w-3.5" />} label="Hashes" value={formatNumber(st?.totalHashes ?? 0)} />
            <Stat icon={<Timer className="h-3.5 w-3.5" />} label="Bloc en cours" value={st?.currentJob ? dur(now - st.currentJob.startedAt) : '—'} hint={eta ? `~${dur(eta * 1000)} estimé` : undefined} />
            <Stat icon={<Trophy className="h-3.5 w-3.5" />} label="Récompense" value={st?.reward ? `${formatAmount(st.reward)} NVC` : '—'} hint="+ frais" />
          </div>
          {running && st?.currentJob && (
            <p className="mt-3 text-center text-xs text-slate-400">Recherche du bloc #{st.currentJob.height} avec {st.currentJob.txCount} transaction(s) · {st.threads} thread(s) · depuis {timeAgo(st.startedAt!)}</p>
          )}
          <div className="mt-4 h-28">
            {history.length > 1 && (
              <ResponsiveContainer>
                <AreaChart data={history}>
                  <defs><linearGradient id="hr" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.4} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient></defs>
                  <YAxis hide domain={[0, 'auto']} />
                  <Tooltip formatter={(v) => formatHashrate(Number(v))} labelFormatter={() => ''} contentStyle={{ background: '#0a0e1c', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="h" stroke="#22d3ee" strokeWidth={2} fill="url(#hr)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <div className="space-y-4">
              <div><label className="label">Adresse de récompense</label>
                <input className="input font-mono text-xs" value={minerAddr} onChange={(e) => setMinerAddr(e.target.value)} disabled={running} placeholder="nvc…" />
                {!address && <p className="mt-1 text-xs text-slate-500"><Link href="/wallet" className="text-violet-300 underline">Créez un wallet</Link> pour recevoir vos récompenses.</p>}
              </div>
              <div>
                <label className="label flex items-center justify-between"><span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" />Threads</span><span className="text-white">{threads} / {st?.maxThreads ?? '…'}</span></label>
                <input type="range" min={1} max={st?.maxThreads ?? 1} value={threads || 1} disabled={running} onChange={(e) => setThreads(Number(e.target.value))} className="w-full accent-violet-500" />
              </div>
              {err && <ErrorBox>{err}</ErrorBox>}
              <Button className="w-full py-3" variant={running ? 'danger' : 'primary'} loading={busy} onClick={toggle}>
                {running ? <><Square className="h-4 w-4" />Arrêter le minage</> : <><Play className="h-4 w-4" />Démarrer le minage</>}
              </Button>
              <p className="text-xs text-slate-500">Temps cible : {st?.targetBlockTime ?? 60}s par bloc. La difficulté se réajuste à chaque bloc.</p>
            </div>
          </Card>
          <Card>
            <h3 className="mb-2 text-sm font-semibold text-slate-300">Blocs minés (session)</h3>
            {st?.mined.length ? (
              <ul className="max-h-80 divide-y divide-white/5 overflow-auto">
                {st.mined.map((m) => (
                  <li key={m.hash} className="flex items-center justify-between py-2.5 text-sm">
                    <div><Link href={`/explorer/block/${m.height}`} className="font-semibold text-blue-300 hover:underline">#{m.height}</Link>
                      <div className="text-xs text-slate-500">{dur(m.durationMs)} · {m.txCount} tx · {timeAgo(m.timestamp)}</div></div>
                    <Amount units={m.reward} className="text-emerald-300" />
                  </li>
                ))}
              </ul>
            ) : <p className="py-6 text-center text-sm text-slate-500">Aucun bloc miné pour l’instant</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
