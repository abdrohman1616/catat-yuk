let activeDetailAccountId = null;
let showSensitiveCardData = false;
let accountPockets = [];
let accountAdminFees = [];

async function openAccountDetailModal(accId) {
  activeDetailAccountId = accId;
  showSensitiveCardData = false;
  const acc = accounts.find(a => a.id === accId);
  if (!acc) return;

  const [{ data: pockets }, { data: fees }] = await Promise.all([
    sb.from('account_pockets').select('*').eq('account_id', accId).order('created_at', { ascending: true }),
    sb.from('account_admin_fees').select('*').eq('account_id', accId).order('day_of_month', { ascending: true })
  ]);

  accountPockets = pockets || [];
  accountAdminFees = fees || [];

  renderAccountDetailContent(acc);
  document.getElementById('acc-detail-modal').classList.remove('hidden');
}

function closeAccountDetailModal() {
  activeDetailAccountId = null;
  document.getElementById('acc-detail-modal').classList.add('hidden');
}

function toggleSensitiveCardView() {
  showSensitiveCardData = !showSensitiveCardData;
  const acc = accounts.find(a => a.id === activeDetailAccountId);
  if (acc) renderAccountDetailContent(acc);
}

function renderAccountDetailContent(acc) {
  document.getElementById('detail-acc-title').textContent = `${acc.name}${acc.product_name ? ' — ' + acc.product_name : ''}`;
  document.getElementById('detail-acc-meta').textContent = `${acc.account_type.toUpperCase()} • ${acc.account_mode.toUpperCase()} • ${acc.currency || 'IDR'}`;
  document.getElementById('detail-acc-balance').textContent = formatRp(
    acc.account_mode === 'debit' ? acc.current_balance : acc.credit_limit,
    acc.currency || 'IDR'
  );

  // Detail Kartu & Gambar
  document.getElementById('detail-card-number').textContent = maskSecret(acc.card_number, showSensitiveCardData);
  document.getElementById('detail-card-expiry').textContent = showSensitiveCardData ? (acc.card_expiry || '-') : (acc.card_expiry ? '••/••' : '-');
  document.getElementById('detail-card-cvv').textContent = maskSecret(acc.card_cvv, showSensitiveCardData);
  document.getElementById('detail-acc-number').textContent = acc.account_number || '-';
  document.getElementById('btn-toggle-secret').textContent = showSensitiveCardData ? 'Sembunyikan Info' : 'Tampilkan Info';

  const imgWrap = document.getElementById('detail-card-image-wrap');
  const imgEl = document.getElementById('detail-card-image');
  if (acc.card_image_url) {
    imgEl.src = acc.card_image_url;
    imgWrap.classList.remove('hidden');
  } else {
    imgWrap.classList.add('hidden');
  }

const urlInput = document.getElementById('detail-card-image-url-input');
  if (urlInput) urlInput.value = acc.card_image_url || '';
  
  // Isi form bunga & pajak
  document.getElementById('detail-interest-rate').value = acc.interest_rate || 0;
  document.getElementById('detail-interest-base').value = acc.interest_calc_base || 'monthly_avg';
  document.getElementById('detail-interest-day').value = acc.interest_day || '';
  document.getElementById('detail-has-tax').checked = !!acc.has_tax;
  document.getElementById('detail-tax-rate').value = acc.tax_rate ?? 20;
  document.getElementById('detail-tax-min').value = acc.tax_min_balance ?? 0;

  // Render Kantong
  const pocketsList = document.getElementById('detail-pockets-list');
  pocketsList.innerHTML = accountPockets.length === 0
    ? '<p class="text-xs text-slate-400">Belum ada kantong khusus di akun ini.</p>'
    : accountPockets.map(p => `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
        <div>
          <p class="font-bold text-slate-800">${p.name}</p>
          ${p.purpose ? `<p class="text-[11px] text-slate-500">${p.purpose}</p>` : ''}
        </div>
        <div class="text-right">
          <p class="font-bold text-emerald-600">${formatRp(p.balance, acc.currency || 'IDR')}</p>
          <button onclick="deletePocket('${p.id}')" class="text-[10px] text-rose-500 hover:underline">Hapus</button>
        </div>
      </div>
    `).join('');

  // Render Biaya Admin Bulanan
  const feesList = document.getElementById('detail-fees-list');
  feesList.innerHTML = accountAdminFees.length === 0
    ? '<p class="text-xs text-slate-400">Belum ada jadwal biaya admin bulanan.</p>'
    : accountAdminFees.map(f => `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
        <div>
          <p class="font-bold text-slate-800">${f.fee_name}</p>
          <p class="text-[11px] text-slate-500">Setiap tanggal ${f.day_of_month} tiap bulan</p>
        </div>
        <div class="text-right">
          <p class="font-bold text-rose-600">${formatRp(f.amount, acc.currency || 'IDR')}</p>
          <button onclick="deleteAdminFee('${f.id}')" class="text-[10px] text-rose-500 hover:underline">Hapus</button>
        </div>
      </div>
    `).join('');

  // Riwayat transaksi khusus akun ini
  const accTx = transactions.filter(t => t.account_id === acc.id || t.to_account_id === acc.id).slice(0, 15);
  const txList = document.getElementById('detail-acc-tx-list');
  txList.innerHTML = accTx.length === 0
    ? '<p class="text-xs text-slate-400">Belum ada transaksi di akun ini.</p>'
    : accTx.map(t => {
      const isIn = t.type === 'income' || (t.type === 'transfer' && t.to_account_id === acc.id);
      return `
        <div class="flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50 text-xs">
          <div class="min-w-0 pr-2">
            <p class="font-semibold text-slate-800 truncate">${t.note || t.type.toUpperCase()}</p>
            <p class="text-[11px] text-slate-400">${t.tx_date}</p>
          </div>
          <span class="font-bold shrink-0 ${isIn ? 'text-emerald-600' : 'text-rose-600'}">
            ${isIn ? '+' : '-'}${formatRp(t.amount, acc.currency || 'IDR')}
          </span>
        </div>
      `;
    }).join('');
}

async function saveCardAndInterestSettings(e) {
  e.preventDefault();
  if (!activeDetailAccountId) return;

  const existingAcc = accounts.find(a => a.id === activeDetailAccountId);
  const urlInput = document.getElementById('detail-card-image-url-input');
  const fileInput = document.getElementById('detail-card-image-file');

  let cardImageUrl = urlInput ? (urlInput.value.trim() || null) : (existingAcc?.card_image_url || null);

  if (fileInput && fileInput.files && fileInput.files[0]) {
    const file = fileInput.files[0];
    const ext = file.name.split('.').pop();
    const filePath = `${currentSpaceId}/${activeDetailAccountId}_${Date.now()}.${ext}`;

    const { error: upErr } = await sb.storage.from('card-images').upload(filePath, file, { upsert: true });
    if (upErr) {
      alert('Upload gambar kartu gagal: ' + upErr.message);
      return;
    } else {
      const { data: pubData } = sb.storage.from('card-images').getPublicUrl(filePath);
      cardImageUrl = pubData?.publicUrl || cardImageUrl;
    }
  }

  const { error } = await sb.from('accounts').update({
    account_number: document.getElementById('detail-acc-number-input').value.trim() || null,
    card_number: document.getElementById('detail-card-number-input').value.trim() || null,
    card_expiry: document.getElementById('detail-card-expiry-input').value.trim() || null,
    card_cvv: document.getElementById('detail-card-cvv-input').value.trim() || null,
    card_image_url: cardImageUrl,
    interest_rate: Number(document.getElementById('detail-interest-rate').value || 0),
    interest_calc_base: document.getElementById('detail-interest-base').value,
    interest_day: Number(document.getElementById('detail-interest-day').value) || null,
    has_tax: document.getElementById('detail-has-tax').checked,
    tax_rate: Number(document.getElementById('detail-tax-rate').value || 0),
    tax_min_balance: Number(document.getElementById('detail-tax-min').value || 0)
  }).eq('id', activeDetailAccountId);

  if (error) return alert('Gagal menyimpan pengaturan: ' + error.message);

  if (fileInput) fileInput.value = '';
  await loadSpaceData();
  await openAccountDetailModal(activeDetailAccountId);
  alert('Pengaturan kartu & bunga berhasil disimpan!');
}

async function addAccountPocket(e) {
  e.preventDefault();
  if (!activeDetailAccountId) return;
  const name = document.getElementById('pocket-name').value.trim();
  const purpose = document.getElementById('pocket-purpose').value.trim();
  const balance = Number(document.getElementById('pocket-balance').value || 0);
  if (!name) return;

  const { error } = await sb.from('account_pockets').insert({
    space_id: currentSpaceId,
    account_id: activeDetailAccountId,
    name,
    purpose: purpose || null,
    balance
  });

  if (error) return alert('Gagal menambah kantong: ' + error.message);
  document.getElementById('pocket-name').value = '';
  document.getElementById('pocket-purpose').value = '';
  document.getElementById('pocket-balance').value = '0';
  await openAccountDetailModal(activeDetailAccountId);
}

async function deletePocket(pocketId) {
  if (!confirm('Hapus kantong ini?')) return;
  await sb.from('account_pockets').delete().eq('id', pocketId);
  await openAccountDetailModal(activeDetailAccountId);
}

async function addAccountAdminFee(e) {
  e.preventDefault();
  if (!activeDetailAccountId) return;
  const feeName = document.getElementById('fee-name').value.trim();
  const amount = Number(document.getElementById('fee-amount').value || 0);
  const dayOfMonth = Number(document.getElementById('fee-day').value);
  if (!feeName || !dayOfMonth) return;

  const { error } = await sb.from('account_admin_fees').insert({
    space_id: currentSpaceId,
    account_id: activeDetailAccountId,
    fee_name: feeName,
    amount,
    day_of_month: dayOfMonth
  });

  if (error) return alert('Gagal menambah biaya admin: ' + error.message);
  document.getElementById('fee-name').value = '';
  document.getElementById('fee-amount').value = '0';
  document.getElementById('fee-day').value = '';
  await openAccountDetailModal(activeDetailAccountId);
}

async function deleteAdminFee(feeId) {
  if (!confirm('Hapus aturan biaya admin ini?')) return;
  await sb.from('account_admin_fees').delete().eq('id', feeId);
  await openAccountDetailModal(activeDetailAccountId);
}
