'use strict';
/* ============================================================
   CONTRATOS — A ASSINATURA VISUAL (cursiva, desenhada e rubrica)

   A assinatura que VALE continua sendo a eletrônica (código de
   verificação, aceite, data, IP, hash). O que mora aqui é o
   DESENHO dela: a letra cursiva ou o traço que a pessoa escolheu,
   para aparecer dentro do documento como numa folha de papel.

   Como funciona:
     - a tela (do cliente ou do painel) desenha a assinatura e a
       rubrica e manda cada uma como uma figura PNG;
     - aqui a figura é ABERTA e CONFERIDA (tamanho, formato, se
       tem traço de verdade) e refeita do zero — nada do arquivo
       original é guardado, só o desenho;
     - do desenho sai a "máscara" que o PDF usa. Ela é calculada
       UMA vez e guardada: o PDF final sai sempre igual, byte a
       byte, mesmo anos depois;
     - cada assinatura guarda a SUA cópia. Se a pessoa trocar de
       assinatura no futuro, os contratos antigos não mudam.

   Sem biblioteca: só o zlib que já vem com o Node.
   ============================================================ */

const zlib = require('zlib');
const crypto = require('crypto');
const db = require('./db');

const LIMITES = {
  assinatura: { w: 900, h: 320, texto: 400000 },
  rubrica: { w: 480, h: 320, texto: 240000 }
};
const TINTA = [16, 24, 64];                                     // azul-escuro de caneta (o mesmo para todo mundo)
const CABECA = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

/* ---------------- ler um PNG ---------------- */
// Devolve { w, h, canais, dados } com os pontos já "desfiltrados", ou null se não for um PNG simples.
function lePng(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 57 || !buf.subarray(0, 8).equals(CABECA)) return null;
    let pos = 8, w = 0, h = 0, canais = 0; const idat = [];
    while (pos + 12 <= buf.length) {
      const tam = buf.readUInt32BE(pos), tipo = buf.toString('latin1', pos + 4, pos + 8), ini = pos + 8;
      if (ini + tam + 4 > buf.length) return null;
      if (tipo === 'IHDR') {
        w = buf.readUInt32BE(ini); h = buf.readUInt32BE(ini + 4);
        const bits = buf[ini + 8], cor = buf[ini + 9], entrelacado = buf[ini + 12];
        canais = { 0: 1, 2: 3, 4: 2, 6: 4 }[cor] || 0;
        if (bits !== 8 || !canais || entrelacado !== 0) return null;
      } else if (tipo === 'IDAT') idat.push(buf.subarray(ini, ini + tam));
      else if (tipo === 'IEND') break;
      pos = ini + tam + 4;
    }
    if (!w || !h || !idat.length || w > 2000 || h > 2000) return null;
    const linha = w * canais, cru = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (linha + 1) * h + 16 });
    if (cru.length < (linha + 1) * h) return null;
    const dados = Buffer.alloc(linha * h);
    for (let y = 0; y < h; y++) {
      const filtro = cru[y * (linha + 1)], de = y * (linha + 1) + 1, para = y * linha;
      for (let x = 0; x < linha; x++) {
        const a = x >= canais ? dados[para + x - canais] : 0, b = y ? dados[para - linha + x] : 0, c = x >= canais && y ? dados[para - linha + x - canais] : 0;
        let v = cru[de + x];
        if (filtro === 1) v += a;
        else if (filtro === 2) v += b;
        else if (filtro === 3) v += (a + b) >> 1;
        else if (filtro === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : (pb <= pc ? b : c); }
        else if (filtro !== 0) return null;
        dados[para + x] = v & 255;
      }
    }
    return { w: w, h: h, canais: canais, dados: dados };
  } catch (e) { return null; }
}
// Quanto de TINTA há em cada ponto (0 = papel, 255 = traço cheio). Fundo branco opaco conta como papel.
function tintaDe(png) {
  const n = png.w * png.h, t = Buffer.alloc(n), c = png.canais, d = png.dados;
  for (let i = 0; i < n; i++) {
    const p = i * c;
    const claro = c >= 3 ? (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000 : d[p];
    const alfa = c === 4 ? d[p + 3] : (c === 2 ? d[p + 1] : 255);
    t[i] = Math.round(alfa * (255 - claro) / 255);
  }
  return t;
}

/* ---------------- escrever um PNG limpo ---------------- */
const CRC = (function () { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function pedaco(tipo, corpo) {
  const b = Buffer.alloc(12 + corpo.length);
  b.writeUInt32BE(corpo.length, 0); b.write(tipo, 4, 'latin1'); corpo.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + corpo.length)), 8 + corpo.length);
  return b;
}
// Do mapa de tinta sai um PNG novo: a cor da caneta com a transparência do traço.
function fazPng(w, h, tinta) {
  const cab = Buffer.alloc(13); cab.writeUInt32BE(w, 0); cab.writeUInt32BE(h, 4); cab[8] = 8; cab[9] = 6;
  const cru = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const base = y * (w * 4 + 1) + 1;
    for (let x = 0; x < w; x++) { const p = base + x * 4; cru[p] = TINTA[0]; cru[p + 1] = TINTA[1]; cru[p + 2] = TINTA[2]; cru[p + 3] = tinta[y * w + x]; }
  }
  return Buffer.concat([CABECA, pedaco('IHDR', cab), pedaco('IDAT', zlib.deflateSync(cru, { level: 9 })), pedaco('IEND', Buffer.alloc(0))]);
}

/* ---------------- conferir o que a tela mandou ---------------- */
// "data:image/png;base64,…" → { w, h, png, alfa } (tudo em base64) ou null se não servir.
function prepara(dataUrl, qual) {
  const lim = LIMITES[qual] || LIMITES.assinatura, txt = String(dataUrl || '');
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(txt.length <= lim.texto ? txt : '');
  if (!m) return null;
  const png = lePng(Buffer.from(m[1], 'base64'));
  if (!png || png.w < 40 || png.h < 20 || png.w > lim.w || png.h > lim.h) return null;
  const tinta = tintaDe(png);
  // folha em branco (ou um pontinho) não é assinatura; um borrão que cobre tudo também não
  let marcados = 0; for (let i = 0; i < tinta.length; i++) if (tinta[i] > 60) marcados++;
  const parte = marcados / tinta.length;
  if (marcados < 60 || parte > 0.6) return null;
  return { w: png.w, h: png.h, png: fazPng(png.w, png.h, tinta).toString('base64'), alfa: zlib.deflateSync(tinta, { level: 9 }).toString('base64') };
}
// O pacote inteiro: { tipo, estilo, assinatura, rubrica } vindo da tela → o que fica guardado.
function limpa(v) {
  if (!v || typeof v !== 'object') return null;
  const a = prepara(v.assinatura, 'assinatura');
  if (!a) return null;
  const tipo = v.tipo === 'desenho' ? 'desenho' : 'cursiva', estilo = Math.round(Number(v.estilo));
  return { tipo: tipo, estilo: tipo === 'cursiva' && estilo >= 1 && estilo <= 3 ? estilo : 0, a: a, r: prepara(v.rubrica, 'rubrica'), em: new Date().toISOString() };
}
// Já está no formato guardado? (cópia da assinatura visual de um signatário interno para o contrato)
function guardada(v) { return v && v.a && v.a.png && v.a.alfa && v.a.w && v.a.h ? v : null; }

/* ---------------- para a tela e para o PDF ---------------- */
function paraTela(v) {
  v = guardada(v);
  if (!v) return null;
  return { tipo: v.tipo, estilo: v.estilo || 0, assinatura: 'data:image/png;base64,' + v.a.png, rubrica: v.r && v.r.png ? 'data:image/png;base64,' + v.r.png : '', em: v.em || null };
}
function figura(x) { return x && x.alfa && x.w && x.h ? { w: x.w, h: x.h, alfa: Buffer.from(x.alfa, 'base64') } : null; }
function paraPdf(v) {
  v = guardada(v);
  return v ? { assinatura: figura(v.a), rubrica: figura(v.r) } : null;
}

/* ---------------- a assinatura visual de quem assina pela Start ---------------- */
async function doUsuario(userId) {
  if (!userId) return null;
  try { const l = await db.selectOne('ct_visuais', { user_id: 'eq.' + userId, select: 'dados' }); return l ? guardada(l.dados) : null; }
  catch (e) { return null; }                                    // tabela ainda não criada: segue sem a figura
}
async function salvaDoUsuario(usuario, body) {
  if (!usuario) return { erro: 'Entre com o seu próprio usuário para escolher a sua assinatura. A senha mestra não representa uma pessoa.', status: 403 };
  const v = limpa(body);
  if (!v) return { erro: 'Não deu para ler a assinatura. Escolha um dos estilos ou desenhe de novo.' };
  if (!v.r) return { erro: 'Falta a rubrica. Escolha ou desenhe a sua rubrica.' };
  await db.upsert('ct_visuais', { user_id: usuario.id, dados: v, updated_at: new Date().toISOString() }, 'user_id');
  return { ok: true, visual: paraTela(v) };
}

/* ---------------- as letras cursivas ----------------
   Três letras de uso livre (licença OFL), publicadas no pacote aberto
   Fontsource. O arquivo NÃO mora no repositório: o servidor busca uma
   vez, CONFERE se é exatamente o arquivo esperado (pela impressão
   digital SHA-256) e só então entrega à tela. Arquivo diferente do
   esperado é recusado. Se a busca falhar, a tela usa a letra cursiva
   do próprio aparelho — ninguém fica sem assinar.                    */
const VERSAO_LETRAS = '5.3.1';
const LETRAS = {
  1: { pacote: 'great-vibes', arquivo: 'great-vibes-latin-400-normal.woff2', sha: 'c59dc73d29daf142ef2431f455d21464172374aa750d793a79d608735db2d856' },
  2: { pacote: 'dancing-script', arquivo: 'dancing-script-latin-600-normal.woff2', sha: 'c5fbb04a373ebe7195b8ef4feb2cf10632e72fb56158bdacc72095d4fa217b34' },
  3: { pacote: 'sacramento', arquivo: 'sacramento-latin-400-normal.woff2', sha: '2fcd867d2812578d001b0eca921848e24de91d01986f26e038be374ec7c5cfd2' }
};
const NA_MEMORIA = {};
async function fonte(n) {
  const f = LETRAS[Number(n)];
  if (!f) return { erro: 'Letra desconhecida.', status: 404 };
  if (NA_MEMORIA[n]) return { arquivo: NA_MEMORIA[n] };
  const caminho = '@fontsource/' + f.pacote + '@' + VERSAO_LETRAS + '/files/' + f.arquivo;
  const origens = process.env.CT_FONTES_URL ? [process.env.CT_FONTES_URL.replace(/\/+$/, '') + '/' + caminho] : ['https://cdn.jsdelivr.net/npm/' + caminho, 'https://unpkg.com/' + caminho];
  for (const url of origens) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length < 300000 && crypto.createHash('sha256').update(b).digest('hex') === f.sha) { NA_MEMORIA[n] = b; return { arquivo: b }; }
    } catch (e) { /* tenta a próxima origem */ }
  }
  return { erro: 'Letra indisponível agora.', status: 502 };
}

module.exports = { limpa, guardada, paraTela, paraPdf, doUsuario, salvaDoUsuario, fonte, lePng, fazPng, TINTA };
