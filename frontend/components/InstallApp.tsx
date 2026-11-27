'use client';
import { useEffect, useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { BButton } from './bank';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Installer la banque comme une appli : bouton natif sur Android/ordinateur, mode d'emploi sur iPhone. */
export function InstallApp({ className = '' }: { className?: string }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    setInstalled(matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const on = (e: Event) => { e.preventDefault(); setPrompt(e as Prompt); };
    const done = () => { setInstalled(true); setPrompt(null); };
    addEventListener('beforeinstallprompt', on); addEventListener('appinstalled', done);
    return () => { removeEventListener('beforeinstallprompt', on); removeEventListener('appinstalled', done); };
  }, []);
  if (installed) return null;
  return (
    <div className={`space-y-3 print:hidden ${className}`}>
      <div className="flex items-center gap-2 font-semibold"><Smartphone className="h-5 w-5" />Installer l’appli NOVA</div>
      <p className="text-sm text-neutral-400">La banque sur l’écran d’accueil de votre téléphone, en plein écran, comme une vraie appli.</p>
      {prompt ? (
        <BButton className="w-full" onClick={async () => { await prompt.prompt(); if ((await prompt.userChoice).outcome === 'accepted') setPrompt(null); }}><Download className="h-4 w-4" />Installer l’appli</BButton>
      ) : ios ? (
        <p className="text-sm text-neutral-300">Sur iPhone, dans Safari : touchez <Share className="inline h-4 w-4" aria-label="Partager" /> <strong>Partager</strong>, puis <strong>Sur l’écran d’accueil</strong>.</p>
      ) : (
        <p className="text-sm text-neutral-300">Dans le menu du navigateur (⋮), choisissez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.</p>
      )}
    </div>
  );
}
