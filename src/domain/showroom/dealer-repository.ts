import type { Dealer } from './dealer';

/**
 * Port (repository interface) for reading independent dealers. Implemented
 * by infrastructure adapters; the domain never creates or seeds dealers.
 */
export interface DealerRepository {
  findAll(): Promise<readonly Dealer[]>;
  findById(id: string): Promise<Dealer | undefined>;
}
