import type { TrendSignal } from '../../core/domain/types.js';

/** A permitted source of trend signals: official APIs and public feeds only. */
export interface TrendSource {
  readonly id: TrendSignal['source'];
  fetchTrends(): Promise<TrendSignal[]>;
}
