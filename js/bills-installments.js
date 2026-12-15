let recurringBills = [];
let billPayments = [];
let activeBillFilter = 'all';

async function loadBillsAndInstallmentsData() {
  if (!currentSpaceId) return;

  const [billsRes, payRes] = await Promise.all([
    sb.from('recurring_bills')
      .select('*')
      .eq('space_id', currentSpaceId)
      .order('due_day', { ascending: true })
      .order('created_at', { ascending: false }),
    sb.from('bill_payments')
      .select('*')
      .eq('space_id', currentSpaceId)
      .order('paid_date', { ascending: false })
  ]);

  recurringBills = billsRes.data || [];
  billPayments = payRes.data || [];

  populateBillAccountDropdown();
  toggleBillKindFields();
  renderBillsSummaryAndList();
}

function populateBillAccountDropdown() {
  const activeAcc = (accounts || []).filter(a => !a.is_archived);
  const opts = '<option value="">-- Tanpa Potong Saldo Otomatis --</option>' +
    activeAcc.map(a => `<option value="${a.id}">${a.name}${a.product_name ? ' - ' + a.product_name : ''}</option>`).join('');

  const createAccEl = document.getElementById('bill-account-id');
  const payAccEl = document.getElementById('pay-bill-account-id');
  if (createAccEl) createAccEl.innerHTML = opts;
  if (payAccEl) payAccEl.innerHTML = opts;
}

function setBillFilter(filterVal) {
  activeBillFilter = filterVal;
  ['all', 'bill', 'installment', 'mortgage'].forEach(k => {
    const btn = document.getElementById('bill-filter-' + k);
    if (!btn) return;
    if (k === filterVal) {
      btn.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white';
    } else {
      btn.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200';
    }
  });
  renderBillsSummaryAndList();
}

function toggleBillKindFields() {
  const kindEl = document.getElementById('bill-kind');
  if (!kindEl) return;
  const kind = kindEl.value;

  const loanBox = document.getElementById('bill-loan-fields');
  const freqWrap = document.getElementById('bill-frequency-wrap');
  const amountLabel = document.getElementById('bill-amount-label');

  if (kind === 'bill') {
    loanBox?.classList.add('hidden');
    freqWrap?.classList.remove('hidden');
    if (amountLabel) amountLabel.textContent = 'Nominal Tagihan (Rp)';
  } else {
    loanBox?.classList.remove('hidden');
    freqWrap?.classList.add('hidden');
    if (amountLabel) amountLabel.textContent = kind === 'mortgage' ? 'Angsuran KPR / Bulan (Rp)' : 'Cicilan / Bulan (Rp)';
  }
}

async function submitRecurringBill(e) {
  e.preventDefault();
  if (!currentSpaceId || !currentUser) return;

  const kind = document.getElementById('bill-kind').value;
  const title = document.getElementById('bill-title').value.trim();
  const provider = document.getElementById('bill-provider').value.trim() || null;
  const amountPerCycle = Number(document.getElementById('bill-amount').value || 0);
  const dueDay = Number(document.getElementById('bill-due-day').value);
  const frequency = kind === 'bill' ? document.getElementById('bill-frequency').value : 'monthly';
  const linkedAccountId = document.getElementById('bill-account-id').value || null;
  const notes = document.getElementById('bill-notes').value.trim() || null;

  let totalInstallments = null;
  let paidInstallments = 0;
  let totalPrincipal = 0;
  let remainingPrincipal = 0;

  if (kind !== 'bill') {
    totalInstallments = Number(document.getElementById('bill-total-tenor').value) || null;
    paidInstallments = Math.max(0, Number(document.getElementById('bill-paid-tenor').value || 0));
    totalPrincipal = Math.max(0, Number(document.getElementById('bill-total-principal').value || 0));
    const remInput = document.getElementById('bill-remaining-principal').value;

    if (remInput !== '' && Number(remInput) >= 0) {
      remainingPrincipal = Number(remInput);
    } else if (totalPrincipal > 0 && totalInstallments && totalInstallments > 0) {
      remainingPrincipal = Math.max(0, Math.round(totalPrincipal * ((totalInstallments - paidInstallments) / totalInstallments)));
    } else if (totalPrincipal > 0) {
      remainingPrincipal = totalPrincipal;
    } else if (totalInstallments && totalInstallments > 0) {
      remainingPrincipal = Math.max(0, (totalInstallments - paidInstallments) * amountPerCycle);
    }
  }

  if (!title || amountPerCycle <= 0 || !dueDay || dueDay < 1 || dueDay > 31) {
    return alert('Lengkapi judul, nominal, dan tanggal jatuh tempo (1-31).');
  }

  const isCompleted = (kind !== 'bill' && totalInstallments && paidInstallments >= totalInstallments) ||
    (kind !== 'bill' && totalPrincipal > 0 && remainingPrincipal === 0);

  const { error } = await sb.from('recurring_bills').insert({
    space_id: currentSpaceId,
    bill_kind: kind,
    title,
    provider_or_lender: provider,
    amount_per_cycle: amountPerCycle,
    total_principal: totalPrincipal,
    remaining_principal: remainingPrincipal,
    total_installments: totalInstallments,
    paid_installments: paidInstallments,
    due_day: dueDay,
    frequency,
    status: isCompleted ? 'completed' : 'active',
    linked_account_id: linkedAccountId,
    notes,
    created_by: currentUser.id
  });

  if (error) return alert('Gagal menyimpan tagihan/cicilan/KPR: ' + error.message);

  document.getElementById('bill-form').reset();
  toggleBillKindFields();
  await loadBillsAndInstallmentsData();
}

function openBillPaymentModal(billId) {
  const b = recurringBills.find(item => item.id === billId);
  if (!b) return;

  const nextTenor = Number(b.paid_installments || 0) + 1;
  document.getElementById('pay-bill-id').value = b.id;
  document.getElementById('pay-bill-info').textContent =
    `${b.title}${b.provider_or_lender ? ' (' + b.provider_or_lender + ')' : ''} • Jatuh tempo tgl ${b.due_day}` +
    (b.total_installments ? ` • Tenor ke-${nextTenor} dari ${b.total_installments}` : '');

  document.getElementById('pay-bill-amount').value = b.amount_per_cycle;
  document.getElementById('pay-bill-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('pay-bill-tenor').value = b.total_installments ? nextTenor : '';
  if (b.linked_account_id) {
    document.getElementById('pay-bill-account-id').value = b.linked_account_id;
  }
  document.getElementById('pay-bill-notes').value = '';
  document.getElementById('bill-payment-modal').classList.remove('hidden');
}

function closeBillPaymentModal() {
  document.getElementById('bill-payment-modal').classList.add('hidden');
}

async function submitBillPayment(e) {
  e.preventDefault();
  const billId = document.getElementById('pay-bill-id').value;
  const b = recurringBills.find(item => item.id === billId);
  if (!b) return;

  const payAmount = Number(document.getElementById('pay-bill-amount').value || 0);
  const payDate = document.getElementById('pay-bill-date').value;
  const accId = document.getElementById('pay-bill-account-id').value || null;
  const tenorVal = Number(document.getElementById('pay-bill-tenor').value) || null;
  const notes = document.getElementById('pay-bill-notes').value.trim() || null;

  if (payAmount <= 0) return alert('Nominal pembayaran harus lebih dari 0.');

  const { error: payErr } = await sb.from('bill_payments').insert({
    space_id: currentSpaceId,
    bill_id: b.id,
    account_id: accId,
    amount: payAmount,
    paid_date: payDate,
    installment_no: tenorVal,
    notes,
    created_by: currentUser.id
  });
  if (payErr) return alert('Gagal mencatat pembayaran: ' + payErr.message);

  if (b.bill_kind !== 'bill') {
    const newPaidTenor = tenorVal || (Number(b.paid_installments || 0) + 1);
    const newRemaining = Math.max(0, Number(b.remaining_principal || 0) - payAmount);
    const isDone = (b.total_installments && newPaidTenor >= Number(b.total_installments)) ||
      (Number(b.remaining_principal || 0) > 0 && newRemaining === 0);

    const { error: updErr } = await sb.from('recurring_bills').update({
      paid_installments: newPaidTenor,
      remaining_principal: newRemaining,
      status: isDone ? 'completed' : 'active'
    }).eq('id', b.id);
    if (updErr) return alert('Gagal memperbarui cicilan/KPR: ' + updErr.message);
  }

  if (accId) {
    const acc = accounts.find(a => a.id === accId);
    if (acc && acc.account_mode === 'debit') {
      await sb.from('accounts')
        .update({ current_balance: Number(acc.current_balance) - payAmount })
        .eq('id', acc.id);
      if (typeof loadSpaceData === 'function') await loadSpaceData();
    }
  }

  closeBillPaymentModal();
  await loadBillsAndInstallmentsData();
}

async function deleteRecurringBill(billId) {
  if (!confirm('Hapus catatan tagihan/cicilan/KPR ini beserta riwayat pembayarannya?')) return;
  const { error } = await sb.from('recurring_bills').delete().eq('id', billId);
  if (error) return alert('Gagal menghapus: ' + error.message);
  await loadBillsAndInstallmentsData();
}

function renderBillsSummaryAndList() {
  const activeItems = recurringBills.filter(b => b.status === 'active');

  const monthlyBillsSum = activeItems
    .filter(b => b.bill_kind === 'bill' && b.frequency === 'monthly')
    .reduce((sum, b) => sum + Number(b.amount_per_cycle), 0);

  const monthlyLoanSum = activeItems
    .filter(b => b.bill_kind !== 'bill')
    .reduce((sum, b) => sum + Number(b.amount_per_cycle), 0);

  const remainingLoanPrincipal = activeItems
    .filter(b => b.bill_kind !== 'bill')
    .reduce((sum, b) => sum + Number(b.remaining_principal || 0), 0);

  const bEl = document.getElementById('stat-monthly-bills');
  const lEl = document.getElementById('stat-monthly-installments');
  const pEl = document.getElementById('stat-remaining-principal');
  if (bEl) bEl.textContent = formatRp(monthlyBillsSum);
  if (lEl) lEl.textContent = formatRp(monthlyLoanSum);
  if (pEl) pEl.textContent = formatRp(remainingLoanPrincipal);

  const listEl = document.getElementById('bills-list');
  if (!listEl) return;

  const filtered = recurringBills.filter(b => activeBillFilter === 'all' || b.bill_kind === activeBillFilter);
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">Belum ada tagihan, cicilan, atau KPR pada filter ini.</div>`;
    return;
  }

  const kindBadge = {
    bill: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-100 text-amber-800">TAGIHAN</span>',
    installment: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-sky-100 text-sky-800">CICILAN</span>',
    mortgage: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-purple-100 text-purple-800">KPR</span>'
  };

  listEl.innerHTML = filtered.map(b => {
    const tenorText = b.total_installments
      ? `Tenor: ${b.paid_installments}/${b.total_installments} bln`
      : (b.bill_kind === 'bill' ? `Siklus: ${b.frequency}` : '');

    const principalText = b.bill_kind !== 'bill' && Number(b.remaining_principal || 0) > 0
      ? ` • Sisa Pokok: <span class="font-semibold text-slate-800">${formatRp(b.remaining_principal)}</span>`
      : '';

    const statusBadge = b.status === 'completed'
      ? '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-700">LUNAS / SELESAI</span>'
      : '<span class="px-2 py-0.5 text-[10px] font-semibold text-slate-500">Aktif</span>';

    const itemPays = billPayments.filter(p => p.bill_id === b.id);
    const payHtml = itemPays.length > 0
      ? `<div class="mt-2 pt-2 border-t border-slate-100 space-y-1">
          ${itemPays.map(p => `
            <div class="flex justify-between text-[11px] text-slate-500">
              <span>${p.paid_date}${p.installment_no ? ' • Cicilan #' + p.installment_no : ''}${p.notes ? ' • ' + p.notes : ''}</span>
              <span class="font-semibold text-slate-700">${formatRp(p.amount)}</span>
            </div>
          `).join('')}
        </div>`
      : '';

    return `
      <div class="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-2">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              ${kindBadge[b.bill_kind] || ''}
              ${statusBadge}
              <span class="font-bold text-sm text-slate-900">${b.title}</span>
            </div>
            <p class="text-xs text-slate-600 mt-1">
              ${b.provider_or_lender ? `<span class="font-semibold">${b.provider_or_lender}</span> • ` : ''}
              Jatuh tempo tiap tgl <span class="font-semibold">${b.due_day}</span>
              ${tenorText ? ' • ' + tenorText : ''}
              ${principalText}
            </p>
            ${b.notes ? `<p class="text-[11px] text-slate-400 mt-0.5">${b.notes}</p>` : ''}
          </div>
          <div class="text-right shrink-0">
            <p class="text-[11px] text-slate-400">Nominal Bayar</p>
            <p class="font-bold text-base text-rose-600">${formatRp(b.amount_per_cycle)}</p>
          </div>
        </div>

        <div class="flex items-center justify-end gap-3 pt-1 text-xs">
          ${b.status === 'active'
            ? `<button onclick="openBillPaymentModal('${b.id}')" class="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700">Catat Bayar</button>`
            : ''}
          <button onclick="deleteRecurringBill('${b.id}')" class="text-rose-500 hover:underline">Hapus</button>
        </div>
        ${payHtml}
      </div>
    `;
  }).join('');
}
