import type { Metadata } from 'next';
import Link from 'next/link';
import { CONFIG, formatAmount, UNIT } from '@nova/shared';

export const metadata: Metadata = { title: 'Livre blanc — NovaCoin (NVC)', description: 'Fonctionnement, règles et risques de NovaCoin' };

const nf = (n: number) => n.toLocaleString('fr-FR');
const premine = BigInt(CONFIG.premineAmount) * UNIT(CONFIG);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="card space-y-3 p-6"><h2 className="text-xl font-semibold">{title}</h2><div className="space-y-3 text-sm leading-relaxed text-slate-300">{children}</div></section>;
}

/** Livre blanc : règles de NovaCoin, tirées directement de la configuration du code (pas de chiffres recopiés à la main). */
export default function WhitePaper() {
  const minedMax = CONFIG.maxSupply - CONFIG.premineAmount;
  return (
    <article className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-sm uppercase tracking-widest text-violet-300">Livre blanc</p>
        <h1 className="mt-1 text-3xl font-bold">NovaCoin ({CONFIG.symbol})</h1>
        <p className="mt-2 text-slate-400">Version 1 — fonctionnement, règles et risques.</p>
      </header>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
        <strong>Avertissement.</strong> NovaCoin est une cryptomonnaie <strong>expérimentale</strong>, qui n’a fait l’objet d’aucun audit indépendant.
        Le NVC <strong>n’a pas de prix de marché</strong>, <strong>ne s’échange pas contre des euros</strong> et ne fait l’objet d’<strong>aucune promesse de valeur ni de rachat</strong>. Ce n’est pas un placement.
      </div>

      <Section title="1. Objectif">
        <p>NovaCoin est une monnaie numérique communautaire, utilisée à titre d’essai entre ses membres : virements entre comptes, banque en ligne et achat d’objets numériques uniques (NFT) dans la boutique Nova NFT.</p>
      </Section>

      <Section title="2. Offre et répartition">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Offre maximale : {nf(CONFIG.maxSupply)} NVC</strong>, jamais plus. Le logiciel refuse de démarrer si les règles permettaient de dépasser ce plafond.</li>
          <li><strong>Part du créateur : {formatAmount(premine)} NVC ({Math.round((CONFIG.premineAmount / CONFIG.maxSupply) * 100)} %)</strong>, créés dans le premier bloc (« genesis ») sur une adresse publique et vérifiable :
            <span className="mt-1 block break-all font-mono text-xs text-slate-400">{CONFIG.premineAddress}</span>
            {CONFIG.vestingPerPeriod > 0
              ? ` Cette part est bloquée par une règle de la blockchain à partir du ${new Date(CONFIG.vestingStart).toLocaleDateString('fr-FR', { timeZone: 'UTC' })} : ${nf(CONFIG.vestingPerPeriod)} NVC sont libérés tous les ${CONFIG.vestingPeriodDays} jours (${Math.ceil(CONFIG.premineAmount / CONFIG.vestingPerPeriod)} tranches). Tout virement qui dépasserait la part libérée est refusé par le réseau.`
              : ' Cette part n’est pas bloquée : le créateur peut en disposer librement.'}
          </li>
          <li><strong>Création par les blocs : au maximum {nf(minedMax)} NVC</strong>, à raison de {CONFIG.initialReward} NVC par bloc, divisés par deux tous les {nf(CONFIG.halvingInterval)} blocs.</li>
          <li>Divisible en {CONFIG.decimals} décimales (1 NVC = {nf(10 ** CONFIG.decimals)} unités). Les calculs utilisent uniquement des nombres entiers.</li>
        </ul>
        <p className="text-amber-200/90">Point d’attention : la part du créateur est très importante. Une telle concentration donne au créateur une influence considérable sur la circulation des NVC.</p>
      </Section>

      <Section title="3. Fonctionnement technique">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Blockchain indépendante</strong> : chaque bloc contient le hash du précédent ; toute modification du passé est détectée.</li>
          <li><strong>Comptes et signatures</strong> : chaque compte est une clé cryptographique ed25519. Chaque virement est signé par son émetteur ; personne d’autre ne peut le créer ni le modifier.</li>
          <li><strong>Confirmation des blocs, deux méthodes</strong> :
            <ul className="mt-1 list-[circle] space-y-1 pl-5">
              <li><em>Validation par autorité</em> : le serveur du projet confirme automatiquement les transactions en signant les blocs (quelques secondes, sans minage). C’est un mode <strong>centralisé</strong> : le serveur du créateur décide de l’ordre des transactions.</li>
              <li><em>Preuve de travail (minage SHA-256)</em> : toute personne peut aussi produire des blocs depuis son ordinateur, avec un temps cible de {CONFIG.targetBlockTime} secondes.</li>
            </ul>
          </li>
          <li><strong>Frais</strong> : {formatAmount(String(CONFIG.minFee))} NVC minimum par opération, versés au producteur du bloc.</li>
          <li><strong>NFT</strong> : objets numériques uniques et numérotés, inscrits dans la blockchain, dont la propriété est vérifiable.</li>
        </ul>
      </Section>

      <Section title="4. Sécurité et garde des fonds">
        <p>NovaCoin est <strong>non-custodial</strong> : les clés des comptes sont créées et chiffrées (Argon2id + AES-256-GCM) dans l’appareil de chaque utilisateur et ne sont jamais envoyées au serveur. Le projet ne détient pas les fonds de ses utilisateurs.</p>
        <p>La récupération d’un compte se fait uniquement avec sa <strong>phrase de 12 mots</strong>. Si elle est perdue, personne ne peut restaurer le compte, pas même le créateur.</p>
      </Section>

      <Section title="5. Risques">
        <ul className="list-disc space-y-1 pl-5">
          <li>Le NVC peut n’avoir <strong>aucune valeur</strong> et ne peut pas être converti en euros.</li>
          <li>Logiciel expérimental, <strong>non audité</strong> : des erreurs peuvent exister.</li>
          <li><strong>Centralisation</strong> : la validation par autorité et la part de {Math.round((CONFIG.premineAmount / CONFIG.maxSupply) * 100)} % du créateur concentrent le contrôle.</li>
          <li>Perte définitive en cas de perte de la phrase de 12 mots ; virements irréversibles.</li>
          <li>Évolution de la réglementation des crypto-actifs (règlement européen MiCA).</li>
        </ul>
      </Section>

      <Section title="6. Statut réglementaire">
        <p>NovaCoin n’est <strong>pas proposé au public contre de l’argent</strong> : il n’est ni vendu, ni racheté, ni échangeable contre des euros. Le créateur s’est rapproché de l’Autorité des marchés financiers (AMF) pour connaître le cadre applicable avant toute évolution en ce sens.</p>
      </Section>

      <Section title="7. Transparence">
        <ul className="list-disc space-y-1 pl-5">
          <li>Code source public : <a className="text-violet-300 underline" href="https://github.com/raphaelERY/novacoin">github.com/raphaelERY/novacoin</a></li>
          <li>Toutes les transactions sont visibles dans l’<Link className="text-violet-300 underline" href="/explorer">explorateur</Link>.</li>
        </ul>
      </Section>
    </article>
  );
}
