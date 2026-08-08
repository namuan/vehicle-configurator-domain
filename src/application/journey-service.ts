import type { Configuration } from '../domain/configurator/configuration';
import type { ConfiguratorService } from '../domain/configurator/configurator-service';
import type { VehicleDefinition } from '../domain/configurator/vehicle';
import type { VehicleCatalogRepository } from '../domain/configurator/vehicle-catalog-repository';
import type { Cart } from '../domain/enquiry/cart';
import type { Dealer } from '../domain/enquiry/dealer';
import type { DealerRepository } from '../domain/enquiry/dealer-repository';
import type { EnquiryService } from '../domain/enquiry/enquiry-service';
import { EMAIL_PATTERN } from '../domain/shared/customer';
import {
  type CheckoutFormView,
  cartLinesToView,
  cartToStep,
  cartTotalText,
  configurationToStep,
  type DoneStep,
  fmtMoney,
  type JourneyView,
  type Notice,
  vehicleToCard,
} from './journey-view';

/**
 * Application-layer facade for the buyer journey. Each method is one use case
 * ("configure this vehicle", "save to cart", "submit the enquiry") and returns
 * an immutable JourneyView for the UI to render.
 *
 * DDD layering: this service orchestrates the domain (ConfiguratorService,
 * EnquiryService) and the repository ports; it owns no persistence and the UI
 * never talks to the domain directly. Business failures are mapped into
 * `notice`s / form errors on the view — the UI only renders state.
 */
export interface JourneyDeps {
  readonly catalog: VehicleCatalogRepository;
  readonly dealers: DealerRepository;
  readonly configurator: ConfiguratorService;
  readonly enquiry: EnquiryService;
}

export interface CheckoutInput {
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
}

type Mode = 'catalog' | 'configure' | 'cart' | 'dealer' | 'checkout' | 'done';

export class JourneyService {
  private vehicles: readonly VehicleDefinition[] = [];
  private dealerList: readonly Dealer[] = [];
  private current?: Configuration;
  private cart?: Cart;
  private selectedDealer?: Dealer;
  private form: CheckoutFormView = { name: '', email: '', phone: '', errors: {} };
  private doneView?: DoneStep;
  private notice?: Notice;
  private mode: Mode = 'catalog';

  constructor(private readonly deps: JourneyDeps) {}

  /** Loads catalog + dealers through the ports and shows the showroom floor. */
  async start(): Promise<JourneyView> {
    this.vehicles = await this.deps.catalog.findAll();
    this.dealerList = await this.deps.dealers.findAll();
    this.resetSession();
    return this.catalogView();
  }

  /** Opens the configurator for a vehicle from the catalog. */
  configure(sku: string): JourneyView {
    const vehicle = this.vehicles.find((candidate) => candidate.sku === sku);
    if (!vehicle) {
      return this.withNotice(this.stepView(), 'error', `Vehicle "${sku}" is not in the catalog`);
    }
    this.current = this.deps.configurator.createConfiguration(vehicle);
    this.mode = 'configure';
    return this.configureView(this.current);
  }

  /** Selects or deselects an option; single-select groups switch their choice. */
  toggleOption(optionCode: string): JourneyView {
    const configuration = this.current;
    if (!configuration || this.mode !== 'configure') {
      return this.withNotice(this.stepView(), 'error', 'No vehicle is being configured');
    }
    if (configuration.hasOption(optionCode)) {
      // Cannot fail: the option is selected and the build is not finalized.
      this.deps.configurator.deselectOption(configuration, optionCode);
      return this.configureView(configuration);
    }
    const option = configuration.vehicle.optionByCode(optionCode);
    if (!option) {
      return this.noticeResult(`Option "${optionCode}" is not offered on this vehicle`);
    }
    const group = configuration.vehicle.groupByCode(option.groupCode);
    if (group && group.maxSelections === 1) {
      for (const selected of configuration.selectedOptions()) {
        if (selected.groupCode === group.code && selected.code !== optionCode) {
          // Cannot fail: the selected option exists and the build is not finalized.
          this.deps.configurator.deselectOption(configuration, selected.code);
        }
      }
    }
    // Cannot fail: the option exists, is not yet selected, and the build is not finalized.
    this.deps.configurator.selectOption(configuration, optionCode);
    return this.configureView(configuration);
  }

  /** Finalizes the build and saves it to the cart, then shows the cart. */
  saveToCart(): JourneyView {
    const configuration = this.current;
    if (!configuration || this.mode !== 'configure') {
      return this.withNotice(this.stepView(), 'error', 'Nothing has been configured yet');
    }
    const finalized = this.deps.configurator.finalize(configuration);
    if (!finalized.ok) return this.noticeResult(finalized.error.message);
    if (!this.cart) this.cart = this.deps.enquiry.createCart();
    // Cannot fail: the build was just finalized and the cart is active.
    this.deps.enquiry.addToCart(this.cart, configuration);
    this.mode = 'cart';
    this.current = undefined;
    return this.cartView(this.cart);
  }

  /** Returns to the showroom floor to configure another vehicle. */
  addAnotherVehicle(): JourneyView {
    this.mode = 'catalog';
    return this.withNotice(
      this.catalogView(),
      'info',
      'Back in the showroom — configure another vehicle',
    );
  }

  /** Enters dealer selection from the cart step. */
  continueToDealer(): JourneyView {
    if (!this.cart || this.mode !== 'cart') {
      return this.withNotice(this.stepView(), 'error', 'Save a vehicle to the cart first');
    }
    this.mode = 'dealer';
    return this.dealerView();
  }

  /** Picks a dealer from the port; only a real dealer can be selected. */
  async chooseDealer(dealerId: string): Promise<JourneyView> {
    const cart = this.cart;
    if (!cart || (this.mode !== 'cart' && this.mode !== 'dealer')) {
      return this.withNotice(this.stepView(), 'error', 'Save a vehicle to the cart first');
    }
    const dealer = this.dealerList.find((candidate) => candidate.id === dealerId);
    if (!dealer) {
      return this.withNotice(this.stepView(), 'error', `Dealer "${dealerId}" is not available`);
    }
    const chosen = await this.deps.enquiry.selectDealer(cart, dealer.id);
    if (!chosen.ok) return this.noticeResult(chosen.error.message);
    this.selectedDealer = dealer;
    this.mode = 'dealer';
    return this.dealerView();
  }

  /** Moves from dealer selection to the personal-details step. */
  continueToCheckout(): JourneyView {
    const cart = this.cart;
    const dealer = this.selectedDealer;
    if (!cart || !dealer) {
      return this.withNotice(this.stepView(), 'error', 'Choose a dealer first');
    }
    this.mode = 'checkout';
    return this.checkoutView(cart, dealer);
  }

  /** Validates contact details, creates the customer, and submits the enquiry. */
  async submitEnquiry(input: CheckoutInput): Promise<JourneyView> {
    const cart = this.cart;
    const dealer = this.selectedDealer;
    if (!cart || !dealer || this.mode !== 'checkout') {
      return this.withNotice(this.stepView(), 'error', 'The cart has not reached the enquiry step');
    }
    const name = input.name.trim();
    const email = input.email.trim();
    const phone = input.phone?.trim() ?? '';
    const errors: CheckoutFormView['errors'] = {};
    if (!name) errors.name = 'Please enter your name';
    if (!EMAIL_PATTERN.test(email)) errors.email = 'Please enter a valid email address';
    this.form = { name, email, phone, errors };
    if (Object.keys(errors).length > 0) return this.checkoutView(cart, dealer);

    // The domain re-validates every field inside Customer.create; the checks
    // above match its invariants, so this cannot throw for validated input.
    const customer = this.deps.enquiry.createCustomer(
      name,
      email,
      phone === '' ? undefined : phone,
    );

    const submitted = await this.deps.enquiry.submit(cart, dealer.id, customer);
    if (!submitted.ok) return this.noticeResult(submitted.error.message);

    const submission = submitted.value.submission;
    const doneView: DoneStep = {
      kind: 'done',
      dealerName: dealer.name,
      customerName: submission.customer.name,
      email: submission.customer.email,
      lines: cartLinesToView(submission.lines, this.vehicles),
      total: fmtMoney(submission.total),
      submittedAt: submission.submittedAt.toISOString().replace('T', ' ').slice(0, 16),
    };
    this.doneView = doneView;
    this.mode = 'done';
    return doneView;
  }

  // --- View builders --------------------------------------------------------

  private catalogView(): JourneyView {
    return { kind: 'catalog', vehicles: this.vehicles.map(vehicleToCard), ...this.noticeField() };
  }

  private configureView(configuration: Configuration): JourneyView {
    return { ...configurationToStep(configuration), ...this.noticeField() };
  }

  private cartView(cart: Cart): JourneyView {
    return { ...cartToStep(cart, this.vehicles), ...this.noticeField() };
  }

  private dealerView(): JourneyView {
    return {
      kind: 'dealer',
      dealers: this.dealerList.map((dealer) => ({
        id: dealer.id,
        name: dealer.name,
        location: dealer.location,
      })),
      selectedDealerId: this.selectedDealer?.id,
      ...this.noticeField(),
    };
  }

  private checkoutView(cart: Cart, dealer: Dealer): JourneyView {
    return {
      kind: 'checkout',
      dealer: { id: dealer.id, name: dealer.name, location: dealer.location },
      lines: cartLinesToView(cart.lines(), this.vehicles),
      total: cartTotalText(cart),
      form: this.form,
      ...this.noticeField(),
    };
  }

  /** The current step's view, used to render notices on failed use cases. */
  private stepView(): JourneyView {
    if (this.doneView) return this.doneView;
    if (this.mode === 'configure' && this.current) return this.configureView(this.current);
    if (this.mode === 'dealer') return this.dealerView();
    if (this.mode === 'checkout' && this.selectedDealer && this.cart) {
      return this.checkoutView(this.cart, this.selectedDealer);
    }
    if (this.cart) return this.cartView(this.cart);
    return this.catalogView();
  }

  private noticeResult(message: string): JourneyView {
    return this.withNotice(this.stepView(), 'error', message);
  }

  private withNotice(view: JourneyView, kind: Notice['kind'], message: string): JourneyView {
    this.notice = { kind, message };
    return { ...view, notice: this.notice };
  }

  private noticeField(): { notice?: Notice } {
    const notice = this.notice;
    this.notice = undefined;
    return notice ? { notice } : {};
  }

  private resetSession(): void {
    this.current = undefined;
    this.cart = undefined;
    this.selectedDealer = undefined;
    this.doneView = undefined;
    this.form = { name: '', email: '', phone: '', errors: {} };
    this.notice = undefined;
    this.mode = 'catalog';
  }
}
