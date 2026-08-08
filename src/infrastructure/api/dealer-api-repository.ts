import type { Dealer } from '../../domain/showroom/dealer';
import type { DealerRepository } from '../../domain/showroom/dealer-repository';
import { type ApiClient, isNotFound } from './api-client';
import { parseDealer, parseDealerPayload, toDealer } from './mappers';

/** Adapter: reads dealers over the ApiClient (typically HTTP). */
export class DealerApiRepository implements DealerRepository {
  constructor(private readonly api: ApiClient) {}

  async findAll(): Promise<readonly Dealer[]> {
    const payload = parseDealerPayload(await this.api.get('/dealers'));
    return payload.dealers.map(toDealer);
  }

  async findById(id: string): Promise<Dealer | undefined> {
    try {
      const dto = parseDealer(await this.api.get(`/dealers/${encodeURIComponent(id)}`));
      return toDealer(dto);
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }
}
