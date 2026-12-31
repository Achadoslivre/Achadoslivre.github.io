// Conferente automático do AchadosLivre: não muda nada, só lista erros.
// Compara site x loja e confere campos, parcelas e valor antigo.
import fs from 'node:fs';
const FILE = process.env.PRODUTOS || 'produtos.json';
const SAIDA = process.env.CONFERENCIA || 'CONFERENCIA.md';
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const links = data.links || [];
const num = (s) => { s = String(s || '').replace(/[^\d,.]/g, ''); if (!s) return NaN; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return parseFloat(s); };
const brl = (n) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palavras = (s) => new Set(semAcento(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
const erros = [], avisos = [], naoConferidos = [], naLoja = [];
const urls = {}, codes = {};
for (const l of links) {
  const nome = l.title || '(sem título)';
  if (!l.id) erros.push(nome + ': sem id interno (editor abre vazio)');
  if (!l.brand) avisos.push(nome + ': sem marca');
  if (!l.code) avisos.push(nome + ': sem código da loja');
  if (!l.cat) erros.push(nome + ': sem categoria');
  const fotos = (l.imgs || []).filter(Boolean);
  if (!fotos.length) erros.push(nome + ': sem foto');
  else if (fotos.length < 3) avisos.push(nome + ': só ' + fotos.length + ' foto(s)');
  const p = num(l.price), o = num(l.oldPrice);
  if (!(p > 0)) erros.push(nome + ': preço inválido (' + (l.price || 'vazio') + ')');
  if (l.oldPrice && !(o > p)) erros.push(nome + ': valor antigo ' + l.oldPrice + ' não é maior que o preço ' + l.price);
  if (l.promo && !l.oldPrice) avisos.push(nome + ': marcado oferta sem valor antigo');
  if (l.installments) {
    const m = /^(\d+)x de (.+) sem juros$/.exec(l.installments);
    if (!m) avisos.push(nome + ': parcela em formato estranho (' + l.installments + ')');
    else {
      const total = (+m[1]) * num(m[2]);
      if (Math.abs(total - p) > (+m[1]) * 0.01 + 0.001) erros.push(nome + ': parcela ' + l.installments + ' soma ' + brl(total) + ', preço é ' + l.price);
    }
  }
  if (l.url) { if (urls[l.url]) erros.push(nome + ': link repetido'); urls[l.url] = 1; }
  if (l.code) { if (codes[l.code]) erros.push(nome + ': código repetido ' + l.code); codes[l.code] = 1; }
}
// Pix/cupom parecem preço menor: vão pra uma lista separada, não são erro certo.
for (const l of links) if (l.alerta) (/menor sem confirmação|manual mantido|cupom\/Pix/.test(l.alerta) ? naLoja : erros).push((l.title || '(sem título)') + ': ' + l.alerta);
// site x loja
for (const l of links) {
  if (l.unavailable || !l.url) continue;
  let preco = NaN, tituloPagina = '', antigo = NaN, confirmado = false;
  try {
    const r = await fetch(l.url, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
    const html = await r.text();
    const desc = (html.match(/property="og:description" content="([^"]+)"/) || [])[1] || '';
    tituloPagina = (html.match(/property="og:title" content="([^"]+)"/) || [])[1] || '';
    const m = desc.match(/R\$\s*([\d.]+(?:,\d{2})?)\s+no Mercado Livre/) || tituloPagina.match(/R\$\s*([\d.]+(?:,\d{2})?)\s*$/);
    if (m) preco = num(m[1]);
    const texto = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const corte = texto.indexOf('Ir para produto');
    const cartao = corte > 0 ? texto.slice(Math.max(0, corte - 1200), corte) : '';
    const precos = [...cartao.matchAll(/R\$\s*([\d.]+(?:\s*,\s*\d{2})?)/g)].map((x) => num(x[1].replace(/\s/g, '')));
    if (precos.length >= 2 && precos[0] > precos[1]) antigo = precos[0];
    // Mesma regra do robô: as parcelas sem juros confirmam o preço normal.
    const inst = cartao.match(/(\d+)x\s*R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*sem juros/);
    if (inst) {
      const qtd = +inst[1], total = qtd * num(inst[2].replace(/\s/g, '')), folga = qtd * 0.01 + 0.001;
      if (total - preco > folga) {
        const normal = precos.find((v) => Math.abs(v - total) <= folga);
        if (normal) preco = normal;
      }
      confirmado = Math.abs(total - preco) <= folga;
    }
    // "R$ X no Pix ou R$ Y em outros meios": o preço normal é o Y.
    const fora = cartao.match(/no Pix\s+ou\s+R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*em outros meios/i);
    if (fora) { preco = num(fora[1].replace(/\s/g, '')); confirmado = true; }
  } catch {}
  const mesmo = [...palavras(l.title)].some((w) => palavras(tituloPagina).has(w));
  if (!(preco > 0) || !mesmo) { naoConferidos.push(l.title); continue; }
  const p = num(l.price);
  if (l.alerta) continue; // já está listado acima, uma vez só
  if (Math.abs(preco - p) > 0.01) (preco < p && !confirmado ? naLoja : erros).push(l.title + ': site ' + l.price + ' → loja ' + brl(preco));
  if (l.oldPrice && !(antigo > preco)) avisos.push(l.title + ': site mostra de ' + l.oldPrice + ', loja não mostra valor antigo nesta leitura');
}
const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
let txt = '# Conferência do site — ' + hoje + '\n\n';
txt += links.length + ' produtos. Erros: ' + erros.length + '. Abrir na loja: ' + naLoja.length + '. Avisos: ' + avisos.length + '. Não conferidos na loja: ' + naoConferidos.length + '.\n\n';
txt += '## Erros (arrumar)\n' + (erros.length ? erros.map((e, i) => (i + 1) + '. ' + e).join('\n') : 'Nenhum.') + '\n\n';
txt += '## Abrir a loja e conferir (pode ser Pix ou cupom)\n' + (naLoja.length ? naLoja.map((e, i) => (i + 1) + '. ' + e).join('\n') : 'Nenhum.') + '\n\n';
txt += '## Avisos (olhar quando der)\n' + (avisos.length ? avisos.map((e, i) => (i + 1) + '. ' + e).join('\n') : 'Nenhum.') + '\n\n';
txt += '## Não consegui conferir na loja\n' + (naoConferidos.length ? naoConferidos.map((e, i) => (i + 1) + '. ' + e).join('\n') : 'Nenhum.') + '\n';
fs.writeFileSync(SAIDA, txt);
console.log(txt);
