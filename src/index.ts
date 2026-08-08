// ---- Shared primitives -----------------------------------------------------

export type {
  ConfigurationFinalized,
  ConfigurationOptionDeselected,
  ConfigurationOptionSelected,
  ConfigurationSnapshot,
} from './domain/configurator/configuration';
export { Configuration } from './domain/configurator/configuration';
export type { ConfigurationReport } from './domain/configurator/configuration-report';
export type { ConfiguratorServiceDeps } from './domain/configurator/configurator-service';
export { ConfiguratorService } from './domain/configurator/configurator-service';
export type { ConstraintViolation, OptionConstraint } from './domain/configurator/constraints';
export {
  evaluateAll,
  evaluateConstraints,
  evaluateGroupCardinality,
} from './domain/configurator/constraints';
export type { PriceBreakdown, PriceLine } from './domain/configurator/price-calculator';
export { calculatePrice } from './domain/configurator/price-calculator';
export type { OptionGroup, VehicleDefinitionInput } from './domain/configurator/vehicle';
// ---- Configurator ----------------------------------------------------------
export { Option, VehicleDefinition } from './domain/configurator/vehicle';
export type { VehicleCatalogRepository } from './domain/configurator/vehicle-catalog-repository';
export type { DomainEvent, EventPublisher } from './domain/shared/entity';
export { AggregateRoot, Entity, noopPublisher } from './domain/shared/entity';
export { DomainError } from './domain/shared/errors';
export type { Currency } from './domain/shared/money';
export { Money } from './domain/shared/money';
export { fail, isOk, mapOk, ok, Result, unwrap } from './domain/shared/result';
export {
  isoWeekday,
  minutesOfDay,
  parseTimeOfDay,
  startOfLocalDay,
  TimeSlot,
} from './domain/shared/time-slot';
export type { VINValidationFailure } from './domain/shared/vin';
export { computeCheckDigit, VIN } from './domain/shared/vin';

// ---- Showroom --------------------------------------------------------------
export type {
  CartCustomer,
  CartDealerSelected,
  CartLine,
  CartLineAdded,
  CartStatus,
  CartSubmission,
  CartSubmitted,
} from './domain/showroom/cart';
export { Cart } from './domain/showroom/cart';
export { Customer } from './domain/showroom/customer';
export { Dealer } from './domain/showroom/dealer';
export type { DealerRepository } from './domain/showroom/dealer-repository';
export type { EnquirySubmitted } from './domain/showroom/enquiry';
export { Enquiry } from './domain/showroom/enquiry';
export type { EnquiryServiceDeps } from './domain/showroom/enquiry-service';
export { EnquiryService } from './domain/showroom/enquiry-service';
export type {
  InventoryAdded,
  InventoryItemInput,
  InventoryRemoved,
  InventoryStatusChanged,
  VehicleStatus,
} from './domain/showroom/inventory';
export { InventoryItem, Showroom } from './domain/showroom/inventory';
export type { OrderStatus, OrderStatusChanged } from './domain/showroom/purchase-order';
export { PurchaseOrder } from './domain/showroom/purchase-order';
export type { ReservationStatus, ReservationStatusChanged } from './domain/showroom/reservation';
export { Reservation } from './domain/showroom/reservation';
export type {
  CustomerRegistered,
  ShowroomPolicy,
  ShowroomServiceDeps,
  TestDrivePolicy,
} from './domain/showroom/showroom-service';
export { DEFAULT_SHOWROOM_POLICY, ShowroomService } from './domain/showroom/showroom-service';
export type { TestDriveStatus, TestDriveStatusChanged } from './domain/showroom/test-drive';
export { TestDriveBooking } from './domain/showroom/test-drive';

// ---- Infrastructure: API adapters (ports & adapters) -----------------------
export type { ApiClient } from './infrastructure/api/api-client';
export { ApiError, HttpApiClient, isNotFound } from './infrastructure/api/api-client';
export { DealerApiRepository } from './infrastructure/api/dealer-api-repository';
export type {
  DealerDto,
  DealerPayload,
  VehicleCatalogPayload,
  VehicleDto,
} from './infrastructure/api/dto';
export {
  parseDealer,
  parseDealerPayload,
  parseVehicle,
  parseVehicleCatalogPayload,
  toConstraint,
  toDealer,
  toMoney,
  toVehicleDefinition,
} from './infrastructure/api/mappers';
export { VehicleCatalogApiRepository } from './infrastructure/api/vehicle-catalog-api-repository';
