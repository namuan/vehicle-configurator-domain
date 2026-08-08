// ---- Shared primitives -----------------------------------------------------
export { DomainError } from './domain/shared/errors';
export { Result, ok, fail, isOk, unwrap, mapOk } from './domain/shared/result';
export { Money } from './domain/shared/money';
export type { Currency } from './domain/shared/money';
export { VIN, computeCheckDigit } from './domain/shared/vin';
export type { VINValidationFailure } from './domain/shared/vin';
export { Entity, AggregateRoot, noopPublisher } from './domain/shared/entity';
export type { DomainEvent, EventPublisher } from './domain/shared/entity';
export { TimeSlot, minutesOfDay, parseTimeOfDay, startOfLocalDay, isoWeekday } from './domain/shared/time-slot';

// ---- Configurator ----------------------------------------------------------
export { VehicleDefinition, Option } from './domain/configurator/vehicle';
export type { OptionGroup, VehicleDefinitionInput } from './domain/configurator/vehicle';
export { evaluateAll, evaluateConstraints, evaluateGroupCardinality } from './domain/configurator/constraints';
export type { OptionConstraint, ConstraintViolation } from './domain/configurator/constraints';
export { calculatePrice } from './domain/configurator/price-calculator';
export type { PriceBreakdown, PriceLine } from './domain/configurator/price-calculator';
export { Configuration } from './domain/configurator/configuration';
export type {
  ConfigurationSnapshot,
  ConfigurationOptionSelected,
  ConfigurationOptionDeselected,
  ConfigurationFinalized,
} from './domain/configurator/configuration';
export { ConfiguratorService } from './domain/configurator/configurator-service';
export type { ConfiguratorServiceDeps } from './domain/configurator/configurator-service';
export type { ConfigurationReport } from './domain/configurator/configuration-report';

// ---- Showroom --------------------------------------------------------------
export { Customer } from './domain/showroom/customer';
export { InventoryItem, Showroom } from './domain/showroom/inventory';
export type { VehicleStatus, InventoryItemInput, InventoryAdded, InventoryRemoved, InventoryStatusChanged } from './domain/showroom/inventory';
export { TestDriveBooking } from './domain/showroom/test-drive';
export type { TestDriveStatus, TestDriveStatusChanged } from './domain/showroom/test-drive';
export { Reservation } from './domain/showroom/reservation';
export type { ReservationStatus, ReservationStatusChanged } from './domain/showroom/reservation';
export { PurchaseOrder } from './domain/showroom/purchase-order';
export type { OrderStatus, OrderStatusChanged } from './domain/showroom/purchase-order';
export { ShowroomService, DEFAULT_SHOWROOM_POLICY } from './domain/showroom/showroom-service';
export type { ShowroomPolicy, ShowroomServiceDeps, TestDrivePolicy, CustomerRegistered } from './domain/showroom/showroom-service';
