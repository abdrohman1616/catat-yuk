let debtsReceivables = [];
let debtPayments = [];
let activeDebtFilter = 'all';

async function loadDebtsAndSplitData() {
  if (!currentSpaceId) return;

  const [debtsRes, payRes] = await Promise.all([
    sb.from('debts_receivables')
      .select('*')
      .eq('space_id', currentSpaceId)
      .order('created_at', { ascending: false }),
    sb.from('debt_payments')
      .select('*')
      .eq('space_id', currentSpaceId)
      .order('paid_date', { ascending: false })
  ]);

  debtsReceivables = debtsRes.data || [];
  debtPayments = payRes.data || [];

  populateDebtAccountDropdown();
  renderDebtsSummaryAndList();
}

function populateDebtAccountDropdown() {
  const activeAcc = (accounts || []).filter(a => !a.is_archived);
  const opts = '<option value="">-- Tanpa Tautan Akun --</option>' +
    activeAcc.map(a => `<option value="${a.id}">${a.name}${a.product_name ? ' - ' + a.product_name : ''}</option>`).join('');

  const createAccEl = document.getElementById('debt-account-id');
  const payAccEl = document.getElementById('pay-debt-account-id');
  if (createAccEl) createAccEl.innerHTML = opts;
  if (payAccEl) payAccEl.innerHTML = opts;
}

function setDebtFilter(filterVal) {
  activeDebtFilter = filterVal;
  ['all', 'receivable', 'debt', 'split_bill'].forEach(k => {
    const btn = document.getElementById('debt-filter-' + k);
    if (!btn) return;
    if (k === filterVal) {
      btn.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white';
    } else {
      btn.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200';
    }
  });
  renderDebtsSummaryAndList();
}

function toggleSplitBillFields() {
  const kind = document.getElementById('debt-kind').value;
  const splitBox = document.getElementById('split-bill-extra');
  const totalLabel = document.getElementById('debt-total-label');
  const owedLabel = document.getElementById('debt-owed-label');

  if (kind === 'split_bill') {
    splitBox.classList.remove('hidden');
    totalLabel.textContent = 'Total Tagihan Patungan (Rp)';
    owedLabel.textContent = 'Bagian Orang Lain / Piutang (Rp)';
    recalcSplitShare();
  } else {
    splitBox.classList.add('hidden');
    totalLabel.textContent = 'Nominal Utama (Rp)';
    owedLabel.textContent = kind === 'debt' ? 'Nominal Hutang (Rp)' : 'Nominal Piutang (Rp)';
  }
}

function recalcSplitShare() {
  const kind = document.getElementById('debt-kind').value;
  if (kind !== 'split_bill') return;

  const total = Math.max(0, Number(document.getElementById('debt-total-amount').value || 0));
  const participants = Math.max(2, Number(document.getElementById('split-participants').value || 2));
  const myCount = Math.min(participants - 1, Math.max(0, Number(document.getElementById('split-my-count').value || 1)));

  const myShare = Math.round((total * myCount) / participants);
  const owed = Math.max(0, total - myShare);

  document.getElementById('split-my-share-preview').textContent = formatRp(myShare);
  document.getElementById('debt-owed-amount').value = owed;
}

async function submitDebtOrSplit(e) {
  e.preventDefault();
  if (!currentSpaceId || !currentUser) return;

  const kind = document.getElementById('debt-kind').value;
  const counterparty = document.getElementById('debt-counterparty').value.trim();
  const title = document.getElementById('debt-title').value.trim();
  const totalAmount = Number(document.getElementById('debt-total-amount').value || 0);
  const dueDate = document.getElementById('debt-due-date').value || null;
  const linkedAccountId = document.getElementById('debt-account-id').value || null;
  const notes = document.getElementById('debt-notes').value.trim() || null;

  let myShareAmount = 0;
  let owedAmount = 0;

  if (kind === 'split_bill') {
    const participants = Math.max(2, Number(document.getElementById('split-participants').value || 2));
    const myCount = Math.min(participants - 1, Math.max(0, Number(document.getElementById('split-my-count').value || 1)));
    myShareAmount = Math.round((totalAmount * myCount) / participants);
    owedAmount = Number(document.getElementById('debt-owed-amount').value || Math.max(0, totalAmount - myShareAmount));
  } else {
    owedAmount = Number(document.getElementById('debt-owed-amount').value || totalAmount);
  }

  if (!counterparty || !title || owedAmount <= 0) {
    return alert('Lengkapi nama pihak, judul, dan nominal yang valid.');
  }

  const { error } = await sb.from('debts_receivables').insert({
    space_id: currentSpaceId,
    entry_kind: kind,
    counterparty_name: counterparty,
    title,
    total_amount: Math.max(totalAmount, owedAmount),
    my_share_amount: myShareAmount,
    owed_amount: owedAmount,
    remaining_amount: owedAmount,
    due_date: dueDate,
    status: 'open',
    linked_account_id: linkedAccountId,
    notes,
    created_by: currentUser.id
  });

  if (error) return alert('Gagal menyimpan catatan hutang/split bill: ' + error.message);

  document.getElementById('debt-form').reset();
  toggleSplitBillFields();
  await loadDebtsAndSplitData();
}

function openDebtPaymentModal(debtId) {
  const item = debtsReceivables.find(d => d.id === debtId);
  if (!item) return;

  document.getElementById('pay-debt-id').value = item.id;
  document.getElementById('pay-debt-info').textContent =
    `${item.title} (${item.counterparty_name}) • Sisa: ${formatRp(item.remaining_amount)}`;
  document.getElementById('pay-debt-amount').value = item.remaining_amount;
  document.getElementById('pay-debt-date').value = new Date().toISOString().slice(0, 10);
  if (item.linked_account_id) {
    document.getElementById('pay-debt-account-id').value = item.linked_account_id;
  }
  document.getElementById('pay-debt-notes').value = '';
  document.getElementById('debt-payment-modal').classList.remove('hidden');
}

function closeDebtPaymentModal() {
  document.getElementById('debt-payment-modal').classList.add('hidden');
}

async function submitDebtPayment(e) {
  e.preventDefault();
  const debtId = document.getElementById('pay-debt-id').value;
  const item = debtsReceivables.find(d => d.id === debtId);
  if (!item) return;

  const payAmt = Number(document.getElementById('pay-debt-amount').value || 0);
  const payDate = document.getElementById('pay-debt-date').value;
  const accId = document.getElementById('pay-debt-account-id').value || null;
  const notes = document.getElementById('pay-debt-notes').value.trim() || null;

  if (payAmt <= 0) return alert('Nominal pembayaran harus lebih dari 0.');
  if (payAmt > Number(item.remaining_amount)) {
    return alert('Nominal melebihi sisa tagihan (' + formatRp(item.remaining_amount) + ').');
  }

  const { error: payErr } = await sb.from('debt_payments').insert({
    space_id: currentSpaceId,
    debt_id: item.id,
    account_id: accId,
    amount: payAmt,
    paid_date: payDate,
    notes,
    created_by: currentUser.id
  });
  if (payErr) return alert('Gagal mencatat pembayaran: ' + payErr.message);

  const newRemaining = Math.max(0, Number(item.remaining_amount) - payAmt);
  const newStatus = newRemaining === 0 ? 'settled' : 'partial';

  const { error: updErr } = await sb.from('debts_receivables')
    .update({ remaining_amount: newRemaining, status: newStatus })
    .eq('id', item.id);
  if (updErr) return alert('Gagal memperbarui sisa saldo: ' + updErr.message);

  if (accId) {
    const acc = accounts.find(a => a.id === accId);
    if (acc && acc.account_mode === 'debit') {
      // Piutang & split bill diterima menambah saldo akun; hutang dibayar mengurangi saldo akun
      const delta = item.entry_kind === 'debt' ? -payAmt : +payAmt;
      await sb.from('accounts')
        .update({ current_balance: Number(acc.current_balance) + delta })
        .eq('id', acc.id);
      if (typeof loadSpaceData === 'function') await loadSpaceData();
    }
  }

  closeDebtPaymentModal();
  await loadDebtsAndSplitData();
}

async function deleteDebtItem(debtId) {
  if (!confirm('Hapus catatan hutang/piutang/split bill ini beserta riwayat cicilannya?')) return;
  const { error } = await sb.from('debts_receivables').delete().eq('id', debtId);
  if (error) return alert('Gagal menghapus: ' + error.message);
  await loadDebtsAndSplitData();
}

function renderDebtsSummaryAndList() {
  const openReceivables = debtsReceivables
    .filter(d => d.entry_kind !== 'debt' && d.status !== 'settled')
    .reduce((sum, d) => sum + Number(d.remaining_amount), 0);

  const openDebts = debtsReceivables
    .filter(d => d.entry_kind === 'debt' && d.status !== 'settled')
    .reduce((sum, d) => sum + Number(d.remaining_amount), 0);

  const splitMyExpense = debtsReceivables
    .filter(d => d.entry_kind === 'split_bill')
    .reduce((sum, d) => sum + Number(d.my_share_amount || 0), 0);

  const recEl = document.getElementById('stat-receivable-open');
  const debtEl = document.getElementById('stat-debt-open');
  const splitEl = document.getElementById('stat-split-share');
  if (recEl) recEl.textContent = formatRp(openReceivables);
  if (debtEl) debtEl.textContent = formatRp(openDebts);
  if (splitEl) splitEl.textContent = formatRp(splitMyExpense);

  const listEl = document.getElementById('debts-list');
  if (!listEl) return;

  const filtered = debtsReceivables.filter(d => activeDebtFilter === 'all' || d.entry_kind === activeDebtFilter);
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">Belum ada catatan pada filter ini.</div>`;
    return;
  }

  listEl.innerHTML = filtered.map(d => {
    const badgeMap = {
      receivable: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-700">PIUTANG</span>',
      debt: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-rose-100 text-rose-700">HUTANG</span>',
      split_bill: '<span class="px-2 py-0.5 text-[10px] font-bold rounded-md bg-indigo-100 text-indigo-700">SPLIT BILL</span>'
    };
    const statusMap = {
      open: '<span class="text-[10px] font-semibold text-amber-600">Belum Lunas</span>',
      partial: '<span class="text-[10px] font-semibold text-sky-600">Cicilan</span>',
      settled: '<span class="text-[10px] font-semibold text-emerald-600">Lunas</span>'
    };

    const itemPayments = debtPayments.filter(p => p.debt_id === d.id);
    const payHistoryHtml = itemPayments.length > 0
      ? `<div class="mt-2 pt-2 border-t border-slate-100 space-y-1">
          ${itemPayments.map(p => `
            <div class="flex justify-between text-[11px] text-slate-500">
              <span>${p.paid_date}${p.notes ? ' • ' + p.notes : ''}</span>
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
              ${badgeMap[d.entry_kind] || ''}
              ${statusMap[d.status] || ''}
              <span class="font-bold text-sm text-slate-900">${d.title}</span>
            </div>
            <p class="text-xs text-slate-600 mt-1">Pihak: <span class="font-semibold">${d.counterparty_name}</span>${d.due_date ? ' • Jatuh tempo: ' + d.due_date : ''}</p>
            ${d.entry_kind === 'split_bill'
              ? `<p class="text-[11px] text-slate-500 mt-0.5">Total Patungan: ${formatRp(d.total_amount)} • Bagian Kamu (Pengeluaran Bersih): <span class="font-semibold text-slate-700">${formatRp(d.my_share_amount)}</span></p>`
              : ''}
            ${d.notes ? `<p class="text-[11px] text-slate-400 mt-0.5">${d.notes}</p>` : ''}
          </div>
          <div class="text-right shrink-0">
            <p class="text-[11px] text-slate-400">Sisa</p>
            <p class="font-bold text-base text-slate-900">${formatRp(d.remaining_amount)}</p>
            <p class="text-[11px] text-slate-400">dari ${formatRp(d.owed_amount)}</p>
          </div>
        </div>

        <div class="flex items-center justify-end gap-3 pt-1 text-xs">
          ${d.status !== 'settled'
            ? `<button onclick="openDebtPaymentModal('${d.id}')" class="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700">Catat Bayar</button>`
            : ''}
          <button onclick="deleteDebtItem('${d.id}')" class="text-rose-500 hover:underline">Hapus</button>
        </div>
        ${payHistoryHtml}
      </div>
    `;
  }).join('');
}
