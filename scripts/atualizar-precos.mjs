// Atualiza os preços do produtos.json.
// O preço vem da página do próprio link de afiliado (meli.la): a descrição
// dela traz título e preço atuais do anúncio, então não precisa adivinhar
// o ID do anúncio. A autorização do Mercado Livre continua sendo renovada
// todo dia para o token não vencer.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const API = process.env.ML_API || 'https://api.mercadolibre.com';
const FILE = process.env.PRODUTOS || 'produtos.json';
const { ML_CLIENT_ID, ML_CLIENT_SECRET, ML_REFRESH_TOKEN, GH_PAT, GITHUB_REPOSITORY } = process.env;

function falha(msg) { console.error('ERRO: ' + msg); process.exit(1); }
if (!process.env.ML_SKIP_AUTH && (!ML_CLIENT_ID || !ML_CLIENT_SECRET)) falha('Faltam os segredos ML_CLIENT_ID ou ML_CLIENT_SECRET.');

const brl = (n) => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s) => { s = String(s || '').replace(/[^\d,.]/g, ''); if (!s) return NaN; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return parseFloat(s); };

function guardarSegredo(valor) {
  const r = spawnSync('gh', ['secret', 'set', 'ML_REFRESH_TOKEN', '--repo', GITHUB_REPOSITORY], {
    input: valor, encoding: 'utf8', env: { ...process.env, GH_TOKEN: GH_PAT },
  });
  if (r.status !== 0) falha('Não consegui guardar o token novo no GitHub (confira o segredo GH_PAT e a permissão Secrets). ' + (r.stderr || '').replace(valor, '***'));
}

let acesso = ''; // usado só pelo teste da API, nunca é gravado
// 1) renovar o token (e guardar o novo refresh token ANTES de qualquer outra coisa)
if (!process.env.ML_SKIP_AUTH) {
  const resp = await fetch(API + '/oauth/token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(ML_REFRESH_TOKEN ? { grant_type: 'refresh_token', client_id: ML_CLIENT_ID, client_secret: ML_CLIENT_SECRET, refresh_token: ML_REFRESH_TOKEN } : { grant_type: 'client_credentials', client_id: ML_CLIENT_ID, client_secret: ML_CLIENT_SECRET }),
  });
  const tok = await resp.json().catch(() => ({}));
  if (!resp.ok || !tok.access_token) falha('O Mercado Livre recusou a renovação do token (' + resp.status + '). Refaça a autorização (workflow "Autorizar Mercado Livre").');
  acesso = tok.access_token;
  if (tok.refresh_token && tok.refresh_token !== ML_REFRESH_TOKEN) {
    if (!GH_PAT || !GITHUB_REPOSITORY) falha('O Mercado Livre trocou o refresh token, mas faltam GH_PAT/GITHUB_REPOSITORY para guardar o novo.');
    guardarSegredo(tok.refresh_token);
    console.log('Refresh token novo guardado.');
  }
}

// 2) ler produtos e consultar o preço de cada link
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const links = data.links || [];
let atualizados = 0, mudaram = 0;
const ignorados = [];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palavras = (s) => new Set(semAcento(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4));

// Preços corrigidos à mão em 28/12, antes da trava: id -> o que o robô tinha gravado.
const ANTES_DA_TRAVA = {"m5w9jk2d": "R$ 59,99", "mx1ulxh9": "R$ 441,78", "mx6uydqh": "R$ 318,50", "mxky1wsu": "R$ 166,53", "mxkz6yxp": "R$ 199,90"};

for (const l of links) {
  if (!l.url) { ignorados.push(l.title); continue; }
  let preco = NaN, tituloPagina = '', antigo = NaN, parcelas = '', frete = null, semEstoque = false, suspeito = '', trecho = '', noCartao = NaN;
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
    trecho = cartao.slice(-500);
    // Preço principal do cartão: ignora parcelas e "R$ X OFF". Com Pix escrito, não confia.
    const principais = [...cartao.matchAll(/R\$\s*([\d.]+(?:\s*,\s*\d{2})?)(\s*OFF)?/g)]
      .filter((m) => !m[2] && !/\dx\s*(de\s*)?$/.test(cartao.slice(0, m.index)))
      .map((m) => num(m[1].replace(/\s/g, '')));
    if (!/\bpix\b/i.test(cartao)) {
      if (principais.length === 1) noCartao = principais[0];
      if (principais.length === 2 && principais[0] > principais[1]) noCartao = principais[1];
    }
    const precos = [...cartao.matchAll(/R\$\s*([\d.]+(?:\s*,\s*\d{2})?)/g)].map((x) => num(x[1].replace(/\s/g, '')));
    if (precos.length >= 2 && precos[0] > precos[1]) antigo = precos[0];
    const inst = cartao.match(/(\d+)x\s*R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*sem juros/);
    if (inst) parcelas = inst[1] + 'x de ' + brl(num(inst[2].replace(/\s/g, ''))) + ' sem juros';
    // Parcela sem juros somando mais que o preço lido = preço de cupom/Pix.
    // Só troca por um preço que a própria loja mostra no cartão; nunca calcula.
    if (inst) {
      const qtd = +inst[1], total = qtd * num(inst[2].replace(/\s/g, ''));
      if (total - preco > qtd * 0.01 + 0.001) {
        const normal = precos.find((v) => Math.abs(v - total) <= qtd * 0.01 + 0.001);
        if (normal) preco = normal;
        else suspeito = 'parcelas somam ' + brl(total) + ', preço lido ' + brl(preco) + ' (cupom/Pix?)';
      }
    }
    // "R$ X no Pix ou R$ Y em outros meios": o preço normal é o Y.
    const fora = cartao.match(/no Pix\s+ou\s+R\$\s*([\d.]+(?:\s*,\s*\d{2})?)\s*em outros meios/i);
    if (fora) { preco = noCartao = num(fora[1].replace(/\s/g, '')); suspeito = ''; }
    if (cartao) frete = /Frete grátis/.test(cartao);
    semEstoque = /produto indisponível|anúncio pausado|sem estoque/i.test(texto.slice(0, corte > 0 ? corte : 3000));
  } catch {}
  // segurança: a página tem que ser do mesmo produto (alguma palavra do título em comum)
  const doSite = palavras(l.title), daPagina = palavras(tituloPagina);
  const mesmoProduto = [...doSite].some((w) => daPagina.has(w));
  const antesNum = num(l.price);
  if (semEstoque && mesmoProduto) {
    if (!l.unavailable) console.log(`- INDISPONÍVEL: ${l.title.slice(0, 50)}`);
    delete l.falhas; delete l.alerta;
    l.unavailable = true; l.checked = Date.now(); atualizados++;
    continue;
  }
  // falha de leitura não é falta de estoque: mantém como estava e avisa
  if (!isFinite(preco) || preco <= 0 || !mesmoProduto) {
    // Duas falhas seguidas: sinaliza (ex.: link caindo em perfil vazio).
    l.falhas = (l.falhas || 0) + 1;
    if (l.falhas >= 2) l.alerta = 'link não mostra o produto há ' + l.falhas + ' leituras, abrir e conferir';
    ignorados.push(l.title); continue;
  }
  delete l.falhas;
  // Trava do preço manual: se o preço do site não é o que o robô gravou por último,
  // alguém mudou à mão. Não mexe até a loja mostrar o mesmo valor.
  // Lavadora: em 29/12 a loja mostrava 345,22 pro João e o robô lia 318,50.
  const conferidoPeloJoao = /Lavadora.*K.rcher/i.test(l.title) && l.price === 'R$ 345,22';
  const doRobo = conferidoPeloJoao ? 'R$ 318,50' : (l.precoRobo ?? ANTES_DA_TRAVA[l.id]);
  if (doRobo !== undefined && l.price !== doRobo && brl(preco) !== l.price) {
    l.precoRobo = doRobo;
    l.alerta = 'preço manual mantido (' + l.price + '), robô leu ' + brl(preco);
    ignorados.push(l.title); continue;
  }
  if (suspeito) { l.alerta = suspeito; ignorados.push(l.title); continue; }
  if (isFinite(antesNum) && (preco < antesNum / 4 || preco > antesNum * 4)) { l.alerta = 'preço lido muito diferente: ' + brl(preco); ignorados.push(l.title); continue; }
  // Só baixa o preço se o cartão da loja ou as parcelas sem juros confirmam o valor.
  // Sem isso, mantém o do site e avisa.
  if (isFinite(antesNum) && preco < antesNum - 0.001 && !(Math.abs(noCartao - preco) < 0.001)) {
    const p = parcelas.match(/^(\d+)x de (.+) sem juros$/);
    if (!p || Math.abs(+p[1] * num(p[2]) - preco) > +p[1] * 0.01 + 0.001) {
      l.precoRobo = l.precoRobo ?? l.price;
      if (!l.unavailableManual) delete l.unavailable;
      l.alerta = 'preço menor sem confirmação: site ' + l.price + ', robô leu ' + brl(preco) + ' (abrir a loja e conferir)';
      l.leitura = trecho; // texto da loja, pra ajustar a regra
      ignorados.push(l.title); continue;
    }
  }
  delete l.alerta; delete l.leitura;
  const antes = l.price;
  l.price = brl(preco);
  l.precoRobo = l.price;
  // Promoção só existe se a loja mostra valor antigo maior que o preço agora.
  // Se a loja não mostra valor antigo, a promoção acabou (ou não deu pra ler):
  // apaga o valor antigo do site em vez de deixar desconto falso no ar.
  // Pode esconder uma promoção real numa leitura falha, mas nunca inventa desconto.
  if (isFinite(antigo) && antigo > preco) { l.oldPrice = brl(antigo); l.promo = true; }
  else { l.oldPrice = ''; l.promo = false; delete l.autoPromo; }
  if (parcelas) {
    // A loja mostrou parcela sem juros agora: vale a da loja, mais atual que a manual.
    l.installments = parcelas; delete l.installmentsManual;
  } else if (l.installmentsManual && l.installments) {
    // Parcela escolhida à mão no editor: mantém a quantidade, recalcula o valor
    // pelo preço novo, pra não ficar parcela velha quando o preço muda.
    const qtd = parseInt((String(l.installments).match(/^(\d+)x/) || [])[1], 10);
    if (qtd >= 2) l.installments = qtd + 'x de ' + brl(preco / qtd) + ' sem juros';
    else { delete l.installments; delete l.installmentsManual; }
  } else {
    delete l.installments;
  }
  if (frete !== null) l.freeShip = frete;
  if (!l.unavailableManual) delete l.unavailable;
  l.checked = Date.now();
  atualizados++;
  if (antes !== l.price) { mudaram++; console.log(`- ${l.title.slice(0, 50)}: ${antes || '(sem preço)'} -> ${l.price}`); }
}

console.log(`${atualizados} produto(s) conferido(s) de ${links.length}.`);
// Teste único e só de leitura: a API oficial responde pros nossos produtos?
// Não muda preço nenhum. O resultado fica em data.testeApi.
if (!data.testeApi && (acesso || process.env.ML_SKIP_AUTH)) {
  const teste = [];
  for (const l of links.filter((x) => /Panelas|Lavadora|Grill/i.test(x.title)).slice(0, 3)) {
    const item = { produto: l.title.slice(0, 40), site: l.price, respostas: [] };
    try {
      const r = await fetch(l.url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
      const html = await r.text();
      const corte = html.indexOf('Ir para produto');
      const perto = corte > 0 ? html.slice(Math.max(0, corte - 4000), corte + 200) : '';
      const ids = [...new Set([...perto.matchAll(/MLB-?(\d{6,})/g)].map((m) => 'MLB' + m[1]))].slice(0, 4);
      item.ids = ids;
      for (const id of ids) {
        for (const caminho of ['/items/' + id + '/sale_price?context=channel_marketplace', '/products/' + id]) {
          const a = await fetch(API + caminho, { headers: { authorization: 'Bearer ' + acesso }, signal: AbortSignal.timeout(20000) });
          const j = await a.json().catch(() => ({}));
          item.respostas.push({ caminho, status: a.status, preco: j.amount ?? j.buy_box_winner?.price, antigo: j.regular_amount ?? j.buy_box_winner?.original_price });
        }
      }
    } catch (e) { item.erro = String(e.message).slice(0, 100); }
    teste.push(item);
  }
  data.testeApi = teste;
}
data.updated = Date.now();
fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
console.log(`Conferidos: ${atualizados}. Preço mudou em: ${mudaram}.`);
if (ignorados.length) console.log('Não consegui conferir: ' + ignorados.join(' | '));
