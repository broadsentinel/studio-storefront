/* ==========================================================================
   ZeroFluff Storefront Controller
   Pure vanilla JS — single source of truth: ./products.json
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    currency: 'zerofluff_currency_v1',
    votes: 'zerofluff_votes_v1',
    emails: 'zerofluff_waitlist_emails_v1'
  };

  // Replace with your live Formspree or Google Forms POST URL when ready.
  // Until replaced, votes and optional emails persist cleanly in localStorage.
  const WAITLIST_FORM_ENDPOINT = 'REPLACE_WITH_FORMSPREE_OR_GOOGLE_FORM_URL';

  const state = {
    data: null,
    currency: 'INR',
    activeTrack: 'All',
    selectedSubs: new Set(),
    votes: {},
    savedEmails: {},
    activeProductId: null,
    lastFocusedElement: null
  };

  const dom = {};

  function cacheDom() {
    dom.heroTagline = document.getElementById('hero-tagline');
    dom.ledgerTotal = document.getElementById('ledger-total-count');
    dom.ledgerLive = document.getElementById('ledger-live-count');
    dom.ledgerWaitlist = document.getElementById('ledger-waitlist-count');
    dom.flagshipPriceEls = () => document.querySelectorAll('[data-flagship-price]');
    dom.currencySwitches = document.querySelectorAll('.currency-switch');
    dom.currencyButtons = document.querySelectorAll('.currency-btn');

    dom.menuToggle = document.getElementById('menu-toggle');
    dom.mobileMenu = document.getElementById('mobile-menu');

    dom.subList = document.getElementById('subscription-list');
    dom.calcSelectedCount = document.getElementById('calc-selected-count');
    dom.calcMonthlyRate = document.getElementById('calc-monthly-rate');
    dom.calcAnnualBurn = document.getElementById('calc-annual-burn');
    dom.calcZeroRentCost = document.getElementById('calc-zerorent-cost');
    dom.calcNetSavings = document.getElementById('calc-net-savings');
    dom.calcPayback = document.getElementById('calc-payback');
    dom.calcRateNote = document.getElementById('calc-rate-note');
    dom.meterBurn = document.getElementById('meter-burn');
    dom.meterOnce = document.getElementById('meter-once');
    dom.calcSelectAll = document.getElementById('calc-select-all');
    dom.calcClearAll = document.getElementById('calc-clear-all');

    dom.flagshipMount = document.getElementById('flagship-mount');
    dom.trackFilters = document.getElementById('track-filters');
    dom.catalogGrid = document.getElementById('catalog-grid');
    dom.catalogCountLabel = document.getElementById('catalog-count-label');
    dom.leadMount = document.getElementById('lead-mount');
    dom.faqList = document.getElementById('faq-list');

    dom.modal = document.getElementById('product-modal');
    dom.modalDialog = dom.modal.querySelector('.modal-dialog');
    dom.modalBadges = document.getElementById('modal-badges');
    dom.modalBody = document.getElementById('modal-body');
    dom.modalClose = document.getElementById('modal-close');

    dom.toast = document.getElementById('toast');
  }

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  function escapeHtml(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function formatMoney(inr, usd, currency = state.currency) {
    if (currency === 'USD') {
      return `$${Number(usd).toLocaleString('en-US')}`;
    }
    return `₹${Number(inr).toLocaleString('en-IN')}`;
  }

  function getPrice(item, currency = state.currency) {
    return currency === 'USD' ? Number(item.priceUsd) : Number(item.priceInr);
  }

  function getMonthlySubPrice(sub, currency = state.currency) {
    return currency === 'USD' ? Number(sub.monthlyUsd) : Number(sub.monthlyInr);
  }

  function renderRichText(text) {
    let safe = escapeHtml(text);
    safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
    return safe;
  }

  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage unavailable (private browsing quota etc.); UI continues in memory.
    }
  }

  let toastTimer = null;
  function showToast(message) {
    clearTimeout(toastTimer);
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, 3200);
  }

  function getFlagshipProduct() {
    if (!state.data) return null;
    return (
      state.data.products.find((p) => p.featured && p.status === 'live') ||
      state.data.products.find((p) => p.status === 'live') ||
      state.data.products[0]
    );
  }

  function getVoteCount(product) {
    return Number(product.baseVotes || 0) + (state.votes[product.id] ? 1 : 0);
  }

  function hasVoted(productId) {
    return Boolean(state.votes[productId]);
  }

  /* ------------------------------------------------------------------------
     Currency Switching
     ------------------------------------------------------------------------ */
  function setCurrency(nextCurrency) {
    if (nextCurrency !== 'INR' && nextCurrency !== 'USD') return;
    state.currency = nextCurrency;
    saveStorage(STORAGE_KEYS.currency, nextCurrency);

    dom.currencySwitches.forEach((sw) => {
      sw.classList.toggle('is-usd', nextCurrency === 'USD');
    });

    dom.currencyButtons.forEach((btn) => {
      const active = btn.dataset.currency === nextCurrency;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (!state.data) return;

    const flagship = getFlagshipProduct();
    const formattedFlagship = formatMoney(flagship.priceInr, flagship.priceUsd);
    dom.flagshipPriceEls().forEach((el) => {
      el.textContent = formattedFlagship;
    });

    renderCalculator();
    renderFlagship();
    renderCatalog();
    renderLeadMagnet();

    if (state.activeProductId) {
      renderModalContent(state.activeProductId, { preserveScroll: true });
    }
  }

  /* ------------------------------------------------------------------------
     Mobile Navigation
     ------------------------------------------------------------------------ */
  function setMobileMenuOpen(isOpen) {
    dom.menuToggle.setAttribute('aria-expanded', String(isOpen));
    dom.mobileMenu.hidden = !isOpen;
  }

  /* ------------------------------------------------------------------------
     Studio Ledger
     ------------------------------------------------------------------------ */
  function renderLedger() {
    const products = state.data.products;
    const liveCount = products.filter((p) => p.status === 'live').length;
    const waitlistCount = products.length - liveCount;
    dom.heroTagline.textContent = state.data.studio.tagline;
    dom.ledgerTotal.textContent = String(products.length);
    dom.ledgerLive.textContent = String(liveCount);
    dom.ledgerWaitlist.textContent = String(waitlistCount);
    dom.calcRateNote.textContent = state.data.studio.currencyRateNote;
  }

  /* ------------------------------------------------------------------------
     Subscription-Burn Calculator
     ------------------------------------------------------------------------ */
  function renderCalculator() {
    const subs = state.data.studio.subscriptions;
    const flagship = getFlagshipProduct();

    dom.subList.innerHTML = subs
      .map((sub) => {
        const selected = state.selectedSubs.has(sub.id);
        const monthly = getMonthlySubPrice(sub);
        const formattedMonthly = formatMoney(sub.monthlyInr, sub.monthlyUsd);
        return `
          <button
            type="button"
            class="sub-toggle ${selected ? 'is-selected' : ''}"
            data-sub-id="${escapeHtml(sub.id)}"
            aria-pressed="${String(selected)}"
          >
            <div class="sub-toggle-top">
              <span class="sub-name">${escapeHtml(sub.name)}</span>
              <span class="sub-check" aria-hidden="true">${selected ? '&#10003;' : ''}</span>
            </div>
            <div class="sub-toggle-bottom">
              <span class="sub-cat">${escapeHtml(sub.category)}</span>
              <span class="sub-price" data-raw="${monthly}">${formattedMonthly}/mo</span>
            </div>
          </button>
        `;
      })
      .join('');

    updateCalculatorMetrics(subs, flagship);
  }

  function updateCalculatorMetrics(subs, flagship) {
    let monthlyTotal = 0;
    let selectedCount = 0;

    subs.forEach((sub) => {
      if (state.selectedSubs.has(sub.id)) {
        monthlyTotal += getMonthlySubPrice(sub);
        selectedCount += 1;
      }
    });

    const annualBurn = monthlyTotal * 12;
    const onceCost = getPrice(flagship);
    const netSavings = Math.max(0, annualBurn - onceCost);

    const maxAnnualPossible = subs.reduce((acc, s) => acc + getMonthlySubPrice(s) * 12, 0) || 1;
    const burnRatio = Math.min(1, annualBurn / maxAnnualPossible);
    const onceRatio = annualBurn === 0 ? 0.04 : Math.max(0.025, Math.min(1, onceCost / maxAnnualPossible));

    const fmt = (amount) =>
      state.currency === 'USD'
        ? `$${amount.toLocaleString('en-US')}`
        : `₹${amount.toLocaleString('en-IN')}`;

    dom.calcSelectedCount.textContent = `${selectedCount} selected`;
    dom.calcMonthlyRate.textContent = `${fmt(monthlyTotal)}/mo burn`;
    dom.calcAnnualBurn.textContent = fmt(annualBurn);
    dom.calcZeroRentCost.textContent = formatMoney(flagship.priceInr, flagship.priceUsd);
    dom.calcNetSavings.textContent = fmt(netSavings);

    dom.meterBurn.style.transform = `scaleX(${burnRatio.toFixed(4)})`;
    dom.meterOnce.style.transform = `scaleX(${onceRatio.toFixed(4)})`;

    if (selectedCount === 0) {
      dom.calcPayback.textContent = 'Select any subscription on the left to calculate yearly savings.';
    } else if (monthlyTotal > 0) {
      const paybackDays = Math.max(1, Math.ceil((onceCost / monthlyTotal) * 30));
      dom.calcPayback.textContent = `Breaks even in about ${paybackDays} ${paybackDays === 1 ? 'day' : 'days'} of canceled rent.`;
    }
  }

  /* ------------------------------------------------------------------------
     Flagship Spotlight — ZeroRent AI
     ------------------------------------------------------------------------ */
  function buildDualCheckoutButtons(product, { compact = false } = {}) {
    const c = product.checkout || {};
    const inrPrimary = state.currency === 'INR';
    const sizeClass = compact ? 'btn-compact' : '';
    const inrBtnClass = inrPrimary ? `btn btn-signal ${sizeClass}` : `btn btn-outline ${sizeClass}`;
    const usdBtnClass = !inrPrimary ? `btn btn-signal ${sizeClass}` : `btn btn-outline ${sizeClass}`;

    return `
      <div class="dual-checkout-row">
        <a
          href="${escapeHtml(c.inrUrl || 'REPLACE_WITH_INR_CHECKOUT')}"
          class="${inrBtnClass}"
          data-checkout="inr"
        >
          ${escapeHtml(c.inrLabel || 'Buy with UPI')} — ₹${Number(product.priceInr).toLocaleString('en-IN')}
        </a>
        <a
          href="${escapeHtml(c.usdUrl || 'REPLACE_WITH_USD_CHECKOUT')}"
          class="${usdBtnClass}"
          data-checkout="usd"
        >
          ${escapeHtml(c.usdLabel || 'International Card')} — $${Number(product.priceUsd).toLocaleString('en-US')}
        </a>
      </div>
    `;
  }

  function renderFlagship() {
    const p = getFlagshipProduct();
    if (!p) return;

    const layersHtml = (p.spotlightComponents || [])
      .map(
        (item) => `
          <div class="kit-layer">
            <div class="kit-layer-num">${escapeHtml(item.code)}</div>
            <div class="kit-layer-body">
              <div class="kit-layer-top">
                <span class="kit-layer-title">${escapeHtml(item.title)}</span>
                <span class="kit-layer-file">${escapeHtml(item.file)}</span>
              </div>
              <p class="kit-layer-detail">${escapeHtml(item.detail)}</p>
            </div>
          </div>
        `
      )
      .join('');

    dom.flagshipMount.innerHTML = `
      <article class="flagship-card">
        <div class="flagship-left">
          <div>
            <div class="flagship-meta-row">
              <span class="status-pill status-pill--live">
                <span class="live-dot" aria-hidden="true"></span>
                Live
              </span>
              <span class="flagship-track">${escapeHtml(p.track)}</span>
              <span class="mono-label">${escapeHtml(p.badge)}</span>
            </div>

            <h3 class="flagship-title">${escapeHtml(p.name)}</h3>
            <p class="flagship-tagline">${escapeHtml(p.tagline)}</p>

            <div class="flagship-specs">
              <span class="spec-chip">${escapeHtml(p.duration)}</span>
              <span class="spec-chip">${escapeHtml(p.zipSize)} offline zip</span>
              <span class="spec-chip">${p.modules.length} build modules</span>
              <span class="spec-chip">Win / macOS / Linux</span>
            </div>
          </div>

          <div class="flagship-checkout-block">
            ${buildDualCheckoutButtons(p)}
            <div class="flagship-secondary-row">
              <button type="button" class="btn btn-ink btn-compact" data-open-product="${escapeHtml(p.id)}" data-focus-section="curriculum">
                Preview Curriculum
              </button>
              <span class="flagship-guarantee">No login required &middot; 7-day refund guarantee</span>
            </div>
          </div>
        </div>

        <div class="flagship-right" aria-label="Included kit layers">
          <div class="kit-schematic-head">
            <span class="mono-spec">What's Inside the Archive</span>
            <span class="mono-label">${escapeHtml(p.zipName)}</span>
          </div>
          <div class="kit-layers">
            ${layersHtml}
          </div>
          <div class="kit-footer-bar">
            <span>Zero API rent required</span>
            <span>Instant download &middot; Lifetime updates</span>
          </div>
        </div>
      </article>
    `;
  }

  /* ------------------------------------------------------------------------
     Track Filters & Full Catalog
     ------------------------------------------------------------------------ */
  function renderFilters() {
    const tracks = state.data.tracks;
    const products = state.data.products;

    dom.trackFilters.innerHTML = tracks
      .map((track) => {
        const count = track === 'All' ? products.length : products.filter((p) => p.track === track).length;
        const active = track === state.activeTrack;
        return `
          <button
            type="button"
            role="tab"
            class="filter-pill ${active ? 'is-active' : ''}"
            data-track="${escapeHtml(track)}"
            aria-selected="${String(active)}"
          >
            <span>${escapeHtml(track)}</span>
            <span class="filter-count">${count}</span>
          </button>
        `;
      })
      .join('');
  }

  function renderCatalog() {
    renderFilters();

    const allProducts = state.data.products;
    const filtered =
      state.activeTrack === 'All'
        ? allProducts
        : allProducts.filter((p) => p.track === state.activeTrack);

    dom.catalogCountLabel.textContent = `Showing ${filtered.length} of ${allProducts.length} systems`;

    dom.catalogGrid.innerHTML = filtered
      .map((p) => {
        const isLive = p.status === 'live';
        const priceLabel = formatMoney(p.priceInr, p.priceUsd);
        const voteCount = getVoteCount(p);
        const voted = hasVoted(p.id);

        const badgeHtml = isLive
          ? `<span class="status-pill status-pill--live"><span class="live-dot" aria-hidden="true"></span>Live</span>`
          : `<span class="status-pill status-pill--waitlist">Waitlist</span>`;

        const deliverablesHtml = p.deliverables
          .slice(0, 3)
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join('');

        const footerAction = isLive
          ? `<button type="button" class="card-action-btn" data-open-product="${escapeHtml(p.id)}">Buy / Inspect</button>`
          : `<button type="button" class="card-action-btn ${voted ? 'is-voted' : ''}" data-quick-vote="${escapeHtml(p.id)}" aria-pressed="${String(voted)}">${voted ? 'Voted' : 'Vote'} · ${voteCount}</button>`;

        return `
          <article class="product-card ${isLive ? 'product-card--live' : ''}">
            <button type="button" class="card-main-btn" data-open-product="${escapeHtml(p.id)}" aria-label="Open dossier for ${escapeHtml(p.name)}">
              <div class="card-top">
                <span class="card-track">${escapeHtml(p.track)}</span>
                ${badgeHtml}
              </div>
              <h3 class="card-title">${escapeHtml(p.name)}</h3>
              <p class="card-format">${escapeHtml(p.format)}</p>
              <ul class="card-bullets">${deliverablesHtml}</ul>
            </button>
            <div class="card-footer">
              <div class="card-price-wrap">
                <span class="card-price">${priceLabel}</span>
                <span class="card-price-note">${isLive ? 'one-time' : 'est. launch'}</span>
              </div>
              ${footerAction}
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     Lead Magnet Section
     ------------------------------------------------------------------------ */
  function renderLeadMagnet() {
    const lm = state.data.studio.leadMagnet;
    const priceLabel = formatMoney(lm.priceInr, lm.priceUsd);

    const rowsHtml = (lm.sampleRows || [])
      .map(
        (row) => `
          <tr>
            <td><strong>${escapeHtml(row.hardware)}</strong></td>
            <td class="sheet-model-cell">${escapeHtml(row.model)}</td>
            <td>${escapeHtml(row.useCase)}</td>
          </tr>
        `
      )
      .join('');

    dom.leadMount.innerHTML = `
      <div class="lead-copy">
        <span class="lead-price-badge">FREE TEST DRIVE &middot; ${priceLabel}</span>
        <h2 class="lead-title" id="lead-heading">${escapeHtml(lm.title)}</h2>
        <p class="lead-subtitle">${escapeHtml(lm.subtitle)}</p>
        <div class="lead-cta-row">
          <a href="${escapeHtml(lm.url)}" class="btn btn-signal" data-lead-cta>
            ${escapeHtml(lm.ctaLabel)} (${priceLabel})
          </a>
          <span class="mono-label">${escapeHtml(lm.format)}</span>
        </div>
      </div>

      <div class="lead-preview" aria-label="Sample preview of the Hardware-to-Model Cheat Sheet">
        <div class="sheet-preview-card">
          <div class="sheet-preview-head">
            <span>PREVIEW &middot; 2026 MATRIX</span>
            <span>PAGE 1 / 1</span>
          </div>
          <div class="sheet-table-wrap">
            <table class="sheet-table">
              <thead>
                <tr>
                  <th>Laptop Spec</th>
                  <th>Model Fit</th>
                  <th>Best Daily Task</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
        <span class="mono-label">Skeptical? Grab the PDF first at ${priceLabel} and judge our signal-to-noise ratio.</span>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     FAQ Section
     ------------------------------------------------------------------------ */
  function renderFaq() {
    dom.faqList.innerHTML = state.data.faq
      .map(
        (item, index) => `
          <details class="faq-item" ${index === 0 ? 'open' : ''}>
            <summary>
              <span>${escapeHtml(item.question)}</span>
              <span class="faq-plus" aria-hidden="true"></span>
            </summary>
            <p class="faq-answer">${renderRichText(item.answer)}</p>
          </details>
        `
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     Product Detail Modal
     ------------------------------------------------------------------------ */
  function openModal(productId, { focusSection = null } = {}) {
    const product = state.data.products.find((p) => p.id === productId);
    if (!product) return;

    state.activeProductId = productId;
    state.lastFocusedElement = document.activeElement;

    renderModalContent(productId);
    dom.modal.hidden = false;
    document.body.classList.add('modal-open');
    dom.modalBody.scrollTop = 0;

    if (focusSection === 'curriculum') {
      const target = document.getElementById('modal-curriculum-anchor');
      if (target) target.setAttribute('data-highlighted', 'true');
    }

    dom.modalClose.focus();
  }

  function closeModal() {
    if (dom.modal.hidden) return;
    dom.modal.hidden = true;
    document.body.classList.remove('modal-open');
    state.activeProductId = null;

    if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
      state.lastFocusedElement.focus();
    }
  }

  function renderModalContent(productId, { preserveScroll = false } = {}) {
    const product = state.data.products.find((p) => p.id === productId);
    if (!product) return;

    const prevScroll = preserveScroll ? dom.modalBody.scrollTop : 0;
    const isLive = product.status === 'live';
    const priceLabel = formatMoney(product.priceInr, product.priceUsd);
    const voteCount = getVoteCount(product);
    const voted = hasVoted(product.id);
    const storedEmail = state.savedEmails[product.id] || '';

    dom.modalBadges.innerHTML = `
      ${
        isLive
          ? `<span class="status-pill status-pill--live"><span class="live-dot" aria-hidden="true"></span>Live Now</span>`
          : `<span class="status-pill status-pill--waitlist">Waitlist Vote</span>`
      }
      <span class="mono-spec">${escapeHtml(product.track)}</span>
      <span class="mono-label">${escapeHtml(product.duration)}</span>
    `;

    const modulesHtml = product.modules
      .map(
        (mod, idx) => `
          <li class="module-item">
            <span class="module-num">${String(idx + 1).padStart(2, '0')}</span>
            <div>
              <div class="module-title">${escapeHtml(mod.title)}</div>
              <p class="module-summary">${escapeHtml(mod.summary)}</p>
            </div>
            <span class="module-len">${escapeHtml(mod.length)}</span>
          </li>
        `
      )
      .join('');

    const zipHtml = product.zipContents
      .map((entry) => `<li><span>${escapeHtml(entry)}</span></li>`)
      .join('');

    const actionPanelHtml = isLive
      ? `
        <div class="modal-action-panel">
          <div class="modal-section-heading">
            <span>Instant Download &middot; Buy Once</span>
            <span class="mono-label">${escapeHtml(product.zipSize)}</span>
          </div>
          ${buildDualCheckoutButtons(product)}
          <p class="calc-note">Both checkout buttons deliver the exact same <code>${escapeHtml(product.zipName)}</code> bundle with lifetime updates.</p>
        </div>
      `
      : `
        <div class="modal-action-panel waitlist-panel">
          <div class="waitlist-top">
            <div>
              <div class="modal-section-heading" style="margin-bottom: 4px;">
                <span>Vote to Unlock Next</span>
              </div>
              <p class="mono-label">Top-voted kits get built and released first. Voting is free and saved in your browser.</p>
            </div>
            <span class="waitlist-votes-big" id="modal-vote-count">${voteCount} votes</span>
          </div>

          <button
            type="button"
            class="btn ${voted ? 'btn-ink' : 'btn-signal'} btn-compact"
            id="modal-vote-btn"
            data-product-id="${escapeHtml(product.id)}"
            aria-pressed="${String(voted)}"
          >
            ${voted ? 'Voted — Undo Vote' : 'Upvote This Kit'} (${voteCount})
          </button>

          <form class="waitlist-form" id="modal-waitlist-form" data-product-id="${escapeHtml(product.id)}" novalidate>
            <label for="waitlist-email-input" class="sr-only">Optional email for launch notification</label>
            <input
              type="email"
              id="waitlist-email-input"
              class="waitlist-input"
              name="email"
              placeholder="Optional email for launch ping"
              value="${escapeHtml(storedEmail)}"
              autocomplete="email"
            >
            <button type="submit" class="btn btn-outline btn-compact">
              Notify Me at Launch
            </button>
          </form>
          <p class="waitlist-feedback" id="waitlist-feedback" ${storedEmail ? '' : 'hidden'}>
            ${storedEmail ? `Saved locally for ${escapeHtml(storedEmail)}. You will get a single ping when this kit drops.` : ''}
          </p>
        </div>
      `;

    dom.modalBody.innerHTML = `
      <div class="modal-head-grid">
        <div>
          <h2 class="modal-title" id="modal-title">${escapeHtml(product.name)}</h2>
          <p class="modal-tagline">${escapeHtml(product.tagline)}</p>
        </div>
        <div class="modal-price-box">
          <div class="modal-price-val">${priceLabel}</div>
          <div class="modal-price-sub">${isLive ? 'one-time buy' : 'target price'}</div>
        </div>
      </div>

      ${actionPanelHtml}

      <section id="modal-curriculum-anchor" aria-label="Module outline">
        <div class="modal-section-heading">
          <span>Module Outline</span>
          <span class="mono-label">${product.modules.length} sections</span>
        </div>
        <ol class="module-list">${modulesHtml}</ol>
      </section>

      <section aria-label="Zip archive contents">
        <div class="modal-section-heading">
          <span>Exact Files Inside .zip</span>
          <span class="mono-label">${escapeHtml(product.zipSize)}</span>
        </div>
        <div class="zip-manifest">
          <div class="zip-manifest-head">
            <span>${escapeHtml(product.zipName)}</span>
            <span>${product.zipContents.length} entries</span>
          </div>
          <ul>${zipHtml}</ul>
        </div>
      </section>
    `;

    dom.modalBody.scrollTop = prevScroll;
  }

  function toggleVote(productId) {
    const product = state.data.products.find((p) => p.id === productId);
    if (!product || product.status === 'live') return;

    if (state.votes[productId]) {
      delete state.votes[productId];
      showToast(`Removed vote for ${product.name}.`);
    } else {
      state.votes[productId] = true;
      showToast(`Voted for ${product.name} (${getVoteCount(product)} total).`);
    }

    saveStorage(STORAGE_KEYS.votes, state.votes);
    renderCatalog();

    if (state.activeProductId === productId) {
      renderModalContent(productId, { preserveScroll: true });
    }
  }

  async function handleWaitlistSubmit(form) {
    const productId = form.dataset.productId;
    const product = state.data.products.find((p) => p.id === productId);
    const input = form.querySelector('#waitlist-email-input');
    const feedback = document.getElementById('waitlist-feedback');
    const email = (input.value || '').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      feedback.hidden = false;
      feedback.classList.add('is-error');
      feedback.textContent = 'Enter a valid email address, or just use the free vote button above.';
      input.focus();
      return;
    }

    // Automatically record a vote alongside the launch notification signup
    if (!state.votes[productId]) {
      state.votes[productId] = true;
      saveStorage(STORAGE_KEYS.votes, state.votes);
      renderCatalog();
    }

    state.savedEmails[productId] = email;
    saveStorage(STORAGE_KEYS.emails, state.savedEmails);

    feedback.classList.remove('is-error');
    feedback.hidden = false;

    let statusMessage = '';
    if (WAITLIST_FORM_ENDPOINT && !WAITLIST_FORM_ENDPOINT.startsWith('REPLACE_WITH_')) {
      try {
        const res = await fetch(WAITLIST_FORM_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            productId: product.id,
            productName: product.name,
            email,
            currency: state.currency,
            votedAt: new Date().toISOString()
          })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        statusMessage = `Logged your vote and email (${email}). You will hear from us when ${product.name} ships.`;
      } catch {
        statusMessage = `Saved locally for ${email}. Remote sync failed—retry later or wire your Formspree URL.`;
      }
    } else {
      statusMessage = `Saved locally for ${email} (${getVoteCount(product)} votes). Connect WAITLIST_FORM_ENDPOINT in app.js for cloud collection.`;
    }

    showToast(`Vote + alert saved for ${product.name}.`);
    renderModalContent(productId, { preserveScroll: true });
    const updatedFeedback = document.getElementById('waitlist-feedback');
    if (updatedFeedback) {
      updatedFeedback.hidden = false;
      updatedFeedback.classList.remove('is-error');
      updatedFeedback.textContent = statusMessage;
    }
  }

  /* ------------------------------------------------------------------------
     Event Delegation
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Currency toggles (desktop + mobile)
    dom.currencyButtons.forEach((btn) => {
      btn.addEventListener('click', () => setCurrency(btn.dataset.currency));
    });

    // Mobile menu
    dom.menuToggle.addEventListener('click', () => {
      const expanded = dom.menuToggle.getAttribute('aria-expanded') === 'true';
      setMobileMenuOpen(!expanded);
    });

    dom.mobileMenu.addEventListener('click', (e) => {
      if (e.target.closest('a')) setMobileMenuOpen(false);
    });

    // Subscription calculator toggles
    dom.subList.addEventListener('click', (e) => {
      const btn = e.target.closest('.sub-toggle');
      if (!btn) return;
      const id = btn.dataset.subId;
      if (state.selectedSubs.has(id)) {
        state.selectedSubs.delete(id);
      } else {
        state.selectedSubs.add(id);
      }
      renderCalculator();
    });

    dom.calcSelectAll.addEventListener('click', () => {
      state.data.studio.subscriptions.forEach((s) => state.selectedSubs.add(s.id));
      renderCalculator();
    });

    dom.calcClearAll.addEventListener('click', () => {
      state.selectedSubs.clear();
      renderCalculator();
    });

    // Track filter pills
    dom.trackFilters.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      state.activeTrack = pill.dataset.track;
      renderCatalog();
    });

    // Open modal or quick-vote from anywhere in main
    document.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-open-product]');
      if (openBtn) {
        openModal(openBtn.dataset.openProduct, {
          focusSection: openBtn.dataset.focusSection || null
        });
        return;
      }

      const quickVoteBtn = e.target.closest('[data-quick-vote]');
      if (quickVoteBtn) {
        toggleVote(quickVoteBtn.dataset.quickVote);
        return;
      }

      const modalVoteBtn = e.target.closest('#modal-vote-btn');
      if (modalVoteBtn) {
        toggleVote(modalVoteBtn.dataset.productId);
        return;
      }

      // Friendly placeholder guard so test clicks on REPLACE_WITH_* URLs don't 404 locally
      const placeholderLink = e.target.closest('a[href^="REPLACE_WITH_"]');
      if (placeholderLink) {
        e.preventDefault();
        const targetHref = placeholderLink.getAttribute('href');
        showToast(`Placeholder link ready: wire ${targetHref} before launch.`);
      }
    });

    // Waitlist email submit inside modal
    dom.modalBody.addEventListener('submit', (e) => {
      const form = e.target.closest('#modal-waitlist-form');
      if (!form) return;
      e.preventDefault();
      handleWaitlistSubmit(form);
    });

    // Modal close controls
    dom.modalClose.addEventListener('click', closeModal);
    dom.modal.addEventListener('click', (e) => {
      if (e.target === dom.modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!dom.modal.hidden) {
          closeModal();
        } else if (dom.menuToggle.getAttribute('aria-expanded') === 'true') {
          setMobileMenuOpen(false);
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  function renderLoadError(error) {
    const html = `
      <div class="data-error" role="alert">
        <strong>Could not load site/products.json</strong>
        <p>${escapeHtml(error.message || 'Fetch failed.')} Serve this folder over HTTP (for example <code>python -m http.server</code> or Cloudflare Pages) rather than opening <code>index.html</code> via <code>file://</code>.</p>
      </div>
    `;
    dom.flagshipMount.innerHTML = html;
    dom.catalogGrid.innerHTML = html;
  }

  async function init() {
    cacheDom();
    bindEvents();

    const savedCurrency = loadStorage(STORAGE_KEYS.currency, 'INR');
    state.currency = savedCurrency === 'USD' ? 'USD' : 'INR';
    state.votes = loadStorage(STORAGE_KEYS.votes, {});
    state.savedEmails = loadStorage(STORAGE_KEYS.emails, {});

    try {
      const response = await fetch('./products.json');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while reading products.json`);
      }
      state.data = await response.json();
    } catch (err) {
      renderLoadError(err);
      return;
    }

    state.data.studio.subscriptions.forEach((sub) => {
      if (sub.defaultSelected) state.selectedSubs.add(sub.id);
    });

    renderLedger();
    renderFaq();
    setCurrency(state.currency);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
