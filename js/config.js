const SUPABASE_URL = 'https://ndgywxiwgqgbesleyutt.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_NeOge2A7y2FNTrBGR9Jftg_IqmqGwRp';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const formatRp = (num, currency = 'IDR') => {
  const val = Number(num || 0);
  if (currency && currency !== 'IDR') {
    return `${currency} ${val.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return 'Rp ' + val.toLocaleString('id-ID');
};

const maskSecret = (val, visible = false) => {
  if (!val) return '-';
  if (visible) return val;
  if (val.length <= 4) return '••••';
  return '•••• •••• ' + val.slice(-4);
};