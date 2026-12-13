/**
 * Modul Gerbang Berlangganan Berbayar (Rp 300.000 / Bulan).
 * Mengelola pemeriksaan lisensi dari server, pembuatan tagihan (invoice),
 * konfirmasi pembayaran, aktivasi kode lisensi, dan pemuatan bank soal terproteksi.
 */
(function () {
  const el = {
    viewPaywall: document.getElementById('view-paywall'),
    paywallReasonBox: document.getElementById('paywall-reason-box'),
    paywallReasonText: document.getElementById('paywall-reason-text'),
    paywallPriceText: document.getElementById('paywall-price-text'),
    paywallPriceSub: document.getElementById('paywall-price-sub'),
    planSelectorList: document.getElementById('plan-selector-list'),
    tabBtnSubscribe: document.getElementById('tab-btn-subscribe'),
    tabBtnActivate: document.getElementById('tab-btn-activate'),
    tabPaneSubscribe: document.getElementById('tab-pane-subscribe'),
    tabPaneActivate: document.getElementById('tab-pane-activate'),

    subForm: document.getElementById('subscription-order-form'),
    subName: document.getElementById('sub-customer-name'),
    subEmail: document.getElementById('sub-customer-email'),
    subPhone: document.getElementById('sub-customer-phone'),
    subMethodLabel: document.getElementById('sub-payment-method-label'),
    subMethod: document.getElementById('sub-payment-method'),
    btnCreateInvoiceSubmit: document.getElementById('btn-create-invoice-submit'),
    actPriceNote: document.getElementById('act-price-note'),

    invoiceBox: document.getElementById('invoice-payment-box'),
    invIdDisplay: document.getElementById('inv-id-display'),
    invPlanDisplay: document.getElementById('inv-plan-display'),
    invAmountDisplay: document.getElementById('inv-amount-display'),
    invMethodDisplay: document.getElementById('inv-method-display'),
    invDestInfo: document.getElementById('inv-destination-info'),
    invStatusBadge: document.getElementById('inv-status-badge'),
    invProofForm: document.getElementById('inv-proof-form'),
    invProofNote: document.getElementById('inv-proof-note'),
    invWaLink: document.getElementById('inv-wa-link'),
    btnCheckInvoicePaid: document.getElementById('btn-check-invoice-paid'),
    btnNewOrder: document.getElementById('btn-new-order'),
    invLicenseBox: document.getElementById('inv-license-box'),
    invLicenseKeyText: document.getElementById('inv-license-key-text'),
    btnCopyInvLicense: document.getElementById('btn-copy-inv-license'),
    btnGotoActivateTab: document.getElementById('btn-goto-activate-tab'),
    invFeedback: document.getElementById('inv-feedback'),

    activateForm: document.getElementById('license-activate-form'),
    actLicenseKey: document.getElementById('act-license-key'),
    actEmail: document.getElementById('act-email'),
    actFeedback: document.getElementById('act-feedback'),

    subPill: document.getElementById('subscription-pill'),
    subPillText: document.getElementById('subscription-pill-text'),
    btnSubLogout: document.getElementById('btn-sub-logout')
  };

  let currentInvoiceId = localStorage.getItem('sas_pending_invoice_id') || null;
  let billingInfo = null;
  let selectedPlanId = '';
  let onUnlockedCallback = null;

  function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
  }

  function escHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBankAccountsHtml(accounts, fallbackText) {
    if (Array.isArray(accounts) && accounts.length > 0) {
      return '<ul class="bank-dest-list">' + accounts.map(a => {
        const title = escHtml(a.bankName || 'Bank');
        const num = escHtml(a.accountNumber || '-');
        const holder = a.accountHolder ? ` <span class="muted">(a.n. ${escHtml(a.accountHolder)})</span>` : '';
        return `<li><strong>${title}</strong>: <code>${num}</code>${holder}</li>`;
      }).join('') + '</ul>';
    }
    return escHtml(fallbackText || '-');
  }

  function populatePaymentMethodSelect(accounts, hasQris, ewalletInfo) {
    if (!el.subMethod) return;
    const prev = el.subMethod.value;
    const opts = [];
    const rawDigital = String(ewalletInfo || '').trim();
    let digitalLabel = hasQris ? 'QRIS (Scan QR)' : 'QRIS';
    if (rawDigital) {
      if (hasQris && /^qris$/i.test(rawDigital)) {
        digitalLabel = 'QRIS (Scan QR)';
      } else {
        digitalLabel = rawDigital.length > 64 ? rawDigital.slice(0, 61) + '...' : rawDigital;
      }
    }
    opts.push({
      value: digitalLabel || 'QRIS',
      label: digitalLabel || 'QRIS'
    });
    if (Array.isArray(accounts) && accounts.length > 0) {
      accounts.forEach(a => {
        const label = [a.bankName, a.accountNumber].filter(Boolean).join(' — ');
        const holder = a.accountHolder ? ` (a.n. ${a.accountHolder})` : '';
        opts.push({
          value: `Transfer ${a.bankName || 'Bank'} (${a.accountNumber || ''})`.trim(),
          label: `Transfer ${label}${holder}`
        });
      });
    } else {
      opts.push({
        value: 'Transfer Bank BCA/BRI/Mandiri',
        label: 'Transfer Bank (BCA / BRI / Mandiri)'
      });
    }
    el.subMethod.innerHTML = opts.map(o => `<option value="${escHtml(o.value)}">${escHtml(o.label)}</option>`).join('');
    if (opts.some(o => o.value === prev)) {
      el.subMethod.value = prev;
    }
  }

  function isSmpn45BandarLampung(schoolName) {
    const norm = String(schoolName || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return (
      norm.includes('smp negeri 45 bandar lampung') ||
      norm.includes('smpn 45 bandar lampung') ||
      norm.includes('smp n 45 bandar lampung')
    );
  }

  window.applySchoolHeaderBranding = function (schoolName) {
    const isSmpn45 = isSmpn45BandarLampung(schoolName);
    const badgeEl = document.getElementById('header-brand-badge');
    const svgEl = document.getElementById('header-brand-svg');
    const logoEl = document.getElementById('header-school-logo');
    if (badgeEl) badgeEl.classList.toggle('has-school-logo', isSmpn45);
    if (svgEl) svgEl.classList.toggle('hidden', isSmpn45);
    if (logoEl) logoEl.classList.toggle('hidden', !isSmpn45);
  };

  function showPaywall(reasonMsg) {
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewPaywall.classList.add('active');
    el.subPill.classList.add('hidden');
    window.applySchoolHeaderBranding('');
    if (reasonMsg && reasonMsg !== 'Belum ada sesi langganan aktif.') {
      el.paywallReasonText.textContent = reasonMsg;
      el.paywallReasonBox.classList.remove('hidden');
    } else {
      el.paywallReasonBox.classList.add('hidden');
    }
  }

  async function unlockAppWithSubscription(sub) {
    try {
      el.viewPaywall.classList.remove('active');
      el.subPill.classList.remove('hidden');
      el.subPillText.textContent = `💎 Akun Sekolah: ${sub.customerName} (${sub.daysLeft} hari tersisa)`;
      window.applySchoolHeaderBranding(sub && sub.customerName);
      localStorage.removeItem('sas_pending_invoice_id');
      if (typeof onUnlockedCallback === 'function') {
        await onUnlockedCallback(sub);
      } else if (typeof window.SASAppInit === 'function') {
        await window.SASAppInit(sub);
      }
    } catch (err) {
      showPaywall('Sesi tidak valid atau masa berlangganan telah berakhir. Silakan aktivasi ulang.');
    }
  }

  function getAvailablePlans() {
    const rawPlans = (billingInfo && Array.isArray(billingInfo.subscriptionPlans) && billingInfo.subscriptionPlans.length)
      ? billingInfo.subscriptionPlans
      : [
          { id: '1_month', label: '1 Bulan', periodSuffix: '/bulan', durationDays: 30, priceIdr: Number((billingInfo && billingInfo.priceIdr) || 300000), badge: '' },
          { id: '6_months', label: '6 Bulan', periodSuffix: '/6 bulan', durationDays: 180, priceIdr: 1350000, badge: 'Hemat 1,5 bulan / 25%' },
          { id: '1_year', label: '1 Tahun (12 bulan)', periodSuffix: '/12 bulan', durationDays: 365, priceIdr: 2500000, badge: 'Hemat >3,5 bulan / ~30%' }
        ];
    return rawPlans.map(p => {
      if (p && p.id === '1_year' && (!p.periodSuffix || /^\/tahun$/i.test(String(p.periodSuffix).trim()))) {
        return { ...p, periodSuffix: '/12 bulan' };
      }
      return p;
    });
  }

  function getSelectedPlan() {
    const plans = getAvailablePlans();
    return plans.find(p => p.id === selectedPlanId) || plans[0];
  }

  function updateSelectedPlanUI() {
    const plan = getSelectedPlan();
    if (!plan) return;
    selectedPlanId = plan.id;
    const priceText = formatRupiah(plan.priceIdr);
    const suffix = plan.periodSuffix || (plan.durationDays === 30 ? '/bulan' : ` (${plan.durationDays} hari)`);
    if (el.paywallPriceText) el.paywallPriceText.textContent = `${priceText}${suffix.startsWith('/') ? ' ' + suffix : suffix}`;
    if (el.paywallPriceSub) el.paywallPriceSub.textContent = `Masa aktif ${plan.durationDays} hari penuh • Tanpa batas jumlah guru & siswa`;
    if (el.subMethodLabel) el.subMethodLabel.textContent = `Metode Pembayaran (${priceText} — ${plan.label})`;
    if (el.btnCreateInvoiceSubmit) el.btnCreateInvoiceSubmit.textContent = `Buat Tagihan Pembayaran ${priceText} →`;
    if (el.planSelectorList) {
      el.planSelectorList.querySelectorAll('.plan-option-card').forEach(card => {
        const isSel = card.dataset.planId === selectedPlanId;
        card.classList.toggle('selected', isSel);
        const radio = card.querySelector('input[type="radio"]');
        if (radio) radio.checked = isSel;
      });
    }
  }

  function renderPlanSelector() {
    if (!el.planSelectorList) return;
    const plans = getAvailablePlans();
    if (!plans.some(p => p.id === selectedPlanId)) {
      selectedPlanId = plans[0] ? plans[0].id : '';
    }
    el.planSelectorList.innerHTML = plans.map(p => {
      const priceText = formatRupiah(p.priceIdr);
      const suffix = p.periodSuffix || '';
      const badgeHtml = p.badge ? `<span class="plan-badge-pill">${escHtml(p.badge)}</span>` : '';
      return `
        <label class="plan-option-card${p.id === selectedPlanId ? ' selected' : ''}" data-plan-id="${escHtml(p.id)}">
          <span class="plan-option-left">
            <input type="radio" name="sub-plan" value="${escHtml(p.id)}" ${p.id === selectedPlanId ? 'checked' : ''} />
            <span>
              <span class="plan-option-title">${escHtml(p.label)}</span>
              <span class="plan-option-days">Aktif ${escHtml(p.durationDays)} hari</span>
            </span>
          </span>
          <span class="plan-option-right">
            <span class="plan-option-price">${escHtml(priceText)}${escHtml(suffix)}</span>
            ${badgeHtml}
          </span>
        </label>
      `;
    }).join('');
    el.planSelectorList.querySelectorAll('input[name="sub-plan"]').forEach(radio => {
      radio.addEventListener('change', () => {
        selectedPlanId = radio.value;
        updateSelectedPlanUI();
      });
    });
    updateSelectedPlanUI();
  }

  function applyBillingInfoData(info) {
    if (!info || typeof info !== 'object') return;
    billingInfo = info;
    const priceNum = Number(billingInfo.priceIdr || 300000);
    const priceText = formatRupiah(priceNum);
    const shortRb = priceNum >= 1000 ? Math.round(priceNum / 1000) + 'rb' : priceText;
    if (el.tabBtnSubscribe) el.tabBtnSubscribe.textContent = `💳 Berlangganan (Mulai ${shortRb})`;
    if (el.actPriceNote) el.actPriceNote.textContent = `Masukkan kode lisensi yang diberikan oleh pemilik aplikasi setelah pembayaran terverifikasi.`;
    renderPlanSelector();
    populatePaymentMethodSelect(billingInfo.bankAccounts, Boolean(billingInfo.qrisImage), billingInfo.ewalletInfo);
  }

  async function fetchBillingInfo() {
    try {
      const cachedRaw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('sas_billing_info_cache_v1') : null;
      if (cachedRaw && !billingInfo) {
        applyBillingInfoData(JSON.parse(cachedRaw));
      }
    } catch (e) {}
    try {
      const res = await fetch('/api/billing/info', { credentials: 'same-origin' });
      if (!res.ok) return;
      const fresh = await res.json();
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('sas_billing_info_cache_v1', JSON.stringify(fresh));
        }
      } catch (e) {}
      applyBillingInfoData(fresh);
    } catch (e) {
      renderPlanSelector();
    }
  }

  async function renderInvoiceDetails(invoiceData) {
    el.subForm.classList.add('hidden');
    el.invoiceBox.classList.remove('hidden');
    el.invIdDisplay.textContent = invoiceData.invoiceId;
    if (el.invPlanDisplay) {
      const d = invoiceData.durationDays || 30;
      el.invPlanDisplay.textContent = invoiceData.planLabel ? `${invoiceData.planLabel} (${d} hari)` : `${d} hari`;
    }
    el.invAmountDisplay.textContent = formatRupiah(invoiceData.amountIdr);
    el.invMethodDisplay.textContent = invoiceData.paymentMethod;

    const info = billingInfo || {};
    const bankAccounts = (Array.isArray(invoiceData.bankAccounts) && invoiceData.bankAccounts.length)
      ? invoiceData.bankAccounts
      : (info.bankAccounts || []);
    const bankFallback = invoiceData.bankInfo || info.bankInfo || '-';
    const ewalletText = invoiceData.ewalletInfo || info.ewalletInfo || '-';
    const qrisImage = invoiceData.qrisImage || info.qrisImage || '';
    const isBankMethod = /bank|transfer/i.test(invoiceData.paymentMethod || '') && !/qris/i.test(invoiceData.paymentMethod || '');

    const qrisBoxHtml = headingText => `
      <div class="qris-pay-box">
        ${headingText}
        <div class="qris-merchant-name">edutech</div>
        <img class="qris-pay-img" src="${escHtml(qrisImage)}" alt="QRIS Pembayaran" />
        <button type="button" class="btn btn-primary btn-xs qris-download-btn" data-qris-download="1">⬇️ Unduh QR</button>
      </div>
    `;

    const blocks = [];
    if (isBankMethod) {
      blocks.push(`<div><strong>Rekening Bank Tujuan:</strong>${formatBankAccountsHtml(bankAccounts, bankFallback)}</div>`);
      if (qrisImage) {
        blocks.push(qrisBoxHtml('<small class="muted">Alternatif Scan QRIS:</small>'));
      }
    } else {
      blocks.push(`<div><strong>Pembayaran Digital / QRIS:</strong> ${escHtml(ewalletText)}</div>`);
      if (qrisImage) {
        blocks.push(qrisBoxHtml('<strong>Scan QR QRIS di bawah ini:</strong>'));
      }
      blocks.push(`<div style="margin-top:6px;"><strong>Alternatif Rekening Bank:</strong>${formatBankAccountsHtml(bankAccounts, bankFallback)}</div>`);
    }
    el.invDestInfo.innerHTML = blocks.join('');
    el.invDestInfo.dataset.qrisSrc = qrisImage || '';
    el.invDestInfo.dataset.qrisInvoice = invoiceData.invoiceId || 'QRIS';

    const waNumber = (invoiceData.whatsappAdmin || info.whatsappAdmin || '6281200000000').replace(/[^0-9]/g, '');
    const amtText = formatRupiah(invoiceData.amountIdr || info.priceIdr || 300000);
    const waText = encodeURIComponent(
      `Halo Admin, saya sudah melakukan pembayaran ${amtText}${invoiceData.planLabel ? ' (' + invoiceData.planLabel + ')' : ''} untuk Aplikasi Ujian Anti Cheating.\nNo. Tagihan: ${invoiceData.invoiceId}\nMohon verifikasi dan aktifkan lisensi saya.`
    );
    el.invWaLink.href = `https://wa.me/${waNumber}?text=${waText}`;
    updateInvoiceStatusBadge(invoiceData.invoiceStatus || 'waiting_payment', invoiceData.amountIdr || info.priceIdr || 300000);
    renderRevealedLicenseBox(Boolean(invoiceData.paid), invoiceData.licenseKey || '');
  }

  function renderRevealedLicenseBox(isPaid, licenseKey) {
    if (!el.invLicenseBox || !el.invLicenseKeyText) return;
    if (isPaid && licenseKey) {
      el.invLicenseKeyText.textContent = licenseKey;
      el.invLicenseBox.classList.remove('hidden');
    } else {
      el.invLicenseKeyText.textContent = '-';
      el.invLicenseBox.classList.add('hidden');
    }
  }

  function updateInvoiceStatusBadge(status, amountIdr) {
    el.invStatusBadge.className = 'inv-badge';
    if (status === 'paid') {
      el.invStatusBadge.classList.add('paid');
      el.invStatusBadge.textContent = '✅ LUNAS & AKTIF';
    } else if (status === 'waiting_verification') {
      el.invStatusBadge.classList.add('verifying');
      el.invStatusBadge.textContent = '⏳ Menunggu Verifikasi Pemilik';
    } else if (status === 'rejected') {
      el.invStatusBadge.classList.add('rejected');
      el.invStatusBadge.textContent = '❌ Ditolak';
    } else {
      el.invStatusBadge.classList.add('waiting');
      const amtText = formatRupiah(amountIdr || (billingInfo && billingInfo.priceIdr) || 300000);
      el.invStatusBadge.textContent = `💳 Menunggu Pembayaran ${amtText}`;
    }
  }

  async function checkInvoiceStatusNow() {
    if (!currentInvoiceId) return;
    el.invFeedback.textContent = 'Memeriksa status pembayaran ke server...';
    el.invFeedback.style.color = '#64748b';
    try {
      const res = await fetch('/api/billing/invoice-status?invoiceId=' + encodeURIComponent(currentInvoiceId), { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        el.invFeedback.textContent = data.error || 'Gagal memeriksa tagihan.';
        el.invFeedback.style.color = '#dc2626';
        return;
      }
      updateInvoiceStatusBadge(data.invoiceStatus, data.amountIdr);
      renderRevealedLicenseBox(Boolean(data.paid), data.licenseKey || '');
      if (data.paid) {
        el.invFeedback.textContent = `✅ Pembayaran terverifikasi LUNAS! Kode Lisensi Anda: ${data.licenseKey}. Silakan salin dan login di menu "Sudah Punya Kode Lisensi".`;
        el.invFeedback.style.color = '#059669';
      } else if (data.invoiceStatus === 'waiting_verification') {
        el.invFeedback.textContent = 'Konfirmasi Anda sudah tercatat. Menunggu pemilik mengklik Verifikasi Lunas di Panel Pemilik.';
        el.invFeedback.style.color = '#d97706';
      } else if (data.invoiceStatus === 'rejected') {
        el.invFeedback.textContent = 'Pembayaran ditolak. Periksa kembali bukti transfer Anda atau hubungi admin.';
        el.invFeedback.style.color = '#dc2626';
      } else {
        el.invFeedback.textContent = 'Tagihan belum dibayar / dikonfirmasi. Silakan kirim pembayaran lalu klik Konfirmasi.';
        el.invFeedback.style.color = '#d97706';
      }
    } catch (e) {
      el.invFeedback.textContent = 'Tidak dapat terhubung ke server.';
      el.invFeedback.style.color = '#dc2626';
    }
  }

  async function checkSubscriptionAndBoot() {
    const billingInfoPromise = fetchBillingInfo();
    const statusPromise = fetch('/api/subscription/status', { credentials: 'same-origin' });
    const invPromise = currentInvoiceId
      ? fetch('/api/billing/invoice-status?invoiceId=' + encodeURIComponent(currentInvoiceId), { credentials: 'same-origin' }).catch(() => null)
      : Promise.resolve(null);

    try {
      const res = await statusPromise;
      const data = await res.json();
      if (!res.ok) {
        await billingInfoPromise;
        showPaywall(data.error || data.reason || 'Server pembayaran belum siap.');
        return;
      }
      if (data.subscribed && data.subscription) {
        billingInfoPromise.catch(() => {});
        await unlockAppWithSubscription(data.subscription);
      } else {
        await billingInfoPromise;
        showPaywall(data.reason);
        if (currentInvoiceId) {
          const invRes = await invPromise;
          if (invRes && invRes.ok) {
            const invData = await invRes.json();
            renderInvoiceDetails(invData);
          } else {
            localStorage.removeItem('sas_pending_invoice_id');
            currentInvoiceId = null;
          }
        }
      }
    } catch (err) {
      await billingInfoPromise;
      showPaywall('Aplikasi harus dijalankan melalui server Python (python3 server.py 8080) atau Vercel Functions untuk verifikasi langganan.');
    }
  }

  // Tab switchers
  el.tabBtnSubscribe.addEventListener('click', () => {
    el.tabBtnSubscribe.classList.add('active');
    el.tabBtnActivate.classList.remove('active');
    el.tabPaneSubscribe.classList.remove('hidden');
    el.tabPaneActivate.classList.add('hidden');
  });

  el.tabBtnActivate.addEventListener('click', () => {
    el.tabBtnActivate.classList.add('active');
    el.tabBtnSubscribe.classList.remove('active');
    el.tabPaneActivate.classList.remove('hidden');
    el.tabPaneSubscribe.classList.add('hidden');
  });

  // Create invoice
  el.subForm.addEventListener('submit', async e => {
    e.preventDefault();
    const payload = {
      customerName: el.subName.value.trim(),
      email: el.subEmail.value.trim(),
      phone: el.subPhone.value.trim(),
      paymentMethod: el.subMethod.value,
      planId: selectedPlanId
    };
    try {
      const res = await fetch('/api/billing/create-invoice', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Gagal membuat tagihan.');
        return;
      }
      currentInvoiceId = data.invoiceId;
      localStorage.setItem('sas_pending_invoice_id', currentInvoiceId);
      renderInvoiceDetails(data);
    } catch (err) {
      alert('Gagal menghubungi server pembayaran.');
    }
  });

  // Confirm payment proof
  el.invProofForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!currentInvoiceId) return;
    const proofNote = el.invProofNote.value.trim();
    try {
      const res = await fetch('/api/billing/confirm-payment', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: currentInvoiceId, proofNote })
      });
      const data = await res.json();
      if (!res.ok) {
        el.invFeedback.textContent = data.error || 'Gagal mengirim konfirmasi.';
        el.invFeedback.style.color = '#dc2626';
        return;
      }
      updateInvoiceStatusBadge('waiting_verification');
      el.invFeedback.textContent = data.message;
      el.invFeedback.style.color = '#059669';
    } catch (err) {
      el.invFeedback.textContent = 'Gagal mengirim konfirmasi ke server.';
      el.invFeedback.style.color = '#dc2626';
    }
  });

  el.btnCheckInvoicePaid.addEventListener('click', checkInvoiceStatusNow);

  el.btnNewOrder.addEventListener('click', () => {
    localStorage.removeItem('sas_pending_invoice_id');
    currentInvoiceId = null;
    el.invoiceBox.classList.add('hidden');
    el.subForm.classList.remove('hidden');
    el.invFeedback.textContent = '';
    renderRevealedLicenseBox(false, '');
  });

  if (el.btnCopyInvLicense) {
    el.btnCopyInvLicense.addEventListener('click', async () => {
      const code = (el.invLicenseKeyText && el.invLicenseKeyText.textContent || '').trim();
      if (!code || code === '-') return;
      try {
        await navigator.clipboard.writeText(code);
        el.btnCopyInvLicense.textContent = '✅ Disalin!';
        setTimeout(() => { el.btnCopyInvLicense.textContent = '📋 Salin'; }, 1800);
      } catch (e) {
        prompt('Salin Kode Lisensi berikut:', code);
      }
    });
  }

  if (el.btnGotoActivateTab) {
    el.btnGotoActivateTab.addEventListener('click', () => {
      const code = (el.invLicenseKeyText && el.invLicenseKeyText.textContent || '').trim();
      el.tabBtnActivate.click();
      if (code && code !== '-' && el.actLicenseKey) {
        el.actLicenseKey.value = code;
        el.actLicenseKey.focus();
      }
    });
  }

  // Activate via license key
  el.activateForm.addEventListener('submit', async e => {
    e.preventDefault();
    el.actFeedback.textContent = 'Memvalidasi kode lisensi...';
    el.actFeedback.style.color = '#64748b';
    try {
      const res = await fetch('/api/billing/activate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: el.actLicenseKey.value.trim(),
          email: el.actEmail.value.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        el.actFeedback.textContent = '❌ ' + (data.error || 'Aktivasi gagal.');
        el.actFeedback.style.color = '#dc2626';
        return;
      }
      el.actFeedback.textContent = '✅ Lisensi valid! Membuka aplikasi...';
      el.actFeedback.style.color = '#059669';
      await unlockAppWithSubscription(data.subscription);
    } catch (err) {
      el.actFeedback.textContent = 'Gagal terhubung ke server aktivasi.';
      el.actFeedback.style.color = '#dc2626';
    }
  });

  async function downloadQrisImage(src, invoiceId, btnEl) {
    if (!src) return;
    const safeInv = String(invoiceId || 'QRIS').replace(/[^a-zA-Z0-9_-]+/g, '-');
    let ext = 'png';
    const dataMime = src.match(/^data:image\/([a-zA-Z0-9+.-]+);/i);
    if (dataMime) {
      ext = dataMime[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    } else {
      const urlExt = src.split('?')[0].match(/\.([a-zA-Z0-9]{2,5})$/);
      if (urlExt) ext = urlExt[1].toLowerCase();
    }
    const fileName = `QRIS-Pembayaran-${safeInv}.${ext}`;

    const triggerLink = (href, revokeAfter = false) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = fileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revokeAfter) {
        setTimeout(() => URL.revokeObjectURL(href), 2000);
      }
    };

    const origText = btnEl ? btnEl.textContent : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '⏳ Mengunduh QR...';
    }
    try {
      if (src.startsWith('data:')) {
        const res = await fetch(src);
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        triggerLink(objUrl, true);
      } else {
        try {
          const res = await fetch(src, { mode: 'cors' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          triggerLink(objUrl, true);
        } catch (err) {
          triggerLink(src, false);
        }
      }
      if (btnEl) {
        btnEl.textContent = '✅ QR Terunduh';
        setTimeout(() => { btnEl.textContent = origText; }, 1800);
      }
    } catch (e) {
      window.open(src, '_blank', 'noopener,noreferrer');
      if (btnEl) btnEl.textContent = origText;
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  if (el.invDestInfo) {
    el.invDestInfo.addEventListener('click', e => {
      const btn = e.target.closest('button[data-qris-download]');
      if (!btn) return;
      downloadQrisImage(el.invDestInfo.dataset.qrisSrc || '', el.invDestInfo.dataset.qrisInvoice || '', btn);
    });
  }

  el.btnSubLogout.addEventListener('click', async () => {
    if (!confirm('Keluar dari sesi lisensi berbayar di browser ini?')) return;
    await fetch('/api/billing/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    location.reload();
  });

  window.BillingGate = {
    boot: async function (onUnlocked) {
      onUnlockedCallback = onUnlocked;
      await checkSubscriptionAndBoot();
    }
  };
})();
