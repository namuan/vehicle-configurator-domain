import { Configuration } from './configuration';
import type { ConfigurationReport } from './configuration-report';
import type { VehicleDefinition } from './vehicle';
import type { DomainEvent, EventPublisher } from '../shared/entity';
import { noopPublisher } from '../shared/entity';
import type { AggregateRoot } from '../shared/entity';
import { Result } from '../shared/result';

export interface ConfiguratorServiceDeps {
  /** Generates aggregate ids; defaults to a random uuid-style id. */
  readonly idFactory?: () => string;
  /** Clock used for event timestamps; defaults to the system clock. */
  readonly now?: () => Date;
  /** Receives drained events; defaults to a no-op publisher. */
  readonly publisher?: EventPublisher;
}

const defaultIdFactory = (): string => {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `cfg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Application service for the configurator. Thin orchestration over the
 * `Configuration` aggregate: wires ids/clock, delegates state changes, and
 * publishes the events the aggregate recorded.
 */
export class ConfiguratorService {
  constructor(private readonly deps: ConfiguratorServiceDeps = {}) {}

  createConfiguration(vehicle: VehicleDefinition): Configuration {
    const now = this.deps.now ?? (() => new Date());
    const id = (this.deps.idFactory ?? defaultIdFactory)();
    return Configuration.create(id, vehicle, now);
  }

  selectOption(configuration: Configuration, optionCode: string): Result<Configuration> {
    const result = configuration.select(optionCode);
    this.publish(configuration);
    return result;
  }

  deselectOption(configuration: Configuration, optionCode: string): Result<Configuration> {
    const result = configuration.deselect(optionCode);
    this.publish(configuration);
    return result;
  }

  report(configuration: Configuration): ConfigurationReport {
    const violations = configuration.constraintViolations();
    return {
      isValid: violations.length === 0,
      violations,
      totalPrice: configuration.totalPrice(),
    };
  }

  finalize(configuration: Configuration): Result<Configuration> {
    const result = configuration.finalize();
    this.publish(configuration);
    return result;
  }

  private publish(...roots: ReadonlyArray<AggregateRoot<string> | undefined>): void {
    const events: DomainEvent[] = [];
    for (const root of roots) {
      if (root) events.push(...root.drainEvents());
    }
    if (events.length > 0) {
      (this.deps.publisher ?? noopPublisher).publish(events);
    }
  }
}
