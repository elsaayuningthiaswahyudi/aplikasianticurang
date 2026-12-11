/**
 * Modul Gerbang Berlangganan Berbayar (Rp 100.000 / Bulan).
 * Mengelola pemeriksaan lisensi dari server, pembuatan tagihan (invoice),
 * konfirmasi pembayaran, aktivasi kode lisensi, dan pemuatan bank soal terproteksi.
 */
(function () {
  const el = {
    viewPaywall: document.getElementById('view-paywall'),
    paywallReasonBox: document.getElementById('paywall-reason-box'),
    paywallReasonText: document.getElementById('paywall-reason-text'),
    paywallPriceText: document.getElementById('paywall-price-text'),
    tabBtnSubscribe: document.getElementById('tab-btn-subscribe'),
    tabBtnActivate: document.getElementById('tab-btn-activate'),
    tabPaneSubscribe: document.getElementById('tab-pane-subscribe'),
    tabPaneActivate: document.getElementById('tab-pane-activate'),

    subForm: document.getElementById('subscription-order-form'),
    subName: document.getElementById('sub-customer-name'),
    subEmail: document.getElementById('sub-customer-email'),
    subPhone: document.getElementById('sub-customer-phone'),
    subMethod: document.getElementById('sub-payment-method'),

    invoiceBox: document.getElementById('invoice-payment-box'),
    invIdDisplay: document.getElementById('inv-id-display'),
    invAmountDisplay: document.getElementById('inv-amount-display'),
    invMethodDisplay: document.getElementById('inv-method-display'),
    invDestInfo: document.getElementById('inv-destination-info'),
    invStatusBadge: document.getElementById('inv-status-badge'),
    invProofForm: document.getElementById('inv-proof-form'),
    invProofNote: document.getElementById('inv-proof-note'),
    invWaLink: document.getElementById('inv-wa-link'),
    btnCheckInvoicePaid: document.getElementById('btn-check-invoice-paid'),
    btnNewOrder: document.getElementById('btn-new-order'),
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
  let questionsLoaded = false;

  function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src + '?t=' + Date.now();
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Gagal memuat ' + src));
      document.body.appendChild(s);
    });
  }

  async function ensureProtectedQuestionsLoaded() {
    if (questionsLoaded && window.SAS_QUESTIONS && window.SAS_QUESTIONS['7'] && window.SAS_QUESTIONS['8'] && window.SAS_QUESTIONS['9']) {
      return;
    }
    await Promise.all([
      loadScript('/api/questions/7.js'),
      loadScript('/api/questions/8.js'),
      loadScript('/api/questions/9.js')
    ]);
    questionsLoaded = true;
  }

  function showPaywall(reasonMsg) {
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewPaywall.classList.add('active');
    el.subPill.classList.add('hidden');
    if (reasonMsg && reasonMsg !== 'Belum ada sesi langganan aktif.') {
      el.paywallReasonText.textContent = reasonMsg;
      el.paywallReasonBox.classList.remove('hidden');
    } else {
      el.paywallReasonBox.classList.add('hidden');
    }
  }

  async function unlockAppWithSubscription(sub) {
    try {
      await ensureProtectedQuestionsLoaded();
      el.viewPaywall.classList.remove('active');
      el.subPill.classList.remove('hidden');
      el.subPillText.textContent = `💎 Aktif: ${sub.customerName} (${sub.daysLeft} hari tersisa)`;
      localStorage.removeItem('sas_pending_invoice_id');
      if (typeof window.SASAppInit === 'function') {
        window.SASAppInit(sub);
      }
    } catch (err) {
      showPaywall('Sesi tidak valid atau masa berlangganan telah berakhir. Silakan aktivasi ulang.');
    }
  }

  async function fetchBillingInfo() {
    try {
      const res = await fetch('/api/billing/info', { credentials: 'same-origin' });
      if (!res.ok) return;
      billingInfo = await res.json();
      el.paywallPriceText.textContent = `${formatRupiah(billingInfo.priceIdr)} / bulan`;
    } catch (e) {}
  }

  async function renderInvoiceDetails(invoiceData) {
    el.subForm.classList.add('hidden');
    el.invoiceBox.classList.remove('hidden');
    el.invIdDisplay.textContent = invoiceData.invoiceId;
    el.invAmountDisplay.textContent = formatRupiah(invoiceData.amountIdr);
    el.invMethodDisplay.textContent = invoiceData.paymentMethod;

    const info = billingInfo || {};
    const destLines = [];
    if (invoiceData.paymentMethod.includes('Bank')) {
      destLines.push(`<strong>Rekening Tujuan:</strong> ${invoiceData.bankInfo || info.bankInfo || '-'}`);
    } else {
      destLines.push(`<strong>Pembayaran Digital / QRIS:</strong> ${invoiceData.ewalletInfo || info.ewalletInfo || '-'}`);
      destLines.push(`<strong>Alternatif Bank:</strong> ${invoiceData.bankInfo || info.bankInfo || '-'}`);
    }
    el.invDestInfo.innerHTML = destLines.join('<br>');

    const waNumber = (invoiceData.whatsappAdmin || info.whatsappAdmin || '6281200000000').replace(/[^0-9]/g, '');
    const waText = encodeURIComponent(
      `Halo Admin, saya sudah melakukan pembayaran Rp 100.000/bulan untuk Aplikasi SAS SMP Anti-Curang.\nNo. Tagihan: ${invoiceData.invoiceId}\nMohon verifikasi dan aktifkan lisensi saya.`
    );
    el.invWaLink.href = `https://wa.me/${waNumber}?text=${waText}`;
    updateInvoiceStatusBadge(invoiceData.invoiceStatus || 'waiting_payment');
  }

  function updateInvoiceStatusBadge(status) {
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
      el.invStatusBadge.textContent = '💳 Menunggu Pembayaran Rp 100.000';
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
      updateInvoiceStatusBadge(data.invoiceStatus);
      if (data.paid) {
        el.invFeedback.textContent = `✅ Pembayaran terverifikasi! Kode Lisensi Anda: ${data.licenseKey}. Membuka aplikasi...`;
        el.invFeedback.style.color = '#059669';
        await checkSubscriptionAndBoot();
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
    await fetchBillingInfo();
    try {
      const res = await fetch('/api/subscription/status', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        showPaywall(data.error || data.reason || 'Server pembayaran belum siap.');
        return;
      }
      if (data.subscribed && data.subscription) {
        await unlockAppWithSubscription(data.subscription);
      } else {
        showPaywall(data.reason);
        if (currentInvoiceId) {
          const invRes = await fetch('/api/billing/invoice-status?invoiceId=' + encodeURIComponent(currentInvoiceId), { credentials: 'same-origin' });
          if (invRes.ok) {
            const invData = await invRes.json();
            if (invData.paid) {
              await checkSubscriptionAndBoot();
              return;
            }
            renderInvoiceDetails(invData);
          } else {
            localStorage.removeItem('sas_pending_invoice_id');
            currentInvoiceId = null;
          }
        }
      }
    } catch (err) {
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
      paymentMethod: el.subMethod.value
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
  });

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

  el.btnSubLogout.addEventListener('click', async () => {
    if (!confirm('Keluar dari sesi lisensi berbayar di browser ini?')) return;
    await fetch('/api/billing/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    location.reload();
  });

  // Boot check
  checkSubscriptionAndBoot();
})();
