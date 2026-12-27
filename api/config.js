// Entrega a configuração pública em tempo de execução.
module.exports = (req, res) => {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_ANON_KEY || '').trim();
  res.setHeader('Cache-Control', 'no-store');
  const faltando = [!url && 'SUPABASE_URL', !key && 'SUPABASE_ANON_KEY'].filter(Boolean);
  if (faltando.length) return res.status(503).json({ erro: `Configure ${faltando.join(' e ')} na Vercel (Settings → Environment Variables) e faça um Redeploy.` });
  // Nunca entregar chave secreta ao navegador
  let role = '';
  try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch { /* chave publishable não é JWT */ }
  if (key.startsWith('sb_secret_') || role === 'service_role') return res.status(500).json({ erro: 'SUPABASE_ANON_KEY contém uma chave secreta. Troque pela chave anon ou publishable.' });
  res.status(200).json({ url, key });
};
