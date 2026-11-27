import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Bug bounty — NovaCoin (NVC)', description: 'Signalez une faille de sécurité et recevez des NVC' };

const REPORT = 'https://github.com/raphaelERY/novacoin/security/advisories/new';
const TIERS = [
  ['Critique', '5 000 NVC', 'Créer des NVC de rien, dépenser l’argent d’un autre, contourner le verrouillage du créateur, voler une clé ou un mot de passe de wallet.'],
  ['Élevée', '1 000 NVC', 'Faire accepter un bloc ou une transaction invalide, prendre le contrôle de l’administration, livrer un NFT sans paiement.'],
  ['Moyenne', '250 NVC', 'Arrêter un nœud avec une seule requête, injection (XSS, CSV) exploitable, fuite de données privées.'],
  ['Faible', '50 NVC', 'Défaut de sécurité réel mais difficile à exploiter ou à faible impact.'],
];

export default function BugBounty() {
  return (
    <article className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-sm uppercase tracking-widest text-violet-300">Sécurité</p>
        <h1 className="mt-1 text-3xl font-bold">Programme bug bounty</h1>
        <p className="mt-2 text-slate-400">Vous trouvez une faille dans NovaCoin ? Signalez-la en privé : si elle est confirmée, vous recevez des NVC.</p>
      </header>
      <section className="card p-6">
        <h2 className="mb-3 font-semibold">Récompenses</h2>
        <table className="w-full text-sm">
          <tbody>{TIERS.map(([lvl, amt, ex]) => (
            <tr key={lvl} className="border-t border-white/5 align-top"><td className="py-3 pr-4 font-semibold">{lvl}</td><td className="whitespace-nowrap py-3 pr-4 text-violet-300">{amt}</td><td className="py-3 text-slate-400">{ex}</td></tr>
          ))}</tbody>
        </table>
        <p className="mt-3 text-xs text-slate-500">Montants maximum, versés par le fondateur sur sa part libérée. Le niveau est fixé selon l’impact réel. Le premier signalement d’une faille est le seul récompensé. Le NVC n’a pas de cours en euros.</p>
      </section>
      <section className="card space-y-2 p-6 text-sm text-slate-300">
        <h2 className="text-base font-semibold text-white">Comment signaler</h2>
        <p>1. Ouvrez un <a href={REPORT} className="text-violet-300 underline" target="_blank" rel="noreferrer">signalement privé sur GitHub</a> (visible uniquement par le mainteneur).</p>
        <p>2. Décrivez la faille, les étapes pour la reproduire, son impact, et l’adresse NVC qui recevra la récompense.</p>
        <p>3. Réponse sous 7 jours ; correction, puis publication avec votre nom (si vous le souhaitez) une fois la faille corrigée.</p>
      </section>
      <section className="card space-y-2 p-6 text-sm text-slate-300">
        <h2 className="text-base font-semibold text-white">Règles</h2>
        <p>✓ Testez sur votre propre nœud local (<code>npm run dev</code>), avec vos propres wallets.</p>
        <p>✗ N’accédez pas aux fonds ou aux données d’autres personnes, ne saturez pas le site en ligne, pas d’hameçonnage ni d’ingénierie sociale.</p>
        <p>✗ Ne publiez rien avant la correction (90 jours maximum).</p>
        <p>Hors périmètre : hébergeurs (Render, Neon), PayPal, GitHub, navigateurs, attaques demandant un appareil déjà piraté.</p>
      </section>
    </article>
  );
}
