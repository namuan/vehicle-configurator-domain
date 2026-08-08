import type { JourneyView } from '../application/journey-view';

/**
 * UI layer: renders a JourneyView into HTML. Pure function — no DOM access,
 * no event handling, no business rules. The browser bootstrap (main.ts) owns
 * the DOM and dispatches intents; this module only turns state into markup.
 */

const STEP_ORDER: Readonly<Record<JourneyView['kind'], number>> = {
  catalog: 1,
  configure: 2,
  cart: 3,
  dealer: 4,
  checkout: 5,
  done: 6,
};

const STEP_LABELS: readonly [string, string, string, string, string] = [
  'Showroom',
  'Configure',
  'Cart',
  'Dealer',
  'Details',
];

export function render(view: JourneyView): string {
  return `<div class="journey">
    ${progressHtml(view.kind)}
    ${noticeHtml(view.notice)}
    <main class="journey__body">${stepBody(view)}</main>
  </div>`;
}

function progressHtml(kind: JourneyView['kind']): string {
  const current = STEP_ORDER[kind];
  const items = STEP_LABELS.map((label, index) => {
    const position = index + 1;
    const state = current > position ? 'is-done' : current === position ? 'is-active' : '';
    return `<li class="step ${state}"><span class="step__num">${position}</span><span class="step__label">${label}</span></li>`;
  }).join('');
  return `<ol class="progress">${items}</ol>`;
}

function stepBody(view: JourneyView): string {
  switch (view.kind) {
    case 'catalog':
      return catalogHtml(view.vehicles);
    case 'configure':
      return configureHtml(view);
    case 'cart':
      return cartHtml(view.lines, view.total, view.count);
    case 'dealer':
      return dealerHtml(view.dealers, view.selectedDealerId);
    case 'checkout':
      return checkoutHtml(view);
    case 'done':
      return doneHtml(view);
  }
}

// --- Steps ------------------------------------------------------------------

function catalogHtml(
  vehicles: readonly {
    sku: string;
    title: string;
    modelYear: number;
    basePrice: string;
    deliveryCharge: string;
    optionCount: number;
  }[],
): string {
  const cards = vehicles
    .map(
      (vehicle) => `
    <article class="vehicle-card">
      <div class="vehicle-card__year">${vehicle.modelYear}</div>
      <h3 class="vehicle-card__title">${esc(vehicle.title)}</h3>
      <p class="vehicle-card__price">from <strong>${vehicle.basePrice}</strong></p>
      <p class="vehicle-card__meta">${vehicle.deliveryCharge} delivery · ${vehicle.optionCount} options</p>
      <button class="btn btn--primary" data-action="configure" data-sku="${escAttr(vehicle.sku)}">Configure</button>
    </article>`,
    )
    .join('');
  return `
    <section class="step-catalog">
      <header class="step-head">
        <h2>Choose your Aurora</h2>
        <p class="step-head__lead">Every build starts here. Pick a model, then make it yours.</p>
      </header>
      <div class="vehicle-grid">${cards}</div>
    </section>`;
}

function configureHtml(view: Extract<JourneyView, { kind: 'configure' }>): string {
  const groups = view.groups
    .map((group) => {
      const options = group.options
        .map((option) => {
          const inputType = group.single ? 'radio' : 'checkbox';
          const checked = option.selected ? ' checked' : '';
          const selectedClass = option.selected ? ' is-selected' : '';
          return `
        <label class="opt${selectedClass}">
          <input type="${inputType}" name="${escAttr(group.code)}" data-action="toggle" data-code="${escAttr(option.code)}"${checked}>
          <span class="opt__name">${esc(option.name)}</span>
          <span class="opt__price">${option.price}</span>
        </label>`;
        })
        .join('');
      return `
      <fieldset class="opt-group">
        <legend class="opt-group__legend">${esc(group.name)} <span class="opt-group__hint">${esc(group.hint)}</span></legend>
        ${options}
      </fieldset>`;
    })
    .join('');

  const violations = view.violations
    .map((message) => `<li class="violation">${esc(message)}</li>`)
    .join('');
  const priceLines = view.pricing.lines
    .map((line) => `<tr><td>${esc(line.name)}</td><td class="num">${line.price}</td></tr>`)
    .join('');
  const saveDisabled = view.canFinalize ? '' : ' disabled';

  return `
    <section class="step-configure">
      <header class="step-head">
        <h2>${esc(view.vehicleTitle)}</h2>
        <p class="step-head__lead">Select your options — the price updates as you build.</p>
      </header>
      <div class="configure-layout">
        <div class="configure-groups">${groups}</div>
        <aside class="price-card">
          <div class="price-card__title">Your build</div>
          <table class="price-table">
            <tr><td>MSRP</td><td class="num">${view.pricing.basePrice}</td></tr>
            <tr><td>Delivery charge</td><td class="num">${view.pricing.deliveryCharge}</td></tr>
            ${priceLines}
            <tr class="price-table__subtotal"><td>Options</td><td class="num">${view.pricing.optionsTotal}</td></tr>
            <tr class="price-table__total"><td>Total</td><td class="num">${view.pricing.total}</td></tr>
          </table>
          ${view.violations.length > 0 ? `<ul class="violations">${violations}</ul>` : ''}
          <div class="price-card__actions">
            <button class="btn btn--primary" data-action="save"${saveDisabled}>Save to cart</button>
            <button class="btn btn--ghost" data-action="catalog">Cancel</button>
          </div>
        </aside>
      </div>
    </section>`;
}

function cartHtml(
  lines: readonly { sku: string; title: string; total: string; optionNames: readonly string[] }[],
  total: string,
  count: number,
): string {
  const rows = lines
    .map((line) => {
      const options =
        line.optionNames.length > 0
          ? line.optionNames.map((name) => `<span class="chip">${esc(name)}</span>`).join('')
          : '<span class="chip chip--empty">no options</span>';
      return `
      <li class="cart-line">
        <div class="cart-line__info">
          <div class="cart-line__title">${esc(line.title)}</div>
          <div class="cart-line__options">${options}</div>
        </div>
        <div class="cart-line__total">${line.total}</div>
      </li>`;
    })
    .join('');
  return `
    <section class="step-cart">
      <header class="step-head">
        <h2>Your cart</h2>
        <p class="step-head__lead">${count} vehicle${count === 1 ? '' : 's'} ready for enquiry.</p>
      </header>
      <ul class="cart-lines">${rows}</ul>
      <div class="cart-summary">
        <div class="cart-summary__total">Cart total <strong>${total}</strong></div>
        <div class="cart-summary__actions">
          <button class="btn btn--ghost" data-action="catalog">Add another vehicle</button>
          <button class="btn btn--primary" data-action="to-dealer">Choose a dealer</button>
        </div>
      </div>
    </section>`;
}

function dealerHtml(
  dealers: readonly { id: string; name: string; location: string }[],
  selectedDealerId?: string,
): string {
  const cards = dealers
    .map((dealer) => {
      const selected = dealer.id === selectedDealerId;
      return `
      <label class="dealer-card${selected ? ' is-selected' : ''}">
        <input type="radio" name="dealer" data-action="dealer" data-id="${escAttr(dealer.id)}"${selected ? ' checked' : ''}>
        <span class="dealer-card__name">${esc(dealer.name)}</span>
        <span class="dealer-card__location">${esc(dealer.location)}</span>
      </label>`;
    })
    .join('');
  const disabled = selectedDealerId ? '' : ' disabled';
  return `
    <section class="step-dealer">
      <header class="step-head">
        <h2>Choose a dealer</h2>
        <p class="step-head__lead">Your enquiry goes straight to the dealership you pick.</p>
      </header>
      <div class="dealer-grid">${cards}</div>
      <div class="step-actions">
        <button class="btn btn--primary" data-action="checkout"${disabled}>Continue to details</button>
      </div>
    </section>`;
}

function checkoutHtml(view: Extract<JourneyView, { kind: 'checkout' }>): string {
  const lines = view.lines
    .map(
      (line) =>
        `<li class="summary-line"><span>${esc(line.title)}</span><span class="num">${line.total}</span></li>`,
    )
    .join('');
  const fieldError = (field: 'name' | 'email' | 'phone'): string => {
    const message = view.form.errors[field];
    return message ? `<span class="field-error">${esc(message)}</span>` : '';
  };
  const errorClass = (field: 'name' | 'email' | 'phone'): string =>
    view.form.errors[field] ? ' has-error' : '';
  return `
    <section class="step-checkout">
      <header class="step-head">
        <h2>Your details</h2>
        <p class="step-head__lead">Sending to <strong>${esc(view.dealer.name)}</strong> — ${esc(view.dealer.location)}.</p>
      </header>
      <div class="checkout-layout">
        <form class="checkout-form" data-action="submit-enquiry" novalidate>
          <label class="field${errorClass('name')}">
            <span class="field__label">Full name</span>
            <input name="name" value="${escAttr(view.form.name)}" placeholder="Ada Lovelace" autocomplete="name">
            ${fieldError('name')}
          </label>
          <label class="field${errorClass('email')}">
            <span class="field__label">Email</span>
            <input name="email" type="email" value="${escAttr(view.form.email)}" placeholder="ada@example.com" autocomplete="email">
            ${fieldError('email')}
          </label>
          <label class="field${errorClass('phone')}">
            <span class="field__label">Phone <span class="field__optional">(optional)</span></span>
            <input name="phone" type="tel" value="${escAttr(view.form.phone)}" placeholder="+1 555 0100" autocomplete="tel">
            ${fieldError('phone')}
          </label>
          <button class="btn btn--primary" type="submit">Submit enquiry</button>
        </form>
        <aside class="summary-card">
          <div class="summary-card__title">Enquiry summary</div>
          <ul class="summary-lines">${lines}</ul>
          <div class="summary-card__total">Total <strong>${view.total}</strong></div>
        </aside>
      </div>
    </section>`;
}

function doneHtml(view: Extract<JourneyView, { kind: 'done' }>): string {
  const lines = view.lines
    .map(
      (line) =>
        `<li class="summary-line"><span>${esc(line.title)}</span><span class="num">${line.total}</span></li>`,
    )
    .join('');
  return `
    <section class="step-done">
      <div class="done-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="44" height="44"><path d="M4 12.5 L10 18.5 L20 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <h2>Enquiry sent</h2>
      <p class="step-head__lead">${esc(view.customerName)} — your enquiry for ${view.lines.length} vehicle${view.lines.length === 1 ? '' : 's'} is on its way to <strong>${esc(view.dealerName)}</strong>.</p>
      <ul class="summary-lines summary-lines--done">${lines}</ul>
      <div class="summary-card__total">Total <strong>${view.total}</strong></div>
      <p class="done-meta">Submitted ${view.submittedAt} · ${esc(view.email)}</p>
      <div class="step-actions">
        <button class="btn btn--ghost" data-action="restart">Start over</button>
      </div>
    </section>`;
}

// --- Shared bits ------------------------------------------------------------

function noticeHtml(notice: JourneyView['notice']): string {
  if (!notice) return '';
  return `<div class="notice notice--${notice.kind}" role="alert">${esc(notice.message)}</div>`;
}

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escAttr(value: string): string {
  return esc(value);
}
