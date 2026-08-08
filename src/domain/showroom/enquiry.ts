import type { DomainEvent } from '../shared/entity';
import { AggregateRoot } from '../shared/entity';
import type { CartSubmission } from './cart';

export interface EnquirySubmitted extends DomainEvent {
  readonly type: 'enquiry.submitted';
  readonly dealerId: string;
  readonly cartId: string;
}

/**
 * A dealer-facing record of a submitted vehicle enquiry. It intentionally
 * stops before sales fulfilment: the dealer may handle the enquiry elsewhere.
 */
export class Enquiry extends AggregateRoot<string> {
  readonly dealerId: string;
  readonly submission: CartSubmission;
  readonly submittedAt: Date;

  constructor(id: string, submission: CartSubmission) {
    super(id);
    this.dealerId = submission.dealerId;
    this.submission = submission;
    this.submittedAt = submission.submittedAt;
    this.record({
      type: 'enquiry.submitted',
      aggregateId: id,
      occurredAt: submission.submittedAt,
      dealerId: submission.dealerId,
      cartId: submission.cartId,
    });
  }
}
