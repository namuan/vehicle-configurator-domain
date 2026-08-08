import { Entity } from '../shared/entity';
import { DomainError } from '../shared/errors';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A customer who can book test drives, reserve vehicles and place orders. */
export class Customer extends Entity<string> {
  readonly name: string;
  readonly email: string;
  readonly phone?: string;

  private constructor(id: string, name: string, email: string, phone?: string) {
    super(id);
    this.name = name;
    this.email = email;
    this.phone = phone;
  }

  static create(id: string, name: string, email: string, phone?: string): Customer {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone?.trim();

    if (!trimmedName) {
      throw new DomainError('CUSTOMER.INVALID_NAME', 'Customer name must not be empty');
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      throw new DomainError(
        'CUSTOMER.INVALID_EMAIL',
        `"${trimmedEmail}" is not a valid email address`,
        { email: trimmedEmail },
      );
    }
    if (trimmedPhone !== undefined && !trimmedPhone) {
      throw new DomainError('CUSTOMER.INVALID_PHONE', 'Phone must not be empty');
    }
    return new Customer(id, trimmedName, trimmedEmail, trimmedPhone);
  }
}
