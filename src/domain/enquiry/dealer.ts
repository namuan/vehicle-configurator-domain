import { Entity } from '../shared/entity';
import { DomainError } from '../shared/errors';

/** An independent retail partner that receives customer enquiries. */
export class Dealer extends Entity<string> {
  readonly name: string;
  readonly location: string;

  constructor(id: string, name: string, location: string) {
    super(id);
    if (!name.trim()) {
      throw new DomainError('DEALER.INVALID_NAME', 'Dealer name must not be empty');
    }
    if (!location.trim()) {
      throw new DomainError('DEALER.INVALID_LOCATION', 'Dealer location must not be empty');
    }
    this.name = name;
    this.location = location;
  }
}
