'use strict';
// FORJA web: mesmas regras do app Android. Dados só neste aparelho (localStorage), sem servidor.

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = s => { const n = parseFloat(String(s).trim().replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };
const fmt = d => Number.isInteger(d) ? String(d) : d.toFixed(1).replace('.', ',');
const hoje = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); };
const dataBR = dia => new Date(dia * 864e5).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
function validaSerie(carga, reps) {
  const c = num(carga); if (c === null) return 'informe a carga em kg.';
  const r = parseInt(String(reps).trim(), 10);
  if (c > 1000) return 'carga acima de 1000 kg. Confira o valor.';
  if (!Number.isInteger(r) || r < 1) return 'informe as repetições.';
  if (r > 999) return 'repetições acima de 999. Confira o valor.';
  return null;
}

/* ---------- dados ---------- */
let db = { fichas: [], series: [], medidas: [], treinos: [], macros: {}, prox: 1 };
try { db = Object.assign(db, JSON.parse(localStorage.getItem('forja') || '{}')); } catch (e) { /* dados corrompidos: começa vazio */ }
let salvou = true;
function salva() {
  try { localStorage.setItem('forja', JSON.stringify(db)); salvou = true; } catch (e) { salvou = false; }
  return salvou;
}
const novoId = () => db.prox++;
// Programa de várias semanas: a cada semana nova a carga sugerida sobe `passo` kg em relação ao último treino do exercício.
function progresso(f) {
  const p = f.prog; if (!p || !(p.semanas > 0)) return null;
  const sem = Math.max(1, Math.floor((hoje() - p.inicio) / 7) + 1);
  return { sem, total: p.semanas, passo: p.passo || 0, inicioSemana: p.inicio + (sem - 1) * 7, ativo: sem <= p.semanas };
}
const norm = s => s.trim().toLocaleLowerCase('pt-BR');
function ultima(ex) {
  const l = db.series.filter(s => norm(s.ex) === norm(ex));
  if (!l.length) return null;
  const u = l[l.length - 1];
  return { carga: u.carga, reps: u.reps, dia: u.dia, recorde: Math.max(...l.map(s => s.carga)) };
}

/* ---------- estado de tela (sobrevive a recarregar) ---------- */
let aba = 0;
let treino = null; // { fichaId, idx, volume, feitas, inicio, fim, restante, terminou, ex: {itemId: {c[], r[], ids[], rec[]}} }
try { treino = JSON.parse(localStorage.getItem('forja_treino') || 'null'); } catch (e) { treino = null; }
const salvaTreino = () => localStorage.setItem('forja_treino', JSON.stringify(treino));
function limpaTreino() { treino = null; localStorage.removeItem('forja_treino'); }

/* ---------- aviso (snackbar) ---------- */
let tAviso;
function avisar(msg, acaoTxt, acao) {
  const el = $('#aviso');
  el.innerHTML = `<span>${esc(msg)}</span>` + (acaoTxt ? `<button type="button">${esc(acaoTxt)}</button>` : '');
  el.hidden = false;
  if (acaoTxt) el.querySelector('button').onclick = () => { el.hidden = true; acao(); };
  clearTimeout(tAviso); tAviso = setTimeout(() => { el.hidden = true; }, acaoTxt ? 6000 : 4000);
}

/* ---------- vibração e tela ligada ---------- */
function vibrar(curta) { if (navigator.vibrate) navigator.vibrate(curta ? [60, 70, 110] : [400, 150, 400, 150, 400]); } // iPhone não tem vibração no navegador
let trava = null;
async function telaLigada(ligar) {
  try {
    if (ligar && 'wakeLock' in navigator && !trava) trava = await navigator.wakeLock.request('screen');
    else if (!ligar && trava) { await trava.release(); trava = null; }
  } catch (e) { trava = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && treino && !treino.terminou) { trava = null; telaLigada(true); } });

/* ---------- raiz ---------- */
const LOGO = `<svg class="logo" viewBox="0 0 750 620" role="img" aria-label="Forja"><path fill="#FF7043" d="M195 0H750L670 145H260L85 480 0 337Z"/><path fill="#FF5722" d="M215.76 36H689.02L648.75 109H238.19L82.97 406.13 41.73 336.76Z"/><path fill="#FF7043" d="M290 253H605L525 400H345L200 620H55Z"/><path fill="#FF5722" d="M309.7 289H544.42L503.61 364H325.61L180.61 584H120.8Z"/></svg>`;

function render() {
  const app = $('#app');
  if (treino) {
    const f = db.fichas.find(x => x.id === treino.fichaId);
    if (!f) { limpaTreino(); return render(); }
    app.innerHTML = treino.terminou ? telaResumo(f) : telaTreino(f);
    telaLigada(!treino.terminou);
    if (!treino.terminou) { ligaTreino(f); tique(); }
    else ligaResumo();
    return;
  }
  telaLigada(false); clearInterval(tmr);
  const abas = ['Treino', 'Fichas', 'Medidas', 'Macros'];
  const corpo = [telaInicio, telaFichas, telaMedidas, telaMacros][aba]();
  app.innerHTML = `<div class="casca"><main class="tela"><div class="miolo">${corpo}</div></main></div>` +
    `<nav class="nav" aria-label="Seções">${abas.map((t, i) => `<button type="button" data-aba="${i}" ${aba === i ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>`;
  app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = +b.dataset.aba; sub = null; render(); });
  [ligaInicio, ligaFichas, ligaMedidas, ligaMacros][aba]();
}

/* ---------- início ---------- */
function telaInicio() {
  if (sub === 'hist') return telaHist();
  return `${LOGO}<h1>FORJA</h1><div class="apagado">Forje sua força, série por série.</div><h2 style="margin-top:8px">Treino de hoje</h2>` +
    (db.fichas.length ? db.fichas.map(f => `<button type="button" class="btn grande" data-ini="${f.id}">${esc(f.nome)}</button>`).join('')
      : '<div class="apagado">Nenhuma ficha ainda. Crie a primeira na aba Fichas.</div>') +
    (db.series.length ? '<button type="button" class="btn ferro" id="bHist" style="margin-top:8px">Histórico de treinos</button>' : '');
}
function ligaInicio() {
  if (sub === 'hist') return ligaHist();
  if ($('#bHist')) $('#bHist').onclick = () => { sub = 'hist'; histN = 30; render(); };
  document.querySelectorAll('[data-ini]').forEach(b => b.onclick = () => {
    treino = { fichaId: +b.dataset.ini, idx: 0, volume: 0, feitas: 0, inicio: Date.now(), fim: 0, restante: 0, terminou: false, ex: {} };
    salvaTreino(); render();
  });
}

/* ---------- técnicas avançadas ---------- */
const TECNICAS = [
  ['drop', 'Drop-set', 'Faça a série até perto da falha, reduza a carga em 20 a 30% e continue sem descanso, por 1 ou 2 reduções.'],
  ['bi', 'Bi-set', 'Faça este exercício e o próximo seguidos, sem descanso entre eles. Descanse só depois do par.'],
  ['rest', 'Rest-pause', 'Faça a série até perto da falha, descanse 15 a 20 segundos e faça mais repetições com a mesma carga. Repita 2 vezes.'],
  ['cluster', 'Cluster', 'Divida a série em blocos de 2 a 3 repetições, com 10 a 15 segundos de pausa entre eles, usando carga mais alta.'],
  ['neg', 'Negativa lenta', 'Suba em 1 segundo e desça em 3 a 4 segundos, controlando o peso na fase de descida.'],
];
const TEC = Object.fromEntries(TECNICAS.map(t => [t[0], t]));
const opcTec = sel => `<option value="">Sem técnica</option>` + TECNICAS.map(t => `<option value="${t[0]}" ${sel === t[0] ? 'selected' : ''}>${t[1]}</option>`).join('');

/* ---------- biblioteca e modelos ---------- */
const CAT = new Map(CATALOGO.map(c => [c.id, c]));
const NOMEGRUPO = Object.fromEntries(GRUPOS);
const sem = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let sub = null;                 // null | 'bib' | 'mod' (dentro da aba Fichas)
const bib = { q: '', g: '' };
const fotos = id => `<img src="img/${id}/0.jpg" alt="" loading="lazy">`;

function listaBib() {
  const q = sem(bib.q.trim());
  const l = CATALOGO.filter(c => (!bib.g || c.g === bib.g) && (!q || sem(c.n + ' ' + c.e + ' ' + NOMEGRUPO[c.g]).includes(q)));
  return l.length ? l.map(c => `<button type="button" class="ex-card" data-cat="${esc(c.id)}">${fotos(c.id)}<span><b>${esc(c.n)}</b><small>${esc(NOMEGRUPO[c.g])} · ${esc(c.e)}</small></span></button>`).join('')
    : '<div class="apagado">Nenhum exercício encontrado.</div>';
}
function telaBib() {
  return `<button type="button" class="btn texto" id="voltar" style="align-self:flex-start;padding:0">← Fichas</button><h2>Biblioteca</h2>
    ${campo('busca', 'Buscar exercício', bib.q)}
    <div class="chips" role="group" aria-label="Grupo muscular">${[['', 'Todos'], ...GRUPOS].map(([k, n]) => `<button type="button" class="chip" data-g="${k}" aria-pressed="${bib.g === k}">${esc(n)}</button>`).join('')}</div>
    <div class="lista-ex" id="listaBib">${listaBib()}</div>`;
}
function ligaBib() {
  $('#voltar').onclick = () => { sub = null; render(); };
  const abre = () => document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => abreDemo(b.dataset.cat, true));
  $('#busca').oninput = e => { bib.q = e.target.value; $('#listaBib').innerHTML = listaBib(); abre(); };
  document.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { bib.g = b.dataset.g; render(); });
  abre();
}
function telaMod() {
  return `<button type="button" class="btn texto" id="voltar" style="align-self:flex-start;padding:0">← Fichas</button><h2>Fichas prontas</h2>
    <div class="apagado">Séries e repetições são valores usuais de musculação, não individualizados. Ajuste ao seu nível e, se tiver dúvida ou alguma condição de saúde, procure um profissional de educação física.</div>
    ${MODELOS.map((m, i) => `<section class="cartao"><b style="font-size:20px">${esc(m.n)}</b><div class="apagado">${esc(m.d)}</div>
      <ul class="pontos">${m.f.map(f => `<li><span class="cresce">${esc(f.n)}</span><span class="apagado">${f.i.length} exercícios</span></li>`).join('')}</ul>
      <button type="button" class="btn" data-mod="${i}">Adicionar ${m.f.length === 1 ? 'esta ficha' : 'estas ' + m.f.length + ' fichas'}</button></section>`).join('')}`;
}
function ligaMod() {
  $('#voltar').onclick = () => { sub = null; render(); };
  document.querySelectorAll('[data-mod]').forEach(b => b.onclick = () => {
    const m = MODELOS[+b.dataset.mod];
    for (const f of m.f) db.fichas.push({ id: novoId(), nome: f.n, itens: f.i.map(x => ({ id: novoId(), cat: x.c, nome: CAT.get(x.c).n, nota: '', series: x.s, reps: x.r, descanso: x.d })) });
    salva(); sub = null; render(); avisar(`${m.f.length === 1 ? 'Ficha adicionada' : m.f.length + ' fichas adicionadas'}. Veja em Treino.`);
  });
}

/* demonstração do exercício (modal) */
function abreDemo(id, adicionar) {
  const c = CAT.get(id); if (!c) return;
  fechaDemo();
  const m = document.createElement('div'); m.id = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', c.n);
  const add = adicionar ? `<div class="cartao" style="margin-top:8px"><b>Adicionar a uma ficha</b>
      <div class="campo"><select id="mf" aria-label="Ficha">${db.fichas.map(f => `<option value="${f.id}">${esc(f.nome)}</option>`).join('')}<option value="novo">Nova ficha</option></select><label for="mf">Ficha</label></div>
      <div class="linha">${campo('ms', 'Séries', '3', 'inputmode="numeric"')}${campo('mr', 'Reps', '10')}${campo('md', 'Desc. (s)', '60', 'inputmode="numeric"')}</div>
      <div class="campo"><select id="mt" aria-label="Técnica">${opcTec('')}</select><label for="mt">Técnica avançada</label></div>
      <button type="button" class="btn" id="mAdd">Adicionar exercício</button></div>` : '';
  m.innerHTML = `<div class="folha"><div class="linha"><h3 class="cresce">${esc(c.n)}</h3><button type="button" class="btn texto" id="mFecha" aria-label="Fechar">Fechar</button></div>
    <div class="apagado">${esc(NOMEGRUPO[c.g])} · ${esc(c.e)}</div>
    <div class="loop" role="img" aria-label="Movimento: ${esc(c.n)}"><img src="img/${esc(c.id)}/0.jpg" alt=""><img class="b" src="img/${esc(c.id)}/1.jpg" alt=""></div>
    <div class="fotos"><img src="img/${esc(c.id)}/0.jpg" alt="Posição inicial: ${esc(c.n)}"><img src="img/${esc(c.id)}/1.jpg" alt="Posição final: ${esc(c.n)}"></div>
    <div class="apagado" style="font-size:13px">As duas posições se alternam: início e fim do movimento.</div>
    <ol class="passos-ex">${c.p.map(p => `<li>${esc(p)}</li>`).join('')}</ol>
    <div class="apagado" style="font-size:14px">Comece com carga leve, mantenha a postura e pare se sentir dor.</div>${add}</div>`;
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m) fechaDemo(); };
  $('#mFecha').onclick = fechaDemo; $('#mFecha').focus();
  if (adicionar) $('#mAdd').onclick = () => {
    const sv = $('#mf').value, s = parseInt($('#ms').value, 10), d = parseInt($('#md').value, 10);
    if (!Number.isFinite(s) || !Number.isFinite(d)) return avisar('Informe séries e descanso.');
    let f = db.fichas.find(x => String(x.id) === sv);
    if (!f) { f = { id: novoId(), nome: 'Ficha ' + (db.fichas.length + 1), itens: [] }; db.fichas.push(f); }
    f.itens.push({ id: novoId(), cat: c.id, tec: $('#mt').value, nome: c.n, nota: '', series: Math.min(20, Math.max(1, s)), reps: $('#mr').value.trim() || '10', descanso: Math.min(600, Math.max(0, d)) });
    salva(); fechaDemo(); avisar(`${c.n} adicionado a ${f.nome}.`);
  };
}
function abreTroca(f, base, item) {
  const e = treino.ex[base.id];
  if (e && e.ids.some(x => x > 0)) return avisar('Desfaça as séries marcadas antes de trocar o exercício.');
  fechaDemo();
  let g = (CAT.get(item.cat) || {}).g || 'peito';
  const m = document.createElement('div'); m.id = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Trocar exercício');
  const lista = () => CATALOGO.filter(c => c.g === g && c.id !== item.cat).map(c => `<button type="button" class="ex-card" data-troca="${esc(c.id)}">${fotos(c.id)}<span><b>${esc(c.n)}</b><small>${esc(c.e)}</small></span></button>`).join('');
  const pinta = () => {
    m.querySelectorAll('[data-tg]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tg === g));
    $('#listaTroca').innerHTML = lista();
    m.querySelectorAll('[data-troca]').forEach(b => b.onclick = () => {
      const c = CAT.get(b.dataset.troca);
      treino.troca = treino.troca || {}; treino.troca[base.id] = c.id; delete treino.ex[base.id];
      if ($('#tFicha').checked) { base.cat = c.id; base.nome = c.n; salva(); }
      salvaTreino(); fechaDemo(); render(); avisar(`Trocado por ${c.n}.`);
    });
  };
  m.innerHTML = `<div class="folha"><div class="linha"><h3 class="cresce">Trocar ${esc(item.nome)}</h3><button type="button" class="btn texto" id="mFecha">Fechar</button></div>
    <div class="apagado">Escolha outro exercício do mesmo músculo ou de outro grupo. Por padrão a troca vale só para este treino.</div>
    <div class="chips" role="group" aria-label="Grupo muscular">${GRUPOS.map(([k, n]) => `<button type="button" class="chip" data-tg="${k}" aria-pressed="false">${esc(n)}</button>`).join('')}</div>
    <label class="marca"><input type="checkbox" id="tFicha"> Trocar também na ficha</label>
    <div class="lista-ex" id="listaTroca"></div></div>`;
  document.body.appendChild(m);
  m.onclick = ev => { if (ev.target === m) fechaDemo(); };
  $('#mFecha').onclick = fechaDemo;
  m.querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { g = b.dataset.tg; pinta(); });
  pinta();
}
function fechaDemo() { const m = $('#modal'); if (m) m.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') fechaDemo(); });

/* ---------- fichas ---------- */
const campo = (id, rotulo, valor = '', extra = '', cls = '') => `<div class="campo ${cls}"><input id="${id}" value="${esc(valor)}" ${extra} aria-label="${esc(rotulo)}" placeholder=" "><label for="${id}">${esc(rotulo)}</label></div>`;
let confirmaExcluir = 0;
function telaFichas() {
  if (sub === 'bib') return telaBib();
  if (sub === 'mod') return telaMod();
  return `<h2>Fichas</h2><div class="linha"><button type="button" class="btn ferro" id="bBib" style="flex:1">Biblioteca de exercícios</button><button type="button" class="btn ferro" id="bMod" style="flex:1">Fichas prontas</button></div><div class="linha">${campo('nova', 'Nova ficha (ex.: Treino A)', '', 'enterkeyhint="done" data-enter="#criar"')}<button type="button" class="btn" id="criar">Criar</button></div>` +
    db.fichas.map(f => `<section class="cartao" aria-label="${esc(f.nome)}">
      <div class="linha"><b class="cresce" style="font-size:20px">${esc(f.nome)}</b>
        <button type="button" class="btn perigo" data-exf="${f.id}">${confirmaExcluir === f.id ? 'Confirmar exclusão' : 'Excluir'}</button></div>
      ${f.itens.map(i => `<div class="linha"><span class="cresce">${esc(i.nome)} — ${i.series}×${esc(i.reps)}, ${i.descanso}s${i.nota ? `<br><small class="apagado">${esc(i.nota)}</small>` : ''}<br><select class="mini" data-tec="${f.id}:${i.id}" aria-label="Técnica de ${esc(i.nome)}">${opcTec(i.tec)}</select></span>${i.cat ? `<button type="button" class="btn texto" data-demo="${esc(i.cat)}">Como fazer</button>` : ''}<button type="button" class="btn texto" data-mv="${f.id}:${i.id}:-1" aria-label="Mover ${esc(i.nome)} para cima">↑</button><button type="button" class="btn texto" data-mv="${f.id}:${i.id}:1" aria-label="Mover ${esc(i.nome)} para baixo">↓</button><button type="button" class="btn texto" data-exi="${f.id}:${i.id}" aria-label="Remover ${esc(i.nome)}">✕</button></div>`).join('')}
      ${campo('t' + f.id, 'Nota do exercício (opcional)')}
      <div class="campo"><select id="te${f.id}" aria-label="Técnica">${opcTec('')}</select><label for="te${f.id}">Técnica avançada</label></div>
      ${campo('n' + f.id, 'Exercício', '', `enterkeyhint="done" data-enter="[data-add='${f.id}']"`)}
      <div class="linha">${campo('s' + f.id, 'Séries', '3', 'inputmode="numeric"')}${campo('r' + f.id, 'Reps', '10')}${campo('d' + f.id, 'Desc. (s)', '60', 'inputmode="numeric"')}</div>
      <button type="button" class="btn" data-add="${f.id}">Adicionar exercício</button>
      <div class="apagado" style="margin-top:6px">${progresso(f) ? (progresso(f).ativo ? `Programa: semana ${progresso(f).sem} de ${progresso(f).total}` : 'Programa concluído') : 'Sem programa de semanas'}</div>
      <div class="linha">${campo('ps' + f.id, 'Semanas', f.prog ? f.prog.semanas : '', 'inputmode="numeric"')}${campo('pk' + f.id, '+kg por semana', f.prog ? fmt(f.prog.passo || 0) : '', 'inputmode="decimal"')}</div>
      <button type="button" class="btn ferro" data-prog="${f.id}">Salvar programa (começa hoje)</button></section>`).join('') + blocoBackup();
}
function ligaFichas() {
  if (sub === 'bib') return ligaBib();
  if (sub === 'mod') return ligaMod();
  $('#bBib').onclick = () => { sub = 'bib'; render(); };
  $('#bMod').onclick = () => { sub = 'mod'; render(); };
  $('#bExp').onclick = exportaBackup;
  $('#bImp').onclick = () => $('#arq').click();
  $('#arq').onchange = e => { importaBackup(e.target.files[0]); e.target.value = ''; };
  document.querySelectorAll('[data-demo]').forEach(b => b.onclick = () => abreDemo(b.dataset.demo, false));
  $('#criar').onclick = () => { const n = $('#nova').value.trim(); if (n) { db.fichas.push({ id: novoId(), nome: n, itens: [] }); salva(); render(); } };
  document.querySelectorAll('[data-exf]').forEach(b => b.onclick = () => {
    const id = +b.dataset.exf;
    if (confirmaExcluir === id) { db.fichas = db.fichas.filter(f => f.id !== id); confirmaExcluir = 0; salva(); } else confirmaExcluir = id;
    render();
  });
  document.querySelectorAll('[data-exi]').forEach(b => b.onclick = () => {
    const [fi, ii] = b.dataset.exi.split(':').map(Number); const f = db.fichas.find(x => x.id === fi);
    f.itens = f.itens.filter(i => i.id !== ii); salva(); render();
  });
  document.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const [fi, ii, d] = b.dataset.mv.split(':').map(Number), f = db.fichas.find(x => x.id === fi);
    const a = f.itens.findIndex(x => x.id === ii), z = a + d;
    if (z < 0 || z >= f.itens.length) return;
    [f.itens[a], f.itens[z]] = [f.itens[z], f.itens[a]]; salva(); render();
  });
  document.querySelectorAll('[data-tec]').forEach(sel => sel.onchange = () => {
    const [fi, ii] = sel.dataset.tec.split(':').map(Number);
    db.fichas.find(x => x.id === fi).itens.find(x => x.id === ii).tec = sel.value; salva();
  });
  document.querySelectorAll('[data-prog]').forEach(b => b.onclick = () => {
    const id = +b.dataset.prog, f = db.fichas.find(x => x.id === id);
    const sem = parseInt($('#ps' + id).value, 10) || 0, passo = num($('#pk' + id).value) ?? 0;
    if (sem < 0 || sem > 52 || passo > 20) return avisar('Semanas até 52 e aumento até 20 kg por semana.');
    f.prog = sem > 0 ? { semanas: sem, passo, inicio: hoje() } : null;
    salva(); render(); avisar(sem > 0 ? 'Programa salvo. A semana 1 começa hoje.' : 'Programa removido.');
  });
  document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const id = +b.dataset.add, f = db.fichas.find(x => x.id === id);
    const nome = $('#n' + id).value.trim(), s = parseInt($('#s' + id).value, 10), d = parseInt($('#d' + id).value, 10);
    if (!nome || !Number.isFinite(s) || !Number.isFinite(d)) return avisar('Preencha exercício, séries e descanso.');
    f.itens.push({ id: novoId(), tec: $('#te' + id).value, nota: $('#t' + id).value.trim(), nome, series: Math.min(20, Math.max(1, s)), reps: $('#r' + id).value.trim() || '10', descanso: Math.min(600, Math.max(0, d)) });
    salva(); render();
  });
}

/* ---------- treino ---------- */
// Troca "só hoje": o item da ficha continua o mesmo; o treino usa o exercício escolhido no lugar dele.
function efetivo(base) {
  const c = treino.troca && CAT.get(treino.troca[base.id]);
  return c ? { ...base, cat: c.id, nome: c.n } : base;
}
function sessaoAnterior(ex) { // séries do último dia (antes de hoje) em que o exercício foi feito
  const l = db.series.filter(x => norm(x.ex) === norm(ex) && x.dia < hoje());
  if (!l.length) return [];
  const d = Math.max(...l.map(x => x.dia));
  return l.filter(x => x.dia === d);
}
// Ordem de hoje: começa igual à ficha e pode mudar durante o treino ("deixar para depois") sem alterar a ficha.
function ordem(f) {
  const ids = f.itens.map(i => i.id);
  if (!treino.ordem || treino.ordem.length !== ids.length || treino.ordem.some(id => !ids.includes(id))) treino.ordem = ids;
  return treino.ordem.map(id => f.itens.find(i => i.id === id));
}
function exAtual(f) {
  const base = ordem(f)[treino.idx];
  if (!base) return null;
  const item = efetivo(base);
  if (!treino.ex[base.id]) {
    const u = ultima(item.nome), pr = progresso(f);
    const sobe = u && pr && pr.ativo && pr.passo && u.dia < pr.inicioSemana ? pr.passo : 0;
    treino.ex[base.id] = {
      c: Array(item.series).fill(u ? fmt(Math.min(1000, u.carga + sobe)) : ''),
      r: Array(item.series).fill(u ? String(u.reps) : (parseInt(item.reps, 10) ? String(parseInt(item.reps, 10)) : '')),
      ids: Array(item.series).fill(0), rec: Array(item.series).fill(0), tentou: Array(item.series).fill(0),
    };
  }
  return { item, base, e: treino.ex[base.id], u: ultima(item.nome) };
}
function telaTreino(f) {
  if (!f.itens.length) return `<div class="resumo"><h2>Ficha vazia</h2><div class="apagado">Adicione exercícios na aba Fichas.</div><button type="button" class="btn" id="vazia">Voltar ao início</button></div>`;
  const { item, e, u } = exAtual(f);
  const ant = sessaoAnterior(item.nome);
  const prox = e.ids.indexOf(0), total = f.itens.length, ultimo = treino.idx + 1 === total, pr = progresso(f);
  const nrec = e.rec.map((v, i) => v ? num(e.c[i]) : null).filter(v => v !== null);
  const hist = u ? `<div class="hist">Última <b>${fmt(u.carga)}&nbsp;kg&nbsp;×&nbsp;${u.reps}</b> &nbsp; Recorde <b>${fmt(u.recorde)}&nbsp;kg</b></div>` : '<div class="hist" style="color:var(--brasa)">Primeira vez neste exercício</div>';
  const linhas = item.series ? Array.from({ length: item.series }, (_, s) => {
    const feita = e.ids[s] > 0, erro = e.tentou[s] && !feita;
    const ek = erro && (num(e.c[s]) === null || num(e.c[s]) > 1000), er = erro && !(parseInt(e.r[s], 10) >= 1 && parseInt(e.r[s], 10) <= 999);
    const cls = feita ? (e.rec[s] ? 'feita recorde' : 'feita') : (s === prox ? 'proxima' : '');
    return `<div class="serie">${s === prox ? `<div class="passos"><button type="button" class="btn contorno" data-passo="-2.5">−2,5 kg</button><button type="button" class="btn contorno" data-passo="2.5">+2,5 kg</button></div>` : ''}
      <div class="linha"><span class="num">${s + 1}</span>
        <div class="k">${campo('c' + s, ant[s] ? `kg · antes ${fmt(ant[s].carga)}×${ant[s].reps}` : 'kg', e.c[s], `inputmode="decimal" data-c="${s}" ${feita ? 'disabled' : ''}`, ek ? 'erro' : '')}</div>
        <div class="r">${campo('r' + s, 'reps', e.r[s], `inputmode="numeric" data-r="${s}" ${feita ? 'disabled' : ''}`, er ? 'erro' : '')}</div>
        <button type="button" class="ok ${cls}" data-ok="${s}" aria-label="${feita ? 'Desfazer série ' : 'Marcar série '}${s + 1}${feita ? '' : ' como feita'}">${feita ? '✓' : 'OK'}</button></div></div>`;
  }).join('') : '';
  return `<div class="treino">
    <div class="cab"><div class="topo"><span>Exercício ${treino.idx + 1} de ${total}</span><button type="button" class="btn texto" id="sair">Sair</button></div>
      <h2>${esc(item.nome)}</h2><div class="apagado" style="font-weight:500">Meta: ${item.series}×${esc(item.reps)} · descanso ${item.descanso}s</div>${hist}
      <div class="linha" style="gap:20px">${item.cat ? '<button type="button" class="btn texto" id="demo" style="padding:0;min-height:36px">Como fazer</button>' : ''}<button type="button" class="btn texto" id="troca" style="padding:0;min-height:36px">Trocar exercício</button><button type="button" class="btn texto" id="evo" style="padding:0;min-height:36px">Evolução</button></div>
      <div class="linha" style="gap:20px">${treino.idx > 0 ? '<button type="button" class="btn texto" id="ant" style="padding:0;min-height:36px">← Exercício anterior</button>' : ''}${!ultimo ? '<button type="button" class="btn texto" id="depois" style="padding:0;min-height:36px">Deixar para depois</button>' : ''}</div>
      ${item.tec && TEC[item.tec] ? `<div class="tec"><b>${TEC[item.tec][1]}.</b> ${esc(TEC[item.tec][2])}</div>` : ''}
      ${pr ? `<div class="apagado">${pr.ativo ? `Semana ${pr.sem} de ${pr.total}${pr.passo ? ` · +${fmt(pr.passo)} kg por semana` : ''}` : 'Programa concluído'}</div>` : ''}
      ${item.nota ? `<div class="nota">${esc(item.nota)}</div>` : ''}
      ${nrec.length ? `<div class="rec">Novo recorde&nbsp;${fmt(Math.max(...nrec))}&nbsp;kg</div>` : ''}</div>
    <div class="series" id="lista">${linhas}</div>
    <div class="descanso-slot" id="slot"></div>
    <button type="button" class="btn proximo ${prox < 0 ? '' : 'ferro'}" id="proximo">${ultimo ? 'Finalizar treino' : 'Próximo exercício'}</button></div>`;
}
function ligaTreino(f) {
  if ($('#vazia')) return $('#vazia').onclick = () => { limpaTreino(); render(); };
  const { item, base, e } = exAtual(f);
  const lista = $('#lista'), prox = e.ids.indexOf(0);
  if (prox >= 0) { const alvo = lista.children[prox]; if (alvo) lista.scrollTop = Math.max(0, alvo.offsetTop - lista.clientHeight + alvo.offsetHeight + 8); }
  document.querySelectorAll('[data-c]').forEach(i => i.oninput = () => { e.c[+i.dataset.c] = i.value; salvaTreino(); });
  document.querySelectorAll('[data-r]').forEach(i => i.oninput = () => { e.r[+i.dataset.r] = i.value; salvaTreino(); });
  document.querySelectorAll('[data-passo]').forEach(b => b.onclick = () => {
    for (let i = prox; i < item.series; i++) if (e.ids[i] === 0) e.c[i] = fmt(Math.min(1000, Math.max(0, (num(e.c[i]) ?? 0) + +b.dataset.passo)));
    salvaTreino(); render();
  });
  document.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => marca(f, item, e, +b.dataset.ok));
  if ($('#demo')) $('#demo').onclick = () => abreDemo(item.cat, false);
  $('#troca').onclick = () => abreTroca(f, base, item);
  $('#evo').onclick = () => abreEvolucao(item.nome);
  const vai = () => { treino.restante = 0; treino.fimDescanso = 0; salvaTreino(); render(); };
  if ($('#ant')) $('#ant').onclick = () => { treino.idx--; vai(); };
  if ($('#depois')) $('#depois').onclick = () => { treino.ordem.push(treino.ordem.splice(treino.idx, 1)[0]); vai(); avisar('Exercício movido para o fim do treino de hoje.'); };
  $('#sair').onclick = () => avisar('Sair do treino? As séries marcadas ficam salvas.', 'Sair', () => { limpaTreino(); render(); });
  $('#proximo').onclick = () => {
    const faltam = e.ids.filter(x => x === 0).length;
    const ir = () => { if (treino.idx + 1 === f.itens.length) { fechaTreino(f); } else treino.idx++; treino.restante = 0; treino.fimDescanso = 0; salvaTreino(); render(); };
    if (faltam > 0) avisar(`Faltam ${faltam} ${faltam === 1 ? 'série' : 'séries'}. Avançar mesmo assim?`, 'Avançar', ir); else ir();
  };
}
function marca(f, item, e, s) {
  if (e.ids[s] > 0) { // ✓ desfaz
    const i = db.series.findIndex(x => x.id === e.ids[s]);
    if (i >= 0) { const x = db.series[i]; treino.volume -= x.carga * x.reps; treino.feitas--; db.series.splice(i, 1); salva(); }
    e.ids[s] = 0; e.rec[s] = 0; salvaTreino(); return render();
  }
  e.tentou[s] = 1;
  const msg = validaSerie(e.c[s], e.r[s]);
  if (msg) { salvaTreino(); render(); return avisar(`Série ${s + 1}: ${msg}`); }
  const c = num(e.c[s]), r = parseInt(e.r[s], 10), u = ultima(item.nome);
  const hist = u ? u.recorde : Infinity;
  const hojeMax = Math.max(0, ...e.c.map((v, i) => (i !== s && e.ids[i] > 0 ? num(v) ?? 0 : 0)));
  const id = novoId();
  db.series.push({ id, dia: hoje(), ex: item.nome, carga: c, reps: r });
  if (!salva()) { db.series.pop(); return avisar(`Não foi possível salvar a série ${s + 1}. Tente de novo.`); }
  e.ids[s] = id; treino.volume += c * r; treino.feitas++;
  if (u && c > Math.max(hist, hojeMax)) { e.rec[s] = 1; vibrar(true); }
  if (item.descanso > 0) { treino.fimDescanso = Date.now() + item.descanso * 1000; treino.restante = 1; }
  salvaTreino(); render();
}

function fechaTreino(f) {
  treino.terminou = true; treino.fim = Date.now();
  const ant = db.treinos.filter(t => t.fichaId === f.id).pop();
  treino.anterior = ant ? { volume: ant.volume, dia: ant.dia } : null;
  db.treinos.push({ id: novoId(), fichaId: f.id, dia: hoje(), volume: treino.volume, series: treino.feitas });
  salva();
}

/* cronômetro: só o cartão se atualiza (digitar nos campos não perde o foco) */
let tmr;
function tique() {
  clearInterval(tmr);
  const slot = $('#slot'); if (!slot || !treino) return;
  const desenha = seg => {
    if (seg === 0) { slot.innerHTML = ''; return; }
    const pronto = seg < 0;
    slot.innerHTML = `<div class="descanso">${pronto ? '<div class="t" role="status">PRONTO</div><button type="button" class="btn contorno" id="fechar">Fechar</button>'
      : `<div class="t">${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}</div><button type="button" class="btn contorno" id="mais">+15s</button><button type="button" class="btn contorno" id="pular">Pular</button>`}</div>`;
    const z = () => { treino.fimDescanso = 0; treino.restante = 0; salvaTreino(); desenha(0); clearInterval(tmr); };
    if (pronto) $('#fechar').onclick = z; else { $('#pular').onclick = z; $('#mais').onclick = () => { treino.fimDescanso += 15000; salvaTreino(); }; }
  };
  let pronto = 0;
  const passo = () => {
    if (!treino) return clearInterval(tmr);
    if (pronto) { if (Date.now() > pronto + 10000) { clearInterval(tmr); desenha(0); } return; }
    if (!treino.fimDescanso) return desenha(0);
    const seg = Math.max(0, Math.ceil((treino.fimDescanso - Date.now()) / 1000));
    if (seg === 0) { vibrar(false); treino.fimDescanso = 0; salvaTreino(); pronto = Date.now(); return desenha(-1); }
    desenha(seg);
  };
  passo(); tmr = setInterval(passo, 250);
}

/* ---------- resumo ---------- */
function telaResumo(f) {
  const min = Math.max(0, Math.round((treino.fim - treino.inicio) / 60000));
  return `<div class="resumo"><h2>Treino concluído</h2><div class="apagado">${esc(f.nome)}</div><div class="apagado" style="margin-top:16px">Volume</div>
    <div class="vol">${Math.round(treino.volume).toLocaleString('pt-BR')} kg</div><div class="apagado">${min} min · ${treino.feitas} ${treino.feitas === 1 ? 'série' : 'séries'}</div>${comparacao()}
    <button type="button" class="btn" id="volta" style="margin-top:24px;min-width:240px">Voltar ao início</button></div>`;
}
function comparacao() {
  const a = treino.anterior;
  if (!a) return '<div class="apagado" style="margin-top:8px">Primeiro treino desta ficha. Na próxima vez você vê a comparação.</div>';
  const dif = treino.volume - a.volume, pct = a.volume > 0 ? Math.round(dif / a.volume * 100) : null;
  const sinal = dif > 0 ? '+' : dif < 0 ? '−' : '';
  return `<div style="margin-top:8px">Treino anterior (${dataBR(a.dia)}): <b>${Math.round(a.volume).toLocaleString('pt-BR')} kg</b></div>
    <div class="vol2">${sinal}${Math.abs(Math.round(dif)).toLocaleString('pt-BR')} kg${pct === null ? '' : ` (${sinal}${Math.abs(pct)}%)`}</div>`;
}
function ligaResumo() { $('#volta').onclick = () => { limpaTreino(); render(); }; }

/* ---------- histórico de treinos ---------- */
let histN = 30;
function sessoes() { // um treino por dia, montado a partir das séries registradas
  const por = new Map();
  for (const x of db.series) {
    const s = por.get(x.dia) || { dia: x.dia, ex: new Map(), vol: 0, n: 0 };
    const k = norm(x.ex), e = s.ex.get(k) || { nome: x.ex, sets: [] };
    e.sets.push(x); s.ex.set(k, e); s.vol += x.carga * x.reps; s.n++; por.set(x.dia, s);
  }
  return [...por.values()].sort((a, b) => b.dia - a.dia);
}
function telaHist() {
  const ss = sessoes(), lim = hoje() - 30;
  const rec = new Set();
  for (const nome of new Map(db.series.map(x => [norm(x.ex), x.ex])).values()) evolucao(nome).forEach((p, i) => { if (i > 0 && p.rec) rec.add(norm(nome) + '|' + p.dia); });
  const fichaNome = id => (db.fichas.find(f => f.id === id) || { nome: 'Ficha apagada' }).nome;
  const cartao = s => {
    const fichas = [...new Set(db.treinos.filter(t => t.dia === s.dia).map(t => fichaNome(t.fichaId)))];
    const dia = new Date(s.dia * 864e5).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
    return `<details class="cartao"><summary><b>${esc(dia)}</b>${fichas.length ? ' · ' + esc(fichas.join(' + ')) : ''}<br><span class="apagado">${Math.round(s.vol).toLocaleString('pt-BR')} kg · ${s.n} ${s.n === 1 ? 'série' : 'séries'} · ${s.ex.size} ${s.ex.size === 1 ? 'exercício' : 'exercícios'}</span></summary>
      ${[...s.ex.entries()].map(([k, e]) => `<div class="hist-ex"><b>${esc(e.nome)}</b>${rec.has(k + '|' + s.dia) ? ' <span class="rec" style="font-size:14px">recorde</span>' : ''}<br><span class="apagado">${e.sets.map(x => `${fmt(x.carga)}×${x.reps}`).join(' · ')}</span></div>`).join('')}
      <button type="button" class="btn perigo" data-delh="${s.dia}">Apagar este dia</button></details>`;
  };
  return `<button type="button" class="btn texto" id="voltar" style="align-self:flex-start;padding:0">← Treino</button><h2>Histórico</h2>
    <div class="apagado">${ss.filter(s => s.dia > lim).length} dias de treino nos últimos 30 dias · ${ss.length} no total</div>
    ${ss.slice(0, histN).map(cartao).join('')}${ss.length > histN ? '<button type="button" class="btn ferro" id="maisH">Mostrar mais</button>' : ''}`;
}
function ligaHist() {
  $('#voltar').onclick = () => { sub = null; render(); };
  if ($('#maisH')) $('#maisH').onclick = () => { histN += 30; render(); };
  document.querySelectorAll('[data-delh]').forEach(b => b.onclick = () => {
    const dia = +b.dataset.delh;
    avisar(`Apagar os registros de ${dataBR(dia)}? Isso muda recordes e gráficos.`, 'Apagar', () => {
      db.series = db.series.filter(x => x.dia !== dia); db.treinos = db.treinos.filter(t => t.dia !== dia);
      salva(); if (!db.series.length) sub = null; render();
    });
  });
}

/* ---------- backup ---------- */
const ultimoBackup = () => { const d = localStorage.getItem('forja_backup'); return d ? dataBR(+d) : null; };
function blocoBackup() {
  const ub = ultimoBackup();
  return `<section class="cartao" style="margin-top:8px"><b style="font-size:20px">Backup dos dados</b>
    <div class="apagado">Seus treinos ficam só neste aparelho. Se você limpar o navegador, trocar de celular ou apagar o app, eles se perdem. Exporte um arquivo de vez em quando e guarde em um lugar seguro.</div>
    <div class="apagado">${ub ? 'Último backup: ' + ub : 'Você ainda não fez backup.'}</div>
    <button type="button" class="btn" id="bExp">Exportar backup</button>
    <button type="button" class="btn ferro" id="bImp">Importar backup</button><input type="file" id="arq" accept=".json,application/json" hidden></section>`;
}
async function exportaBackup() {
  const hojeStr = new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD
  const nome = `forja-backup-${hojeStr}.json`;
  const arq = new File([JSON.stringify({ app: 'forja', versao: 1, gerado: new Date().toISOString(), dados: db })], nome, { type: 'application/json' });
  const baixa = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(arq); a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  try {
    // celular: abre a folha de compartilhar (Salvar em Arquivos, Drive, WhatsApp...); se não der, baixa o arquivo
    if (navigator.canShare && navigator.canShare({ files: [arq] })) { try { await navigator.share({ files: [arq], title: 'Backup Forja' }); } catch (e) { if (e && e.name === 'AbortError') return; baixa(); } }
    else baixa();
  } catch (e) { return avisar('Não foi possível exportar: ' + (e.message || e)); }
  localStorage.setItem('forja_backup', String(hoje()));
  avisar('Backup exportado: ' + nome);
  render();
}
function limpaBackup(o) {
  if (!o || o.app !== 'forja' || !o.dados) throw new Error('este arquivo não é um backup do Forja');
  const d = o.dados, arr = x => Array.isArray(x) ? x : [];
  const n = v => typeof v === 'number' && Number.isFinite(v);
  const out = { fichas: [], series: [], medidas: [], treinos: [], macros: {}, prox: 1 };
  for (const f of arr(d.fichas)) {
    if (!f || typeof f.nome !== 'string' || !n(f.id)) continue;
    out.fichas.push({ id: f.id, nome: f.nome.slice(0, 80), prog: f.prog && n(f.prog.semanas) && n(f.prog.inicio) ? { semanas: f.prog.semanas, passo: n(f.prog.passo) ? f.prog.passo : 0, inicio: f.prog.inicio } : null,
      itens: arr(f.itens).filter(i => i && typeof i.nome === 'string' && n(i.id) && n(i.series) && n(i.descanso)).map(i => ({ id: i.id, nome: i.nome.slice(0, 120), series: Math.min(20, Math.max(1, i.series)), reps: String(i.reps ?? '10').slice(0, 20), descanso: Math.min(600, Math.max(0, i.descanso)), nota: typeof i.nota === 'string' ? i.nota.slice(0, 300) : '', cat: typeof i.cat === 'string' && CAT.has(i.cat) ? i.cat : undefined, tec: typeof i.tec === 'string' && TEC[i.tec] ? i.tec : '' })) });
  }
  out.series = arr(d.series).filter(x => x && n(x.id) && n(x.dia) && typeof x.ex === 'string' && n(x.carga) && x.carga >= 0 && x.carga <= 1000 && n(x.reps) && x.reps >= 1 && x.reps <= 999).map(x => ({ id: x.id, dia: x.dia, ex: x.ex.slice(0, 120), carga: x.carga, reps: x.reps }));
  out.medidas = arr(d.medidas).filter(m => m && n(m.id) && n(m.dia)).map(m => ({ id: m.id, dia: m.dia, peso: n(m.peso) ? m.peso : null, gordura: n(m.gordura) ? m.gordura : null, cintura: n(m.cintura) ? m.cintura : null }));
  out.treinos = arr(d.treinos).filter(t => t && n(t.id) && n(t.fichaId) && n(t.dia) && n(t.volume)).map(t => ({ id: t.id, fichaId: t.fichaId, dia: t.dia, volume: t.volume, series: n(t.series) ? t.series : 0 }));
  if (d.macros && typeof d.macros === 'object') out.macros = d.macros;
  const ids = [...out.fichas.flatMap(f => [f.id, ...f.itens.map(i => i.id)]), ...out.series.map(x => x.id), ...out.medidas.map(m => m.id), ...out.treinos.map(t => t.id)];
  out.prox = Math.max(n(d.prox) ? d.prox : 1, ...ids.map(i => i + 1), 1);
  return out;
}
function importaBackup(arquivo) {
  if (!arquivo) return;
  if (arquivo.size > 5e6) return avisar('Arquivo grande demais para ser um backup do Forja.');
  const r = new FileReader();
  r.onload = () => {
    let novo;
    try { novo = limpaBackup(JSON.parse(r.result)); } catch (e) { return avisar('Não foi possível ler: ' + e.message); }
    avisar(`Backup com ${novo.fichas.length} fichas, ${novo.series.length} séries e ${novo.medidas.length} medidas. Isso substitui os dados atuais.`, 'Substituir', () => {
      try { localStorage.setItem('forja_antes_import', JSON.stringify(db)); } catch (e) { /* sem espaço: segue sem a cópia */ }
      db = novo; limpaTreino(); if (!salva()) return avisar('Não foi possível salvar os dados importados.');
      aba = 0; sub = null; render(); avisar('Backup importado.');
    });
  };
  r.onerror = () => avisar('Não foi possível ler o arquivo.');
  r.readAsText(arquivo);
}

/* ---------- evolução por exercício ---------- */
function evolucao(nome) {
  const por = new Map();
  for (const x of db.series) if (norm(x.ex) === norm(nome)) {
    const p = por.get(x.dia) || { dia: x.dia, carga: 0, reps: 0 };
    if (x.carga > p.carga || (x.carga === p.carga && x.reps > p.reps)) { p.carga = x.carga; p.reps = x.reps; }
    por.set(x.dia, p);
  }
  const pts = [...por.values()].sort((a, b) => a.dia - b.dia);
  let max = -1; for (const p of pts) { p.rec = p.carga > max; if (p.rec) max = p.carga; }
  return pts;
}
// Melhor série de cada dia; ponto laranja = dia em que bateu recorde (só laranja quando é recorde)
function graficoEx(nome) {
  const p = evolucao(nome);
  if (p.length < 2) return `<div class="apagado">${p.length ? 'Só há um dia registrado. ' : 'Nenhuma série registrada. '}O gráfico aparece com 2 ou mais dias de treino deste exercício.</div>`;
  const W = 600, H = 240, ml = 44, mr = 16, mt = 16, mb = 30;
  let lo = Math.min(...p.map(x => x.carga)), hi = Math.max(...p.map(x => x.carga));
  if (hi === lo) { lo -= 1; hi += 1; }
  const d0 = p[0].dia, d1 = p[p.length - 1].dia, span = Math.max(1, d1 - d0);
  const X = d => ml + (W - ml - mr) * (d - d0) / span, Y = c => H - mb - (H - mt - mb) * (c - lo) / (hi - lo);
  const pts = p.map(x => [X(x.dia), Y(x.carga)]);
  const ganho = p[p.length - 1].carga - p[0].carga, rec = Math.max(...p.map(x => x.carga));
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução de ${esc(nome)}: de ${fmt(p[0].carga)} a ${fmt(p[p.length - 1].carga)} kg em ${p.length} dias de treino">
    <line x1="${ml}" y1="${Y(hi)}" x2="${W - mr}" y2="${Y(hi)}" stroke="#2A2A2A"/><line x1="${ml}" y1="${Y(lo)}" x2="${W - mr}" y2="${Y(lo)}" stroke="#2A2A2A"/>
    <polyline fill="none" stroke="#F4F5F7" stroke-width="2.5" stroke-linejoin="round" points="${pts.map(q => q.join(',')).join(' ')}"/>
    ${p.map((x, i) => `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="${x.rec ? 6 : 4}" fill="${x.rec ? '#FF5722' : '#9B9B9B'}"/>`).join('')}
    <text x="4" y="${Y(hi) + 5}" fill="#9B9B9B" font-size="14">${fmt(hi)}</text><text x="4" y="${Y(lo) + 5}" fill="#9B9B9B" font-size="14">${fmt(lo)}</text>
    <text x="${ml}" y="${H - 6}" fill="#9B9B9B" font-size="14">${dataBR(d0).slice(0, 5)}</text><text x="${W - mr}" y="${H - 6}" fill="#9B9B9B" font-size="14" text-anchor="end">${dataBR(d1).slice(0, 5)}</text></svg>
    <div class="apagado">Melhor série de cada dia, em kg. Ponto laranja: novo recorde.</div>
    <div class="linha" style="justify-content:space-around;text-align:center"><div><b class="n">${fmt(rec)} kg</b><br>recorde</div><div><b class="n">${ganho > 0 ? '+' : ganho < 0 ? '−' : ''}${fmt(Math.abs(ganho))} kg</b><br>desde o início</div><div><b class="n">${p.length}</b><br>dias de treino</div></div>`;
}
let evoSel = '';
function blocoEvolucao() {
  const nomes = [...new Map(db.series.map(x => [norm(x.ex), x.ex])).values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (!nomes.length) return '<h2 style="margin-top:12px">Evolução</h2><div class="apagado">Quando você registrar séries, a evolução de cada exercício aparece aqui.</div>';
  if (!nomes.some(n => norm(n) === norm(evoSel))) evoSel = nomes[0];
  return `<h2 style="margin-top:12px">Evolução</h2><div class="campo"><select id="evoSel" aria-label="Exercício">${nomes.map(n => `<option value="${esc(n)}" ${norm(n) === norm(evoSel) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><label for="evoSel">Exercício</label></div><div id="evoGraf">${graficoEx(evoSel)}</div>`;
}
function abreEvolucao(nome) {
  fechaDemo();
  const m = document.createElement('div'); m.id = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Evolução');
  m.innerHTML = `<div class="folha"><div class="linha"><h3 class="cresce">Evolução: ${esc(nome)}</h3><button type="button" class="btn texto" id="mFecha">Fechar</button></div>${graficoEx(nome)}</div>`;
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m) fechaDemo(); };
  $('#mFecha').onclick = fechaDemo; $('#mFecha').focus();
}

/* ---------- medidas ---------- */
function grafico() {
  const p = db.medidas.filter(m => m.peso != null).sort((a, b) => a.dia - b.dia);
  if (p.length < 2) return '<div class="apagado">O gráfico aparece com 2 ou mais pesos registrados.</div>';
  const W = 600, H = 220, m = 28, min = Math.min(...p.map(x => x.peso)), max = Math.max(...p.map(x => x.peso)), dx = p.length - 1, fy = max === min ? 1 : max - min;
  const pt = (x, i) => [m + (W - 2 * m) * i / dx, H - m - (H - 2 * m) * (x.peso - min) / fy];
  const pts = p.map(pt);
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de peso, de ${fmt(p[0].peso)} a ${fmt(p[p.length - 1].peso)} kg">
    <polyline fill="none" stroke="#FF5722" stroke-width="3" stroke-linejoin="round" points="${pts.map(q => q.join(',')).join(' ')}"/>
    ${pts.map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="5" fill="#FF5722"/>`).join('')}
    <text x="${m}" y="16" fill="#9B9B9B" font-size="14">${fmt(max)} kg</text><text x="${m}" y="${H - 6}" fill="#9B9B9B" font-size="14">${fmt(min)} kg</text></svg>`;
}
function telaMedidas() {
  const ms = db.medidas.slice().sort((a, b) => b.dia - a.dia || b.id - a.id);
  return `<h2>Medidas</h2><div class="cartao"><div class="linha">${campo('mp', 'Peso (kg)', '', 'inputmode="decimal" data-enter="#salvaM"')}${campo('mg', 'Gordura (%)', '', 'inputmode="decimal" data-enter="#salvaM"')}${campo('mc', 'Cintura (cm)', '', 'inputmode="decimal" data-enter="#salvaM" enterkeyhint="done"')}</div>
    <button type="button" class="btn" id="salvaM">Salvar medidas de hoje</button></div>${grafico()}
    <ul class="pontos">${ms.map(m => `<li><span class="cresce">${dataBR(m.dia)} — ${[m.peso != null ? fmt(m.peso) + ' kg' : '', m.gordura != null ? fmt(m.gordura) + '%' : '', m.cintura != null ? fmt(m.cintura) + ' cm' : ''].filter(Boolean).join(' · ')}</span><button type="button" class="btn texto" data-exm="${m.id}" aria-label="Apagar medida de ${dataBR(m.dia)}">✕</button></li>`).join('')}</ul>${blocoEvolucao()}`;
}
function ligaMedidas() {
  if ($('#evoSel')) $('#evoSel').onchange = e => { evoSel = e.target.value; $('#evoGraf').innerHTML = graficoEx(evoSel); };
  $('#salvaM').onclick = () => {
    const p = num($('#mp').value), g = num($('#mg').value), c = num($('#mc').value);
    if (p === null && g === null && c === null) return avisar('Informe ao menos uma medida.');
    if ((p ?? 0) > 500 || (g ?? 0) > 100 || (c ?? 0) > 300) return avisar('Algum valor está fora do normal. Confira.');
    db.medidas.push({ id: novoId(), dia: hoje(), peso: p, gordura: g, cintura: c }); salva(); render();
  };
  document.querySelectorAll('[data-exm]').forEach(b => b.onclick = () => { db.medidas = db.medidas.filter(m => m.id !== +b.dataset.exm); salva(); render(); });
}

/* ---------- macros ---------- */
const ATIV = [['Sedentário (pouco ou nenhum exercício)', 1.2], ['Leve (1 a 3 treinos por semana)', 1.375], ['Moderado (3 a 5 treinos)', 1.55], ['Intenso (6 a 7 treinos)', 1.725], ['Muito intenso (treino pesado todo dia)', 1.9]];
const OBJ = [['Perder gordura (−400 kcal)', -400], ['Manter o peso', 0], ['Ganhar massa (+300 kcal)', 300]];
const select = (id, rotulo, ops, sel) => `<div class="campo"><select id="${id}" aria-label="${rotulo}">${ops.map((o, i) => `<option value="${i}" ${+sel === i ? 'selected' : ''}>${esc(o[0])}</option>`).join('')}</select><label for="${id}">${rotulo}</label></div>`;
function telaMacros() {
  const m = db.macros, ult = db.medidas.filter(x => x.peso != null).sort((a, b) => b.dia - a.dia)[0];
  return `<h2>Macros</h2><div class="cartao">
    <div class="linha"><button type="button" class="btn" id="sM" style="flex:1">Homem</button><button type="button" class="btn" id="sF" style="flex:1">Mulher</button></div>
    <div class="linha">${campo('mi', 'Idade', m.idade ?? '', 'inputmode="numeric"')}${campo('mw', 'Peso (kg)', m.peso ?? (ult ? fmt(ult.peso) : ''), 'inputmode="decimal"')}${campo('mh', 'Altura (cm)', m.altura ?? '', 'inputmode="numeric"')}</div>
    ${select('ma', 'Atividade', ATIV, m.ativ ?? 1)}${select('mo', 'Objetivo', OBJ, m.obj ?? 1)}
    <button type="button" class="btn" id="calcM">Calcular</button></div><div id="resM"></div>`;
}
function ligaMacros() {
  let sexo = db.macros.sexo === 'F' ? 'F' : 'M';
  const marca = () => { $('#sM').className = 'btn' + (sexo === 'M' ? '' : ' contorno'); $('#sF').className = 'btn' + (sexo === 'F' ? '' : ' contorno'); $('#sM').style.borderRadius = $('#sF').style.borderRadius = '16px'; };
  $('#sM').onclick = () => { sexo = 'M'; marca(); }; $('#sF').onclick = () => { sexo = 'F'; marca(); }; marca();
  $('#calcM').onclick = () => {
    const idade = parseInt($('#mi').value, 10), peso = num($('#mw').value), alt = parseInt($('#mh').value, 10);
    if (!(idade >= 14 && idade <= 100) || !(peso >= 30 && peso <= 300) || !(alt >= 120 && alt <= 230)) return avisar('Confira idade (14 a 100), peso (30 a 300 kg) e altura (120 a 230 cm).');
    const ativ = +$('#ma').value, obj = +$('#mo').value;
    db.macros = { sexo, idade, peso, altura: alt, ativ, obj }; salva();
    // Mifflin-St Jeor; proteína 2 g/kg, gordura 0,8 g/kg, carboidrato = o que sobra
    const tmb = 10 * peso + 6.25 * alt - 5 * idade + (sexo === 'M' ? 5 : -161);
    const kcal = Math.round(tmb * ATIV[ativ][1] + OBJ[obj][1]);
    const p = Math.round(2 * peso), g = Math.round(0.8 * peso), c = Math.max(0, Math.round((kcal - p * 4 - g * 9) / 4));
    $('#resM').innerHTML = `<div class="cartao" style="margin-top:12px"><div class="vol2">${kcal.toLocaleString('pt-BR')} kcal por dia</div>
      <div class="linha" style="justify-content:space-around;text-align:center"><div><b class="n">${p} g</b><br>proteína</div><div><b class="n">${c} g</b><br>carboidrato</div><div><b class="n">${g} g</b><br>gordura</div></div>
      <div class="apagado">Estimativa pela fórmula de Mifflin-St Jeor. Não substitui nutricionista.</div></div>`;
  };
}

/* ---------- partida ---------- */
// Enter do teclado do celular confirma o campo; erros aparecem na tela em vez de o app "não fazer nada".
document.addEventListener('keydown', e => { const alvo = e.key === 'Enter' && e.target.dataset && e.target.dataset.enter; if (alvo) { e.preventDefault(); e.target.blur(); document.querySelector(alvo).click(); } });
window.addEventListener('error', e => avisar('Erro: ' + e.message));
window.addEventListener('unhandledrejection', e => avisar('Erro: ' + (e.reason && e.reason.message || e.reason)));
if (!db.fichas.length && !localStorage.getItem('forja')) { salva(); }
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
