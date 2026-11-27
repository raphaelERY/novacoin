import type { Metadata } from 'next';
import { Download } from 'lucide-react';

export const metadata: Metadata = { title: 'Kit de marque — NovaCoin (NVC)', description: 'Logos, icône, couleurs et règles d’usage de NovaCoin' };

const ASSETS = [
  { file: 'nvc-icone.svg', name: 'Icône NVC', bg: 'bg-slate-900' },
  { file: 'novacoin-horizontal.svg', name: 'Logo NovaCoin horizontal', bg: 'bg-white' },
  { file: 'nova-logo-blanc.svg', name: 'Logo NOVA (banque) — blanc', bg: 'bg-[#0a0a0a]' },
  { file: 'nova-logo-noir.svg', name: 'Logo NOVA (banque) — noir', bg: 'bg-white' },
];
const COLORS = [['Violet Nova', '#8B5CF6'], ['Bleu Nova', '#3B82F6'], ['Noir banque', '#0A0A0A'], ['Anthracite', '#1A1A1A'], ['Blanc', '#FFFFFF']];

export default function BrandKit() {
  return (
    <article className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-sm uppercase tracking-widest text-violet-300">Kit de marque</p>
        <h1 className="mt-1 text-3xl font-bold">NovaCoin (NVC)</h1>
        <p className="mt-2 text-slate-400">Logos et couleurs officiels, libres d’utilisation pour parler de NovaCoin (articles, vidéos, réseaux sociaux, listes de cryptos).</p>
      </header>
      <section className="grid gap-4 sm:grid-cols-2">
        {ASSETS.map((a) => (
          <div key={a.file} className="card overflow-hidden p-0">
            <div className={`grid h-44 place-items-center ${a.bg} p-6`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/marque/${a.file}`} alt={a.name} className="max-h-32 max-w-full" />
            </div>
            <div className="flex items-center justify-between gap-3 p-4">
              <span className="text-sm font-medium">{a.name}</span>
              <a href={`/marque/${a.file}`} download className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:bg-white/5"><Download className="h-3.5 w-3.5" />SVG</a>
            </div>
          </div>
        ))}
      </section>
      <section className="card p-6">
        <h2 className="mb-4 font-semibold">Couleurs</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {COLORS.map(([n, c]) => (
            <div key={c}><div className="h-16 rounded-xl border border-white/10" style={{ background: c }} /><div className="mt-2 text-sm">{n}</div><div className="font-mono text-xs text-slate-400">{c}</div></div>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-400">Typographies : <strong>Inter</strong> (textes), serif fine espacée type Didot (logo NOVA de la banque).</p>
      </section>
      <section className="card space-y-2 p-6 text-sm text-slate-300">
        <h2 className="text-base font-semibold text-white">Règles d’usage</h2>
        <p>✓ Nom : « NovaCoin », symbole « NVC ». Gardez les proportions et un espace libre autour des logos.</p>
        <p>✗ Ne modifiez pas les couleurs du logo, ne l’associez pas à une promesse de gain ou de prix, et ne laissez pas croire à un partenariat officiel qui n’existe pas.</p>
        <p>Rappel : le NVC n’a pas de cours en euros et n’est pas un placement.</p>
      </section>
    </article>
  );
}
