/**
 * Browser composition root. Wires the repository ports to their adapters
 * (in-memory seed API for this demo; HttpApiClient in production), builds the
 * application-layer JourneyService, and renders whatever view it returns.
 *
 * This is the only place that touches the DOM. It dispatches user intents to
 * the application layer and re-renders the resulting JourneyView — it holds
 * no business rules and no domain state.
 */

import type { CheckoutInput } from '../application/journey-service';
import { JourneyService } from '../application/journey-service';
import type { JourneyView } from '../application/journey-view';
import { ConfiguratorService } from '../domain/configurator/configurator-service';
import { EnquiryService } from '../domain/enquiry/enquiry-service';
import { DealerApiRepository } from '../infrastructure/api/dealer-api-repository';
import { createSeedApi } from '../infrastructure/api/seed-api';
import { VehicleCatalogApiRepository } from '../infrastructure/api/vehicle-catalog-api-repository';
import { render } from './render';

async function bootstrap(): Promise<void> {
  // Ports & adapters: in production, point the same ports at real HTTP endpoints:
  //   const api = new HttpApiClient({ baseUrl: 'https://catalog.api.aurora.example', fetch: globalThis.fetch });
  const api = createSeedApi();
  const catalog = new VehicleCatalogApiRepository(api);
  const dealers = new DealerApiRepository(api);
  const newId = (): string => crypto.randomUUID();
  const configurator = new ConfiguratorService({ idFactory: newId });
  const enquiry = new EnquiryService({ dealers, idFactory: newId });

  const journey = new JourneyService({ catalog, dealers, configurator, enquiry });
  const app = document.getElementById('app');
  if (!app) throw new Error('Missing #app element');

  const show = (next: JourneyView | Promise<JourneyView>): void => {
    void Promise.resolve(next).then((view) => {
      app.innerHTML = render(view);
      window.scrollTo({ top: 0 });
    });
  };

  document.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    switch (target.dataset.action) {
      case 'configure':
        show(journey.configure(target.dataset.sku ?? ''));
        break;
      case 'save':
        show(journey.saveToCart());
        break;
      case 'catalog':
        show(journey.addAnotherVehicle());
        break;
      case 'to-dealer':
        show(journey.continueToDealer());
        break;
      case 'dealer':
        show(journey.chooseDealer(target.dataset.id ?? ''));
        break;
      case 'checkout':
        show(journey.continueToCheckout());
        break;
      case 'restart':
        show(journey.start());
        break;
      default:
        break;
    }
  });

  document.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.action !== 'toggle') return;
    show(journey.toggleOption(input.dataset.code ?? ''));
  });

  document.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement;
    if (form.dataset.action !== 'submit-enquiry') return;
    event.preventDefault();
    const data = new FormData(form);
    const input: CheckoutInput = {
      name: String(data.get('name') ?? ''),
      email: String(data.get('email') ?? ''),
      phone: String(data.get('phone') ?? ''),
    };
    show(journey.submitEnquiry(input));
  });

  show(await journey.start());
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  const app = document.getElementById('app');
  if (app) app.innerHTML = '<p class="fatal">The Aurora Atelier failed to start.</p>';
});
