'use strict';
/* ============================================================
   PDF — um gerador pequeno, sem biblioteca

   Serve para o contrato final: texto corrido, titulos e o
   registro de assinaturas. Nao desenha imagem nem tabela.

   POR QUE EXISTE: a versao oficial do contrato tem que sair do
   SERVIDOR (a tela nao pode ser a dona do documento), e o
   sistema nao usa dependencias. Um PDF de texto e um formato
   simples o bastante para escrever na mao.

   O MESMO CONTEUDO GERA SEMPRE O MESMO ARQUIVO, byte a byte:
   nao entra data de criacao nem numero aleatorio. E isso que
   permite guardar o SHA-256 do PDF e conferir depois.

   Letras: Helvetica e Helvetica-Bold (todo leitor de PDF ja tem),
   com os acentos do portugues (codificacao WinAnsi).
   ============================================================ */

const L = 595.28, A = 841.89;                 // A4, em pontos
const MARGEM = 56, RODAPE = 44;

// largura aproximada de cada letra da Helvetica (em milesimos do tamanho)
const ESTREITAS = 'ijl.,:;|!\'`', MEIAS = 'ftrI-()[]{}/\\ "*', LARGAS = 'mMW@%', GORDAS = 'ABCDEFGHKNOPQRSUVXYZwÁÀÂÃÉÊÍÓÔÕÚÇ&';
function larguraLetra(c) {
  if (c === ' ') return 278;
  if (ESTREITAS.indexOf(c) >= 0) return 240;
  if (MEIAS.indexOf(c) >= 0) return 310;
  if (LARGAS.indexOf(c) >= 0) return 860;
  if (GORDAS.indexOf(c) >= 0) return 700;
  return 556;
}
function largura(txt, tam, negrito) {
  let s = 0;
  for (let i = 0; i < txt.length; i++) s += larguraLetra(txt[i]);
  return s / 1000 * tam * (negrito ? 1.06 : 1.02);      // folga: melhor quebrar cedo que estourar a margem
}

// texto do JavaScript → bytes WinAnsi, ja com os escapes de uma string de PDF
const ESPECIAIS = { '—': 0x97, '–': 0x96, '“': 0x93, '”': 0x94, '‘': 0x91, '’': 0x92, '•': 0x95, '…': 0x85, '€': 0x80 };
function bytesDe(txt) {
  const saida = [];
  for (const ch of String(txt)) {
    let n = ch.codePointAt(0);
    if (ESPECIAIS[ch]) n = ESPECIAIS[ch];
    else if (n > 255) { if (n > 0xFFFF) continue; n = 63; }           // emoji some; o resto vira "?"
    if (n === 40 || n === 41 || n === 92) saida.push(92);                // ( ) \ precisam de barra
    saida.push(n);
  }
  return Buffer.from(saida);
}

function quebra(txt, tam, negrito, larguraUtil) {
  const linhas = [];
  String(txt).split('\n').forEach(function (par) {
    let atual = '';
    par.split(/[ \t]+/).forEach(function (palavra) {
      const tenta = atual ? atual + ' ' + palavra : palavra;
      if (atual && largura(tenta, tam, negrito) > larguraUtil) { linhas.push(atual); atual = palavra; }
      else atual = tenta;
    });
    linhas.push(atual);
  });
  return linhas;
}

const ESTILOS = {
  h1: { tam: 16, negrito: true, entre: 21, antes: 4, depois: 10 },
  h2: { tam: 11.5, negrito: true, entre: 15.5, antes: 12, depois: 4 },
  p: { tam: 10.5, negrito: false, entre: 14.6, antes: 0, depois: 7 },
  b: { tam: 10.5, negrito: true, entre: 14.6, antes: 0, depois: 2 },
  pq: { tam: 8.6, negrito: false, entre: 11.6, antes: 0, depois: 3 }
};

/* blocos: [{ t: 'h1'|'h2'|'p'|'b'|'pq'|'linha'|'pagina', x: 'texto' }]
   opts:   { rodape: 'texto que vai no pe de toda pagina' }            */
function gera(blocos, opts) {
  opts = opts || {};
  const util = L - 2 * MARGEM;
  const paginas = [[]];
  let y = A - MARGEM;
  const nova = function () { paginas.push([]); y = A - MARGEM; };

  (blocos || []).forEach(function (b) {
    if (b.t === 'pagina') { if (paginas[paginas.length - 1].length) nova(); return; }
    if (b.t === 'linha') {
      if (y - 14 < MARGEM + RODAPE) nova();
      y -= 6; paginas[paginas.length - 1].push({ linha: y }); y -= 10; return;
    }
    const e = ESTILOS[b.t] || ESTILOS.p;
    const linhas = quebra(b.x || '', e.tam, e.negrito, util);
    // um titulo nunca fica sozinho no pe da pagina
    if (e.negrito && y - e.antes - e.entre * 2 < MARGEM + RODAPE) nova();
    y -= e.antes;
    linhas.forEach(function (ln) {
      if (y - e.entre < MARGEM + RODAPE) nova();
      y -= e.entre;
      if (ln) paginas[paginas.length - 1].push({ x: MARGEM, y: y, tam: e.tam, negrito: e.negrito, txt: ln });
    });
    y -= e.depois;
  });

  // ---- escreve o arquivo ----
  const pedacos = [], desloc = [];
  let pos = 0;
  const poe = function (b) { if (typeof b === 'string') b = Buffer.from(b, 'latin1'); pedacos.push(b); pos += b.length; };
  const objeto = function (n, corpo) { desloc[n] = pos; poe(n + ' 0 obj\n'); poe(corpo); poe('\nendobj\n'); };
  const num = function (v) { return (Math.round(v * 100) / 100).toString(); };

  poe('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const total = paginas.length;
  const idPagina = function (i) { return 5 + i * 2; };
  objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objeto(2, '<< /Type /Pages /Count ' + total + ' /Kids [' + paginas.map(function (_, i) { return idPagina(i) + ' 0 R'; }).join(' ') + '] >>');
  objeto(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objeto(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  paginas.forEach(function (itens, i) {
    const partes = [];
    itens.forEach(function (it) {
      if (it.linha !== undefined) {
        partes.push(Buffer.from('0.75 G 0.6 w ' + MARGEM + ' ' + num(it.linha) + ' m ' + num(L - MARGEM) + ' ' + num(it.linha) + ' l S\n', 'latin1'));
        return;
      }
      partes.push(Buffer.from('BT /' + (it.negrito ? 'F2' : 'F1') + ' ' + it.tam + ' Tf 0.1 g ' + num(it.x) + ' ' + num(it.y) + ' Td (', 'latin1'));
      partes.push(bytesDe(it.txt));
      partes.push(Buffer.from(') Tj ET\n', 'latin1'));
    });
    const pe = (opts.rodape ? opts.rodape + '  ·  ' : '') + 'página ' + (i + 1) + ' de ' + total;
    partes.push(Buffer.from('0.75 G 0.6 w ' + MARGEM + ' ' + (MARGEM + 22) + ' m ' + num(L - MARGEM) + ' ' + (MARGEM + 22) + ' l S\nBT /F1 8 Tf 0.4 g ' + MARGEM + ' ' + (MARGEM + 8) + ' Td (', 'latin1'));
    partes.push(bytesDe(pe));
    partes.push(Buffer.from(') Tj ET\n', 'latin1'));
    const fluxo = Buffer.concat(partes);
    objeto(idPagina(i), '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + L + ' ' + A + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (idPagina(i) + 1) + ' 0 R >>');
    desloc[idPagina(i) + 1] = pos;
    poe((idPagina(i) + 1) + ' 0 obj\n<< /Length ' + fluxo.length + ' >>\nstream\n'); poe(fluxo); poe('\nendstream\nendobj\n');
  });

  const n = 5 + total * 2, ondeXref = pos;
  poe('xref\n0 ' + n + '\n0000000000 65535 f \n');
  for (let k = 1; k < n; k++) poe(String(desloc[k]).padStart(10, '0') + ' 00000 n \n');
  poe('trailer\n<< /Size ' + n + ' /Root 1 0 R >>\nstartxref\n' + ondeXref + '\n%%EOF\n');
  return Buffer.concat(pedacos);
}

module.exports = { gera, quebra, largura, bytesDe };
