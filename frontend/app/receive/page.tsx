'use client';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { parseAmount } from '@nova/shared';
import { useApi, type AddressInfo } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { WalletGate } from '@/components/WalletGate';
import { TxList } from '@/components/TxList';
import { Card, CopyButton, PageHeader } from '@/components/ui';

function ReceiveView({ address }: { address: string }) {
  const [amount, setAmount] = useState('');
  const { data } = useApi<AddressInfo>(`/address/${address}?limit=20`);
  const valid = (() => { try { return amount ? parseAmount(amount) > 0n : false; } catch { return false; } })();
  const uri = `novacoin:${address}${valid ? `?amount=${amount.replace(',', '.')}` : ''}`;
  const incoming = [...(data?.pending ?? []), ...(data?.transactions ?? [])].filter((t) => t.to === address);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="flex flex-col items-center text-center">
        <motion.div key={uri} initial={{ rotateY: 90 }} animate={{ rotateY: 0 }} className="relative rounded-3xl bg-gradient-to-br from-nova-violet to-nova-blue p-1.5 shadow-2xl shadow-nova-violet/30">
          <div className="rounded-[20px] bg-white p-4"><QRCodeSVG value={uri} size={220} level="M" /></div>
        </motion.div>
        <div className="mono mt-5 text-sm">{address}</div>
        <div className="mt-2 flex gap-2"><CopyButton text={address} label="Adresse" /><CopyButton text={uri} label="Lien de paiement" /></div>
        <div className="mt-5 w-full max-w-xs text-left">
          <label className="label">Montant demandé (optionnel)</label>
          <input className="input" inputMode="decimal" placeholder="0.00 NVC" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
      </Card>
      <Card>
        <h3 className="mb-2 text-sm font-semibold text-slate-300">Paiements reçus</h3>
        <TxList txs={incoming} me={address} empty="Aucun paiement reçu pour l’instant" />
      </Card>
    </div>
  );
}

export default function ReceivePage() {
  const { address } = useWallet();
  return (<><PageHeader title="Recevoir des NVC" subtitle="Partagez votre adresse ou le QR code" /><WalletGate>{address && <ReceiveView address={address} />}</WalletGate></>);
}
