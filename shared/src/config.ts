/**
 * Paramètres de consensus de NovaCoin. Tous les nœuds d'un même réseau
 * doivent partager exactement ces valeurs (elles déterminent le bloc genesis).
 */
export const CONFIG = {
  name: 'NovaCoin',
  symbol: 'NVC',
  decimals: 8,
  /** Récompense initiale en NVC entiers (convertie en unités via decimals). */
  initialReward: 20,
  /** Offre totale maximale en NVC (premine + toutes les récompenses futures). Le nœud refuse une config qui la dépasse. */
  maxSupply: 21_000_000,
  /** NVC créés dans le bloc genesis pour premineAddress (60 % de maxSupply). 0 = pas de premine. */
  premineAmount: 12_600_000,
  /** Adresse publique (nvc…) qui reçoit le premine. Ne jamais mettre de clé privée ici. */
  premineAddress: 'nvc4b6a063fccd5a78e029a59328756c6e00a857f6a51f030b7',
  /** Clé publique (hex) autorisée à valider des blocs sans minage (Proof of Authority). '' = minage seul.
   *  Fixée au démarrage par le nœud qui détient la clé d'autorité (voir backend/src/index.ts). */
  authorityPublicKey: '',
  /** Blocage du premine (choix du propriétaire) : à partir du 1er décembre 2026, libération de
   *  vestingPerPeriod NVC tous les vestingPeriodDays jours (12,6 M en 13 tranches). 0 = aucun blocage. */
  vestingStart: Date.UTC(2026, 11, 1), // 1er décembre 2026, 00:00 UTC
  vestingPerPeriod: 1_000_000,
  vestingPeriodDays: 30,
  /** Temps cible entre deux blocs, en secondes. */
  targetBlockTime: 60,
  halvingInterval: 210_000,
  /** Difficulté = nombre moyen de hashes nécessaires pour trouver un bloc. */
  initialDifficulty: 2_000_000,
  minDifficulty: 1_000,
  /** Nombre de blocs utilisés pour réajuster la difficulté. */
  difficultyWindow: 10,
  /** Variation max de la difficulté à chaque réajustement (facteur). */
  maxAdjustFactor: 4,
  /** Frais minimum en unités (1 unité = 10^-decimals NVC). */
  minFee: 1_000,
  maxTxPerBlock: 500,
  /** Tolérance d'horodatage dans le futur, en secondes. */
  maxFutureDrift: 120,
  genesisTimestamp: 1767225600000,
  genesisMessage: 'NovaCoin genesis — experimental, not audited',
  addressPrefix: 'nvc',
};

export type ChainConfig = typeof CONFIG;

export const UNIT = (c: { decimals: number }) => 10n ** BigInt(c.decimals);
