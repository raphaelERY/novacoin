import { UNIT, type ChainConfig } from './config';

/**
 * Part du premine encore bloquée à l'instant `at` (ms). Règle de consensus :
 * avant vestingStart tout est bloqué, puis 1/vestingPeriods est libéré à chaque période.
 * Utilise l'horodatage du bloc (et non l'horloge locale) pour que tous les nœuds soient d'accord.
 */
export function lockedPremine(cfg: ChainConfig, at: number): bigint {
  const total = BigInt(cfg.premineAmount) * UNIT(cfg);
  if (total === 0n || cfg.vestingPeriods <= 0) return 0n;
  const elapsed = at < cfg.vestingStart ? 0 : Math.floor((at - cfg.vestingStart) / (cfg.vestingPeriodDays * 86_400_000)) + 1;
  const left = BigInt(Math.max(0, cfg.vestingPeriods - elapsed));
  return (total * left) / BigInt(cfg.vestingPeriods);
}
