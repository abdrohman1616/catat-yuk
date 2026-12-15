let budgets = [];
let assets = [];
let wishlists = [];

async function loadBudgetAndAssetsData() {
  if (!currentSpaceId) return;

  const [budRes, astRes, wishRes] = await Promise.all([
    sb.from('budgets').select('*').eq('space_id', currentSpaceId).order('created_at', { ascending: false }),
    sb.from('assets').select('*').eq('space_id', currentSpaceId).order('created_at', { ascending: false }),
    sb.from('wishlists').select('*').eq('space_id', currentSpaceId).order('created_at', { ascending: false })
  ]);

  budgets = budRes.data || [];
  assets = astRes.data || [];
  wishlists = wishRes.data || [];

  populateBudgetCategoryDropdown();
  renderNetWorthAndSections();
}

function populateBudgetCategoryDropdown() {
  const sel = document.getElementById('budget-category-id');
  if (!sel) return;
  const expCats = (categories || []).filter(c => c.type === 'expense');
  sel.innerHTML = '<option value="">-- Semua / Umum --</option>' +
    expCats.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
}

function computeNetWorthSummary() {
  const liquidCash = (accounts || [])
    .filter(a => !a.is_archived && a.account_mode === 'debit')
    .reduce((sum, a) => sum + Number(a.current_balance || 0), 0);

  const nonLiquidAssets = (assets || [])
    .reduce((sum, a) => sum + Number(a.estimated_value || 0), 0);

  const receivablesOpen = (typeof debtsReceivables !== 'undefined' ? debtsReceivables : [])
    .filter(d => d.entry_kind !== 'debt' && d.status !== 'settled')
    .reduce((sum, d) => sum + Number(d.remaining_amount || 0), 0);

  const totalAssets = liquidCash + nonLiquidAssets + receivablesOpen;

  const debtsOpen = (typeof debtsReceivables !== 'undefined' ? debtsReceivables : [])
    .filter(d => d.entry_kind === 'debt' && d.status !== 'settled')
    .reduce((sum, d) => sum + Number(d.remaining_amount || 0), 0);

  const loanPrincipalOpen = (typeof recurringBills !== 'undefined' ? recurringBills : [])
    .filter(b => b.bill_kind !== 'bill' && b.status === 'active')
    .reduce((sum, b) => sum + Number(b.remaining_principal || 0), 0);

  const totalLiabilities = debtsOpen + loanPrincipalOpen;
  const netWorth = totalAssets - totalLiabilities;

  return { liquidCash, nonLiquidAssets, receivablesOpen, totalAssets, totalLiabilities, netWorth };
}

function renderNetWorthAndSections() {
  const nw = computeNetWorthSummary();

  const nwEl = document.getElementById('stat-net-worth');
  const astEl = document.getElementById('stat-total-assets');
  const liaEl = document.getElementById('stat-total-liabilities');

  if (nwEl) nwEl.textContent = formatRp(nw.netWorth);
  if (astEl) astEl.textContent = formatRp(nw.totalAssets);
  if (liaEl) liaEl.textContent = formatRp(nw.totalLiabilities);

  renderBudgetsList();
  renderAssetsList();
  renderWishlists();
}

async function submitBudget(e) {
  e.preventDefault();
  if (!currentSpaceId || !currentUser) return;

  const title = document.getElementById('budget-title').value.trim();
  const categoryId = document.getElementById('budget-category-id').value || null;
  const monthlyLimit = Number(document.getElementById('budget-limit').value || 0);
  const notes = document.getElementById('budget-notes').value.trim() || null;

  if (!title || monthlyLimit <= 0) return alert('Lengkapi nama budget dan batas nominal bulanan.');

  const { error } = await sb.from('budgets').insert({
    space_id: currentSpaceId,
    category_id: categoryId,
    title,
    monthly_limit: monthlyLimit,
    notes,
    created_by: currentUser.id
  });

  if (error) return alert('Gagal menyimpan budget: ' + error.message);
  document.getElementById('budget-form').reset();
  await loadBudgetAndAssetsData();
}

async function deleteBudget(id) {
  if (!confirm('Hapus anggaran ini?')) return;
  await sb.from('budgets').delete().eq('id', id);
  await loadBudgetAndAssetsData();
}

function renderBudgetsList() {
  const box = document.getElementById('budgets-list');
  if (!box) return;

  const monthVal = document.getElementById('filter-month')?.value || new Date().toISOString().slice(0, 7);
  const monthlyExpenses = (transactions || []).filter(t => t.type === 'expense' && t.tx_date?.startsWith(monthVal));

  if (budgets.length === 0) {
    box.innerHTML = `<div class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">Belum ada budget bulanan diatur.</div>`;
    return;
  }

  box.innerHTML = budgets.map(b => {
    const spent = monthlyExpenses
      .filter(t => !b.category_id || t.category_id === b.category_id)
      .reduce((sum, t) => sum + Number(t.amount || 0) + Number(t.admin_fee || 0), 0);

    const limit = Number(b.monthly_limit || 1);
    const pct = Math.min(100, Math.round((spent / limit) * 100));
    const over = spent > limit;
    const catName = b.category_id ? (categories.find(c => c.id === b.category_id)?.name || 'Kategori') : 'Semua Pengeluaran';

    return `
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-sm text-slate-900">${b.title}</p>
            <p class="text-[11px] text-slate-500">${catName}${b.notes ? ' • ' + b.notes : ''}</p>
          </div>
          <div class="text-right">
            <p class="text-xs font-bold ${over ? 'text-rose-600' : 'text-slate-800'}">${formatRp(spent)} / ${formatRp(limit)}</p>
            <button onclick="deleteBudget('${b.id}')" class="text-[11px] text-rose-500 hover:underline">Hapus</button>
          </div>
        </div>
        <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
          <div class="h-full ${over ? 'bg-rose-600' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-600'}" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

async function submitAsset(e) {
  e.preventDefault();
  if (!currentSpaceId || !currentUser) return;

  const assetType = document.getElementById('asset-type').value;
  const name = document.getElementById('asset-name').value.trim();
  const estimatedValue = Number(document.getElementById('asset-value').value || 0);
  const acquisitionCost = Number(document.getElementById('asset-cost').value || 0);
  const notes = document.getElementById('asset-notes').value.trim() || null;

  if (!name || estimatedValue < 0) return alert('Lengkapi nama aset dan nilai estimasi.');

  const { error } = await sb.from('assets').insert({
    space_id: currentSpaceId,
    asset_type: assetType,
    name,
    estimated_value: estimatedValue,
    acquisition_cost: acquisitionCost,
    notes,
    created_by: currentUser.id
  });

  if (error) return alert('Gagal menyimpan aset: ' + error.message);
  document.getElementById('asset-form').reset();
  await loadBudgetAndAssetsData();
}

async function deleteAsset(id) {
  if (!confirm('Hapus aset ini?')) return;
  await sb.from('assets').delete().eq('id', id);
  await loadBudgetAndAssetsData();
}

function renderAssetsList() {
  const box = document.getElementById('assets-list');
  if (!box) return;

  if (assets.length === 0) {
    box.innerHTML = `<div class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">Belum ada aset non-kas tercatat (emas, properti, kendaraan, dll).</div>`;
    return;
  }

  const labelMap = {
    property: 'Properti',
    gold_investment: 'Emas & Investasi',
    vehicle: 'Kendaraan',
    other: 'Aset Lainnya'
  };

  box.innerHTML = assets.map(a => `
    <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3">
      <div>
        <span class="text-[10px] font-bold uppercase text-indigo-600">${labelMap[a.asset_type] || a.asset_type}</span>
        <p class="font-bold text-sm text-slate-900">${a.name}</p>
        ${a.notes ? `<p class="text-[11px] text-slate-500">${a.notes}</p>` : ''}
      </div>
      <div class="text-right">
        <p class="font-bold text-sm text-emerald-700">${formatRp(a.estimated_value)}</p>
        <button onclick="deleteAsset('${a.id}')" class="text-[11px] text-rose-500 hover:underline">Hapus</button>
      </div>
    </div>
  `).join('');
}

async function submitWishlist(e) {
  e.preventDefault();
  if (!currentSpaceId || !currentUser) return;

  const title = document.getElementById('wish-title').value.trim();
  const targetAmount = Number(document.getElementById('wish-target').value || 0);
  const savedAmount = Number(document.getElementById('wish-saved').value || 0);
  const targetDate = document.getElementById('wish-date').value || null;
  const priority = document.getElementById('wish-priority').value;

  if (!title || targetAmount <= 0) return alert('Lengkapi nama wishlist dan target dana.');

  const { error } = await sb.from('wishlists').insert({
    space_id: currentSpaceId,
    title,
    target_amount: targetAmount,
    saved_amount: savedAmount,
    target_date: targetDate,
    priority,
    is_achieved: savedAmount >= targetAmount,
    created_by: currentUser.id
  });

  if (error) return alert('Gagal menyimpan wishlist: ' + error.message);
  document.getElementById('wish-form').reset();
  await loadBudgetAndAssetsData();
}

async function addWishlistSaving(id) {
  const item = wishlists.find(w => w.id === id);
  if (!item) return;
  const addStr = prompt(`Tambah tabungan untuk "${item.title}" (Rp):`, '100000');
  if (!addStr) return;
  const addAmt = Number(addStr);
  if (isNaN(addAmt) || addAmt <= 0) return alert('Nominal tidak valid.');

  const nextSaved = Number(item.saved_amount || 0) + addAmt;
  const achieved = nextSaved >= Number(item.target_amount);

  await sb.from('wishlists').update({
    saved_amount: nextSaved,
    is_achieved: achieved
  }).eq('id', id);

  await loadBudgetAndAssetsData();
}

async function deleteWishlist(id) {
  if (!confirm('Hapus item wishlist ini?')) return;
  await sb.from('wishlists').delete().eq('id', id);
  await loadBudgetAndAssetsData();
}

function renderWishlists() {
  const box = document.getElementById('wishlists-list');
  if (!box) return;

  if (wishlists.length === 0) {
    box.innerHTML = `<div class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">Belum ada target wishlist.</div>`;
    return;
  }

  box.innerHTML = wishlists.map(w => {
    const target = Number(w.target_amount || 1);
    const saved = Number(w.saved_amount || 0);
    const pct = Math.min(100, Math.round((saved / target) * 100));

    return `
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-sm text-slate-900">${w.title} ${w.is_achieved ? '<span class="text-emerald-600 text-xs">✓ Tercapai</span>' : ''}</p>
            <p class="text-[11px] text-slate-500">Prioritas: ${w.priority}${w.target_date ? ' • Target: ' + w.target_date : ''}</p>
          </div>
          <div class="text-right">
            <p class="text-xs font-bold text-slate-800">${formatRp(saved)} / ${formatRp(target)} (${pct}%)</p>
            <div class="flex items-center justify-end gap-2 mt-0.5">
              <button onclick="addWishlistSaving('${w.id}')" class="text-[11px] text-emerald-600 font-semibold hover:underline">+ Nabung</button>
              <button onclick="deleteWishlist('${w.id}')" class="text-[11px] text-rose-500 hover:underline">Hapus</button>
            </div>
          </div>
        </div>
        <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
          <div class="h-full bg-indigo-600" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');
}
