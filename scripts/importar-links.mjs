// Importa produtos a partir de links meli.la colados na "fila" do produtos.json.
// Lê a página do link (título, preço, parcelas, frete) e, se conseguir abrir a
// página do produto, também fotos, marca e categoria. Erros ficam em "filaErros".
import fs from 'node:fs';

const FILE = process.env.PRODUTOS || 'produtos.json';
const UA = 'Mozilla/5.0 (compatible; AchadosLivreBot/1.0; +https://achadoslivre.github.io/)';
const SEM_FILTRO = process.env.IMPORTAR_SEM_FILTRO_DE_SITE === '1'; // só para testes locais
const ML = /(^|\.)(meli\.la|mercadolivre\.com(\.br)?|mercadolibre\.com)$/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const brl = (n) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s) => { s = String(s || '').replace(/[^\d,.]/g, ''); if (!s) return NaN; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return parseFloat(s); };
const decode = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const norm = (u) => String(u || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();

function guessCat(s){
var R=[[/garrafa|t[eé]rmic|squeeze|copo t[eé]rmico|caneca/i,'Garrafas e Copos Térmicos'],
[/piscina|b[oó]ia|jacuzzi/i,'Piscinas e Acessórios'],
[/jardim|ar livre|churrasq|grill|varanda|quintal|jardinagem|gramado|mangueira/i,'Jardim e Ar Livre'],
[/suplemento|vitamina|creatina|prote[ií]na|whey|sa[uú]de/i,'Saúde e Suplementos'],
[/celular|smartphone|telefone/i,'Celulares e Smartphones'],
[/air ?fryer|fritadeira/i,'Eletrodomésticos'],
[/game|videogame|console|playstation|xbox|nintendo/i,'Games'],
[/c[aâ]mera|filmadora|drone/i,'Câmeras e Acessórios'],
[/instrumento|viol[aã]o|guitarra|bateria musical|ukulele/i,'Instrumentos Musicais'],
[/inform[aá]tica|notebook|computador|monitor|teclado|mouse|impressora|tablet/i,'Informática'],
[/\btv\b|televis|projetor/i,'TV e Vídeo'],
[/fone|[aá]udio|caixa de som|bluetooth|eletr[oô]nic/i,'Eletrônicos e Áudio'],
[/eletrodom[eé]stic|geladeira|fog[aã]o|micro-?ondas|lavadora|ar condicionado|ventilador|aspirador|fritadeira/i,'Eletrodomésticos'],
[/cama|mesa e banho|toalha|len[cç]ol|edredom/i,'Cama, Mesa e Banho'],
[/limpeza|lavanderia|cuidado da casa/i,'Limpeza e Lavanderia'],
[/cozinha|utilidades|panela|organiza/i,'Cozinha e Utilidades'],
[/m[oó]veis|decora[cç][aã]o|enfeite|casa|sof[aá]|espelho|ilumina[cç][aã]o|lumin[aá]ria/i,'Casa e Móveis'],
[/cal[cç]ado|t[eê]nis|sapato|sand[aá]lia|chinelo/i,'Calçados'],
[/bolsa|mochila|mala/i,'Bolsas e Mochilas'],
[/joia|rel[oó]gio|bijuteria|pulseira|colar/i,'Joias e Relógios'],
[/moda|roupa|camis|acess[oó]rios|[oó]culos/i,'Moda e Acessórios'],
[/beleza|perfum|cosm[eé]tic|maquiagem|cabelo|cuidado pessoal/i,'Beleza e Perfumaria'],
[/camping|ca[cç]a|pesca/i,'Camping, Caça e Pesca'],
[/ciclismo|bicicleta/i,'Ciclismo'],
[/esporte|fitness|academia|muscula/i,'Esporte e Fitness'],
[/beb[eê]|infantil|crian[cç]a/i,'Bebês e Crianças'],
[/brinquedo|boneca|lego|hobbies/i,'Brinquedos e Hobbies'],
[/festa|descart[aá]vel/i,'Festas e Descartáveis'],
[/ferramenta|constru[cç][aã]o|furadeira|obra/i,'Ferramentas e Construção'],
[/carro|automotivo|moto|ve[ií]culo|pneu/i,'Automotivo'],
[/\bpet\b|cachorro|gato|animais/i,'Pet Shop'],
[/papelaria|escrit[oó]rio|caneta|caderno/i,'Papelaria e Escritório'],
[/livro|revista/i,'Livros'],
[/supermercado/i,'Supermercado'],
[/alimento|bebida|mercearia/i,'Alimentos e Bebidas']];
for(var i=0;i<R.length;i++){if(R[i][0].test(s))return R[i][1]}return ''}

async function baixar(url) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA, 'accept-language': 'pt-BR,pt;q=0.9' }, signal: AbortSignal.timeout(20000) });
  return { ok: r.ok, status: r.status, url: r.url, html: r.ok ? await r.text() : '' };
}
function meta(html, prop) {
  const a = html.match(new RegExp('<meta[^>]+(?:property|name)="' + prop + '"[^>]+content="([^"]*)"', 'i'));
  const b = html.match(new RegExp('<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="' + prop + '"', 'i'));
  return decode((a || b || [])[1] || '');
}
function jsonLd(html) {
  const out = { product: null, crumbs: [] };
  for (const m of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let x; try { x = JSON.parse(m[1]); } catch { continue; }
    for (const it of (Array.isArray(x) ? x : [x])) for (const g of (it && it['@graph']) ? it['@graph'] : [it]) {
      if (!g) continue;
      const tipos = [].concat(g['@type'] || []);
      if (tipos.includes('Product')) out.product = g;
      if (tipos.includes('BreadcrumbList')) out.crumbs = (g.itemListElement || []).map((e) => e.name || (e.item && e.item.name) || '').filter(Boolean);
    }
  }
  return out;
}
const hq = (u) => /mlstatic\.com/.test(u) ? u.replace(/(\/D_[A-Z_]*?NP_)(?!2X_)(?=\d)/, (a, b) => b + '2X_') : u;
async function existe(u) { try { return (await fetch(u, { method: 'HEAD', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) })).ok; } catch { return false; } }
const limpaTitulo = (t) => decode(t).replace(/\s*[-|–·]?\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/, '').replace(/\s*[-|–·]\s*Mercado\s?Livre.*$/i, '').replace(/\s+no Mercado Livre\s*$/i, '').replace(/\s+/g, ' ').trim();

async function processar(link) {
  let host = '';
  try { const u = new URL(link); if (u.protocol !== 'https:' && !SEM_FILTRO) throw 0; host = u.hostname; } catch { throw new Error('link inválido'); }
  if (!SEM_FILTRO && !ML.test(host)) throw new Error('por enquanto só links do Mercado Livre (meli.la)');

  const card = await baixar(link);
  if (!card.ok) throw new Error('a página respondeu ' + card.status + ' (pode ser bloqueio automático)');
  const desc = meta(card.html, 'og:description'), tituloPag = meta(card.html, 'og:title'), imgCard = meta(card.html, 'og:image');
  const pm = desc.match(/R\$\s*([\d.]+(?:,\d{2})?)\s+no Mercado Livre/) || tituloPag.match(/R\$\s*([\d.]+(?:,\d{2})?)\s*$/);

  // dados do "cartão" (preço antigo, parcelas, frete) que aparecem antes de "Ir para produto"
  const texto = card.html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const corte = texto.indexOf('Ir para produto');
  const cartao = corte > 0 ? texto.slice(Math.max(0, corte - 1200), corte) : '';
  const precos = [...cartao.matchAll(/R\$\s*([\d.]+(?:\s*,\s*\d{2})?)/g)].map((x) => num(x[1].replace(/\s/g, '')));
  const inst = cartao.match(/(\d+)x\s*R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*sem juros/);

  // página do produto (opcional): fotos, marca, categoria
  let prod = null, crumbs = [], produtoUrl = '';
  const a = card.html.match(/<a\b[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?Ir para produto/i);
  if (a) produtoUrl = decode(a[1]);
  if (produtoUrl) {
    try { const pg = await baixar(produtoUrl); if (pg.ok) { const j = jsonLd(pg.html); prod = j.product; crumbs = j.crumbs; } } catch {}
  }

  let preco = pm ? num(pm[1]) : NaN;
  if (!isFinite(preco) && prod && prod.offers) { const o = [].concat(prod.offers)[0] || {}; preco = num(String(o.price || o.lowPrice || '').replace('.', ',')); }
  if (!isFinite(preco) || preco <= 0) throw new Error('não achei o preço na página (título lido: ' + (tituloPag || '—').slice(0, 60) + ')');

  // Proteção contra Pix/cupom em produto novo (mesmas regras do robô).
  // "R$ X no Pix ou R$ Y em outros meios": o preço normal é o Y.
  const fora = cartao.match(/no Pix\s+ou\s+R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*em outros meios/i);
  if (fora) preco = num(fora[1].replace(/\s/g, ''));
  else if (inst) {
    const qtd = +inst[1], total = qtd * num(inst[2].replace(/\s/g, '')), folga = qtd * 0.01 + 0.001;
    if (total - preco > folga) {
      const normal = precos.find((v) => Math.abs(v - total) <= folga);
      if (!normal) throw new Error('preço duvidoso (cupom/Pix?): adicione à mão pelo editor');
      preco = normal;
    }
  }

  const titulo = limpaTitulo((prod && prod.name) || tituloPag);
  if (!titulo || titulo.length < 4) throw new Error('não achei o título do produto');

  let fotos = [];
  if (prod && prod.image) fotos = [].concat(prod.image).map((x) => typeof x === 'string' ? x : (x && x.url)).filter(Boolean);
  if (imgCard) fotos.push(imgCard);
  const vistas = new Set(); const finais = [];
  for (const f of fotos) {
    if (!/^https:\/\//.test(f) && !SEM_FILTRO) continue;
    const chave = (f.match(/(\d{5,}-ML[A-Z]\d+_\d+)/) || [f])[0];
    if (vistas.has(chave)) continue; vistas.add(chave);
    const melhor = hq(f);
    finais.push(melhor !== f && await existe(melhor) ? melhor : f);
    if (finais.length === 3) break;
  }

  const mlb = (produtoUrl.match(/MLB-?(\d{6,})/) || card.url.match(/MLB-?(\d{6,})/) || [])[1];
  const marca = prod && prod.brand ? (typeof prod.brand === 'string' ? prod.brand : (prod.brand.name || '')) : '';
  const antigo = precos.length >= 2 && precos[0] > precos[1] && precos[0] > preco ? precos[0] : NaN;
  const agora = Date.now();
  return {
    id: Math.random().toString(36).slice(2, 10), title: titulo.slice(0, 120),
    price: brl(preco), oldPrice: isFinite(antigo) ? brl(antigo) : '', code: mlb ? 'MLB' + mlb : '',
    cat: guessCat(crumbs.join(' > ') + ' ' + titulo) || (crumbs[1] || crumbs[0] || 'Outros').slice(0, 40),
    brand: String(marca).slice(0, 40), url: link.trim(), imgs: finais,
    promo: isFinite(antigo), featured: false, freeShip: cartao ? /Frete grátis/i.test(cartao) : false,
    installments: inst ? inst[1] + 'x de ' + brl(num(inst[2].replace(/\s/g, ''))) + ' sem juros' : '',
    until: '', coupon: '', note: '', ts: agora, checked: agora,
  };
}

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const fila = [...new Set((Array.isArray(data.fila) ? data.fila : []).map((x) => String(x).trim()).filter(Boolean))];
if (!fila.length) { console.log('Fila vazia: nada a importar.'); process.exit(0); }
data.links = data.links || [];
const jaTem = new Set(data.links.map((l) => norm(l.url)));
const erros = []; let ok = 0;
for (const link of fila) {
  if (jaTem.has(norm(link))) { erros.push({ url: link, erro: 'esse link já está no site', ts: Date.now() }); continue; }
  try {
    const p = await processar(link);
    data.links.push(p); jaTem.add(norm(link)); ok++;
    console.log('+ ' + p.title.slice(0, 55) + ' | ' + p.price + ' | ' + p.imgs.length + ' foto(s) | ' + p.cat);
  } catch (e) {
    erros.push({ url: link, erro: String(e.message || e).slice(0, 200), ts: Date.now() });
    console.log('x ' + link + ' -> ' + (e.message || e));
  }
  await sleep(process.env.IMPORTAR_PAUSA_MS ? +process.env.IMPORTAR_PAUSA_MS : 1500);
}
data.fila = [];
data.filaErros = (data.filaErros || []).concat(erros).slice(-30);
data.updated = Date.now();
fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
console.log(`Importados: ${ok}. Com erro: ${erros.length}.`);
