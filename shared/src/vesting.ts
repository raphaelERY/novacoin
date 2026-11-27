import { UNIT, type ChainConfig } from './config';

/**
 * Part du premine encore bloquée à l'instant `at` (ms). Règle de consensus, activée à vestingStart :
 * avant cette date rien n'est bloqué (les opérations passées restent valides) ; à partir de cette date,
 * vestingPerPeriod NVC sont libérés au début de chaque période de vestingPeriodDays jours.
 * Utilise l'horodatage du bloc (et non l'horloge locale) pour que tous les nœuds soient d'accord.
 */
export function lockedPremine(cfg: ChainConfig, at: number): bigint {
  const total = BigInt(cfg.premineAmount) * UNIT(cfg);
  if (total === 0n || cfg.vestingPerPeriod <= 0 || at < cfg.vestingStart) return 0n;
  const periods = Math.floor((at - cfg.vestingStart) / (cfg.vestingPeriodDays * 86_400_000)) + 1; // 1re tranche dès le début
  const unlocked = BigInt(cfg.vestingPerPeriod) * UNIT(cfg) * BigInt(periods);
  return unlocked >= total ? 0n : total - unlocked;
}
