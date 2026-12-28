const MAT = { zebrada: ['Corrente zebrada', 'm'], vermelha: ['Corrente vermelha', 'm'], pedestal: ['Pedestal', 'un'], cone: ['Cone', 'un'] };
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (v, m) => `${Number(v).toLocaleString('pt-BR')} ${MAT[m][1]}`;
const dia = d => d.split('-').reverse().join('/');
const hoje = () => new Date().toLocaleDateString('sv-SE');
let db;

function aviso(msg) { const a = $('#aviso'); a.textContent = msg || ''; a.hidden = !msg; if (msg) scrollTo(0, 0); }
async function ok(consulta) { const { data, error } = await consulta; if (error) throw new Error(error.message); return data; }
// O Supabase limita cada resposta; busca em páginas
async function todos(criar) {
  let tudo = [], lote;
  do { lote = await ok(criar().range(tudo.length, tudo.length + 999)); tudo = tudo.concat(lote); } while (lote.length);
  return tudo;
}
const pessoas = () => todos(() => db.from('iso_pessoas').select('*').order('nome').order('id'));
const saldos = () => todos(() => db.from('iso_saldos').select('*').order('pessoa_id').order('material'));
const opcoes = lista => '<option value="">Selecione</option>' + lista.map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
const tabela = (cab, linhas) => `<div class="tab"><table><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr>${linhas.join('') || `<tr><td colspan="${cab.length}">Nada registrado.</td></tr>`}</table></div>`;

// Trata erros e impede envio duplo
function enviar(form, acao) {
  form.onsubmit = async e => {
    e.preventDefault(); aviso();
    const b = form.querySelector('.p'); b.disabled = true;
    try { await acao(); } catch (err) { aviso(err.message); }
    b.disabled = false;
  };
}

const telas = {
  async saida() { await movimento('saida'); },
  async devolucao() { await movimento('devolucao'); },

  async pessoas() {
    const lista = await pessoas();
    $('#tela').innerHTML = `<form id="f"><h2 id="t">Nova pessoa</h2>
      <label>Nome<input id="nome" required></label><label>Cargo<input id="cargo" required></label>
      <button class="p">Salvar pessoa</button></form>
      <section><label>Pesquisar<input id="busca"></label><div id="lista"></div></section>`;
    let id = null;
    const desenhar = () => {
      const q = $('#busca').value.toLowerCase();
      $('#lista').innerHTML = lista.filter(p => `${p.nome} ${p.cargo}`.toLowerCase().includes(q)).map(p =>
        `<div class="linha"><span><b>${esc(p.nome)}</b><br>${esc(p.cargo)}${p.ativo ? '' : ' (desativada)'}</span>
        <button data-e="${p.id}">Editar</button><button data-a="${p.id}">${p.ativo ? 'Desativar' : 'Reativar'}</button></div>`).join('') || 'Nenhuma pessoa encontrada.';
    };
    desenhar(); $('#busca').oninput = desenhar;
    $('#lista').onclick = async e => {
      const { e: ed, a } = e.target.dataset, p = lista.find(x => x.id === (ed || a));
      if (!p) return;
      if (ed) { id = p.id; $('#nome').value = p.nome; $('#cargo').value = p.cargo; $('#t').textContent = 'Editar pessoa'; scrollTo(0, 0); return; }
      try { await ok(db.from('iso_pessoas').update({ ativo: !p.ativo }).eq('id', p.id)); await rota(); } catch (err) { aviso(err.message); }
    };
    enviar($('#f'), async () => {
      const dados = { nome: $('#nome').value.trim(), cargo: $('#cargo').value.trim() };
      await ok(id ? db.from('iso_pessoas').update(dados).eq('id', id) : db.from('iso_pessoas').insert(dados));
      await rota();
    });
  },

  async fichas() {
    const [lista, sal] = await Promise.all([pessoas(), saldos()]);
    $('#tela').innerHTML = `<div class="noprint"><label>Pesquisar<input id="busca"></label><div class="cards" id="cards"></div></div><div id="ficha"></div>`;
    const desenhar = () => $('#cards').innerHTML = lista.filter(p => p.nome.toLowerCase().includes($('#busca').value.toLowerCase())).map(p =>
      `<button data-id="${p.id}"><b>${esc(p.nome)}</b><br>${esc(p.cargo)}${p.ativo ? '' : ' (desativada)'}<br>${sal.some(s => s.pessoa_id === p.id && s.saldo > 0) ? 'Com material em posse' : 'Sem pendências'}</button>`).join('');
    desenhar(); $('#busca').oninput = desenhar;
    $('#cards').onclick = async e => {
      const p = lista.find(x => x.id === e.target.closest('button')?.dataset.id);
      if (!p) return;
      try {
        const h = await todos(() => db.from('iso_movimentos').select('*').eq('pessoa_id', p.id).order('data').order('id'));
        const total = (m, t) => h.filter(x => x.material === m && x.tipo === t).reduce((s, x) => s + Math.round(x.quantidade * 100), 0) / 100;
        const atual = await saldos();
        const hist = (titulo, tipo) => `<h3>${titulo}</h3>` + tabela(['Data', 'Material', 'Quantidade', 'Local'],
          h.filter(x => x.tipo === tipo).map(x => `<tr><td>${dia(x.data)}</td><td>${MAT[x.material][0]}</td><td>${num(x.quantidade, x.material)}</td><td>${esc(x.local)}</td></tr>`));
        $('#ficha').innerHTML = `<section><h2>${esc(p.nome)}</h2><p>${esc(p.cargo)}. Emitido em ${dia(hoje())}.</p>
          <button class="p noprint" id="pdf">Imprimir ou salvar em PDF</button><h3>Saldo atual</h3>` +
          tabela(['Material', 'Retirado', 'Devolvido', 'Em posse'], Object.keys(MAT).map(m =>
            `<tr><td>${MAT[m][0]}</td><td>${num(total(m, 'saida'), m)}</td><td>${num(total(m, 'devolucao'), m)}</td><td><b>${num(atual.find(s => s.pessoa_id === p.id && s.material === m)?.saldo || 0, m)}</b></td></tr>`)) +
          hist('Retiradas', 'saida') + hist('Devoluções', 'devolucao') + '</section>';
        $('#pdf').onclick = () => print();
        $('#ficha').scrollIntoView();
      } catch (err) { aviso(err.message); }
    };
  }
};

async function movimento(tipo) {
  const dev = tipo === 'devolucao';
  const [lista, sal, locais] = await Promise.all([pessoas(), saldos(),
    ok(db.from('iso_movimentos').select('local').order('id', { ascending: false }).limit(500))]);
  const posse = id => sal.filter(s => s.pessoa_id === id && s.saldo > 0);
  $('#tela').innerHTML = `<form id="f"><h2>${dev ? 'Devolução de material' : 'Saída de material'}</h2>
    <label>Encarregado ou técnico<select id="pessoa" required>${opcoes(lista.filter(p => dev ? posse(p.id).length : p.ativo))}</select></label>
    <label>Cargo<input id="cargo" readonly></label>
    <label>Local<input id="local" list="locais" required></label><datalist id="locais">${[...new Set(locais.map(l => l.local))].map(l => `<option value="${esc(l)}">`).join('')}</datalist>
    <label>${dev ? 'Data da devolução' : 'Data da retirada'}<input id="data" type="date" value="${hoje()}" required></label>
    <div id="posse"></div><div id="itens"></div>
    <p><button type="button" id="mais">Adicionar material</button></p>
    <button class="p">${dev ? 'Registrar devolução' : 'Registrar saída'}</button></form>`;
  let lote = crypto.randomUUID();
  const linha = () => {
    const d = document.createElement('div'); d.className = 'linha';
    d.innerHTML = `<select aria-label="Material">${Object.entries(MAT).map(([k, v]) => `<option value="${k}">${v[0]} (${v[1]})</option>`).join('')}</select>
      <input type="number" aria-label="Quantidade" placeholder="Qtd." min="0.01" step="0.01" required><button type="button">Remover</button>`;
    const [s, q, b] = d.children;
    s.onchange = () => { q.step = q.min = MAT[s.value][1] === 'm' ? '0.01' : '1'; };
    b.onclick = () => d.remove();
    $('#itens').append(d);
  };
  linha(); $('#mais').onclick = linha;
  $('#pessoa').onchange = e => {
    $('#cargo').value = lista.find(p => p.id === e.target.value)?.cargo || '';
    if (dev) $('#posse').innerHTML = '<p><b>Em posse:</b> ' + posse(e.target.value).map(s => `${MAT[s.material][0]}: ${num(s.saldo, s.material)}`).join('; ') + '</p>';
  };
  $('#f').oninput = () => { lote = crypto.randomUUID(); };
  $('#itens').addEventListener('click', () => { lote = crypto.randomUUID(); });
  enviar($('#f'), async () => {
    const itens = [...$('#itens').children].map(d => ({ material: d.children[0].value, quantidade: Number(d.children[1].value) }));
    if (!itens.length) throw new Error('Adicione ao menos um material.');
    if (!confirm(`Confirmar ${dev ? 'devolução' : 'saída'}?\n` + itens.map(i => `${MAT[i.material][0]}: ${num(i.quantidade, i.material)}`).join('\n'))) return;
    await ok(db.rpc('iso_registrar', { p_lote: lote, p_pessoa: $('#pessoa').value, p_tipo: tipo, p_data: $('#data').value, p_local: $('#local').value, p_itens: itens }));
    await rota(); aviso('Registro salvo.');
  });
}

async function rota() {
  aviso();
  const { data: { session } } = await db.auth.getSession();
  $('#nav').hidden = !session;
  if (!session) {
    $('#tela').innerHTML = `<form id="f"><h2>Entrar</h2><label>E-mail<input id="email" type="email" required></label><label>Senha<input id="senha" type="password" required></label><button class="p">Entrar</button></form>`;
    return enviar($('#f'), async () => {
      const { error } = await db.auth.signInWithPassword({ email: $('#email').value, password: $('#senha').value });
      if (error) throw new Error('Não foi possível entrar: ' + error.message);
      await rota();
    });
  }
  const nome = telas[location.hash.slice(1)] ? location.hash.slice(1) : 'saida';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + nome));
  $('#tela').textContent = 'Carregando…';
  try { await telas[nome](); }
  catch (err) { $('#tela').textContent = 'Não foi possível carregar os dados.'; aviso(err.message); }
}


(async () => {
  try {
    if (!window.supabase) {
      throw new Error('Biblioteca do Supabase não carregada. Verifique sua internet.');
    }

    const SUPABASE_URL = 'https://pwlsbpvttcxrnhopjqnc.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_GiwduYC41DIlTWeBAxUoZg_F6849LRY';

    db = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY
    );

    addEventListener('hashchange', rota);

    $('#sair').onclick = async () => {
      await db.auth.signOut();
      await rota();
    };

    await rota();

  } catch (err) {
    $('#tela').textContent = 'Sistema não conectado ao banco de dados.';
    aviso(err.message);
  }
})();

