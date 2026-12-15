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

// Texto com **negrito** no meio: quebra em linhas, e cada linha em
// pedaços (com ou sem negrito). Serve para os blocos 'rico' e 'li'.
function quebraRica(txt, tam, larguraUtil) {
  const linhas = [];
  String(txt).split('\n').forEach(function (par) {
    // palavras, cada uma sabendo se é negrito e se vem COLADA na anterior
    // (ex.: a vírgula logo depois de um **negrito**)
    const palavras = [];
    let fimComEspaco = true;
    par.split('**').forEach(function (trecho, i) {
      const comecaColado = !fimComEspaco && !/^[ \t]/.test(trecho);
      trecho.split(/[ \t]+/).filter(Boolean).forEach(function (w, k) { palavras.push({ w: w, negrito: i % 2 === 1, colada: k === 0 && comecaColado }); });
      if (trecho) fimComEspaco = /[ \t]$/.test(trecho);
    });
    let atual = [], larg = 0;
    const fecha = function () {
      const runs = [];
      atual.forEach(function (p, k) {
        const prox = atual[k + 1], txtRun = p.w + (prox && !prox.colada ? ' ' : ''), ult = runs[runs.length - 1];
        if (ult && ult.negrito === p.negrito) ult.txt += txtRun; else runs.push({ txt: txtRun, negrito: p.negrito });
      });
      linhas.push(runs);
    };
    palavras.forEach(function (p) {
      const l = largura(p.w, tam, p.negrito), espaco = atual.length && !p.colada ? largura(' ', tam, false) : 0;
      if (atual.length && !p.colada && larg + espaco + l > larguraUtil) { fecha(); atual = [p]; larg = l; }
      else { atual.push(p); larg += espaco + l; }
    });
    fecha();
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
           e também 'rico' (parágrafo que aceita **negrito** no meio)
           e 'li' (item de lista, com a bolinha e o recuo)
   opts:   { rodape: 'texto que vai no pe de toda pagina' }
           ou { pe: { marca: 'StartDigital', linhas: ['...', '...', '...'] } }
           — o pe com o logo (o raio da Start, desenhado em vetor: nao
             e imagem colada) e ate tres linhas pequenas ao lado.        */

// O raio da Start num quadro 512x512 (o mesmo desenho do icone do site).
const RAIO = [[256, 96], [256, 200], [472, 200], [256, 416], [256, 312], [40, 312]];
function desenhaMarca(x, y, lado) {
  const n = function (v) { return (Math.round(v * 100) / 100).toString(); };
  const r = lado * 0.22, k = r * 0.5523, x1 = x + lado, y1 = y + lado;
  // quadrado de cantos redondos, pintado com o degrade azul → uva
  let s = 'q ' + n(x + r) + ' ' + n(y) + ' m ' + n(x1 - r) + ' ' + n(y) + ' l ' + n(x1 - r + k) + ' ' + n(y) + ' ' + n(x1) + ' ' + n(y + r - k) + ' ' + n(x1) + ' ' + n(y + r) + ' c ' +
    n(x1) + ' ' + n(y1 - r) + ' l ' + n(x1) + ' ' + n(y1 - r + k) + ' ' + n(x1 - r + k) + ' ' + n(y1) + ' ' + n(x1 - r) + ' ' + n(y1) + ' c ' +
    n(x + r) + ' ' + n(y1) + ' l ' + n(x + r - k) + ' ' + n(y1) + ' ' + n(x) + ' ' + n(y1 - r + k) + ' ' + n(x) + ' ' + n(y1 - r) + ' c ' +
    n(x) + ' ' + n(y + r) + ' l ' + n(x) + ' ' + n(y + r - k) + ' ' + n(x + r - k) + ' ' + n(y) + ' ' + n(x + r) + ' ' + n(y) + ' c h W n /Sh1 sh Q\n';
  // o raio branco por cima (no PDF o eixo y cresce para cima)
  s += '1 g ' + RAIO.map(function (p, i) { return n(x + p[0] / 512 * lado) + ' ' + n(y + lado - p[1] / 512 * lado) + (i ? ' l' : ' m'); }).join(' ') + ' h f\n';
  return s;
}
function gera(blocos, opts) {
  opts = opts || {};
  const util = L - 2 * MARGEM;
  const paginas = [[]];
  let y = A - MARGEM;
  const nova = function () { paginas.push([]); y = A - MARGEM; };
  // figuras (assinaturas e rubricas): cada uma entra uma vez no arquivo, mesmo usada em varias paginas
  const figuras = [];
  const registra = function (img) { let k = figuras.indexOf(img); if (k < 0) { figuras.push(img); k = figuras.length - 1; } return k; };
  const corta = function (txt, tam, negrito, cabe) { txt = String(txt || ''); while (txt.length > 3 && largura(txt, tam, negrito) > cabe) txt = txt.slice(0, -4).trim() + '...'; return txt; };
  let ultimaRub = -1;                                  // ate que pagina vao as rubricas (-1 = nenhuma)

  (blocos || []).forEach(function (b) {
    if (b.t === 'pagina') { if (paginas[paginas.length - 1].length) nova(); return; }
    if (b.t === 'fimrubricas') { ultimaRub = paginas.length - 1; return; }
    // QUADRO DE ASSINATURAS: duas por linha — a figura pousada na linha, o nome, o papel e a data
    if (b.t === 'assina') {
      const itens = b.itens || [], vao = 28, larg = (util - vao) / 2, alto = 106;
      for (let k = 0; k < itens.length; k += 2) {
        if (y - alto < MARGEM + RODAPE) nova();
        const pg = paginas[paginas.length - 1], base = y - 64;
        itens.slice(k, k + 2).forEach(function (it, j) {
          const x0 = MARGEM + j * (larg + vao);
          if (it.img) {
            const esc = Math.min((larg - 20) / it.img.w, 56 / it.img.h), w = it.img.w * esc, h = it.img.h * esc;
            pg.push({ img: registra(it.img), x: x0 + (larg - w) / 2, y: base - h * 0.28, w: w, h: h });   // a cursiva cruza a linha, como no papel
          } else if (it.sem) pg.push({ x: x0 + 2, y: base + 7, tam: 8.5, negrito: false, txt: corta(it.sem, 8.5, false, larg), cinza: '0.45' });
          pg.push({ traco: [x0, base, x0 + larg] });
          pg.push({ x: x0, y: base - 13, tam: 9.5, negrito: true, txt: corta(it.nome, 9.5, true, larg) });
          if (it.papel) pg.push({ x: x0, y: base - 24, tam: 8.5, negrito: false, txt: corta(it.papel, 8.5, false, larg), cinza: '0.35' });
          if (it.nota) pg.push({ x: x0, y: base - 34, tam: 7.2, negrito: false, txt: corta(it.nota, 7.2, false, larg), cinza: '0.45' });
        });
        y -= alto;
      }
      return;
    }
    if (b.t === 'linha') {
      if (y - 14 < MARGEM + RODAPE) nova();
      y -= 6; paginas[paginas.length - 1].push({ linha: y }); y -= 10; return;
    }
    if (b.t === 'rico' || b.t === 'li') {
      const er = ESTILOS.p, recuo = b.t === 'li' ? 16 : 0;
      quebraRica(b.x || '', er.tam, util - recuo).forEach(function (runs, k) {
        if (y - er.entre < MARGEM + RODAPE) nova();
        y -= er.entre;
        if (b.t === 'li' && k === 0) paginas[paginas.length - 1].push({ x: MARGEM + 3, y: y, tam: er.tam, negrito: false, txt: '•' });
        if (runs.length) paginas[paginas.length - 1].push({ x: MARGEM + recuo, y: y, tam: er.tam, runs: runs });
      });
      y -= b.t === 'li' ? 3 : er.depois;
      return;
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

  // CAMPOS POSICIONADOS: figura colocada num ponto exato de uma pagina (medidas em fracao da folha, do alto para baixo)
  const soltos = {};
  (opts.campos || []).forEach(function (cp) {
    const i = Math.round(Number(cp.pagina));
    if (!cp.img || !(i >= 0 && i < paginas.length)) return;
    const cx = cp.x * L, cw = cp.w * L, ch = cp.h * A, cy = A - cp.y * A - ch;
    const esc = Math.min(cw / cp.img.w, ch / cp.img.h), w = cp.img.w * esc, h = cp.img.h * esc;
    (soltos[i] = soltos[i] || []).push({ img: registra(cp.img), x: cx + (cw - w) / 2, y: cy + (ch - h) / 2, w: w, h: h });
  });
  const rubricas = (opts.rubricas || []).filter(Boolean);
  rubricas.forEach(registra);
  // so o desenho das paginas, sem gerar arquivo: e o que a tela de "posicionar assinaturas" mostra
  if (opts.mapa) {
    return { largura: L, altura: A, corpo: ultimaRub, paginas: paginas.map(function (itens) {
      return itens.filter(function (it) { return it.txt !== undefined || it.runs || it.linha !== undefined; }).map(function (it) {
        if (it.linha !== undefined) return { linha: it.linha };
        return it.runs ? { x: it.x, y: it.y, tam: it.tam, runs: it.runs } : { x: it.x, y: it.y, tam: it.tam, negrito: !!it.negrito, txt: it.txt };
      });
    }) };
  }

  // ---- escreve o arquivo ----
  const pedacos = [], desloc = [];
  let pos = 0;
  const poe = function (b) { if (typeof b === 'string') b = Buffer.from(b, 'latin1'); pedacos.push(b); pos += b.length; };
  const objeto = function (n, corpo) { desloc[n] = pos; poe(n + ' 0 obj\n'); poe(corpo); poe('\nendobj\n'); };
  const num = function (v) { return (Math.round(v * 100) / 100).toString(); };

  poe('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const total = paginas.length;
  const idPagina = function (i) { return 5 + i * 2; };
  const idFigura = function (k) { return 5 + total * 2 + k * 2; };   // k: a mascara do traco; k + 1: a tinta
  const poeFigura = function (it) { return 'q ' + num(it.w) + ' 0 0 ' + num(it.h) + ' ' + num(it.x) + ' ' + num(it.y) + ' cm /Im' + it.img + ' Do Q\n'; };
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
      if (it.runs) {                                   // uma linha com pedaços normais e em negrito
        partes.push(Buffer.from('BT 0.1 g ' + num(it.x) + ' ' + num(it.y) + ' Td ', 'latin1'));
        it.runs.forEach(function (r) {
          partes.push(Buffer.from('/' + (r.negrito ? 'F2' : 'F1') + ' ' + it.tam + ' Tf (', 'latin1'));
          partes.push(bytesDe(r.txt)); partes.push(Buffer.from(') Tj ', 'latin1'));
        });
        partes.push(Buffer.from('ET\n', 'latin1'));
        return;
      }
      if (it.img !== undefined) { partes.push(Buffer.from(poeFigura(it), 'latin1')); return; }
      if (it.traco) { partes.push(Buffer.from('0.55 G 0.6 w ' + num(it.traco[0]) + ' ' + num(it.traco[1]) + ' m ' + num(it.traco[2]) + ' ' + num(it.traco[1]) + ' l S\n', 'latin1')); return; }
      partes.push(Buffer.from('BT /' + (it.negrito ? 'F2' : 'F1') + ' ' + it.tam + ' Tf ' + (it.cinza || '0.1') + ' g ' + num(it.x) + ' ' + num(it.y) + ' Td (', 'latin1'));
      partes.push(bytesDe(it.txt));
      partes.push(Buffer.from(') Tj ET\n', 'latin1'));
    });
    (soltos[i] || []).forEach(function (it) { partes.push(Buffer.from(poeFigura(it), 'latin1')); });
    // RUBRICAS: no pe de cada pagina do contrato, lado a lado, a direita
    if (i <= ultimaRub && rubricas.length) {
      let xr = L - MARGEM; const yr = opts.pe ? 72 : MARGEM + 26;
      rubricas.forEach(function (img) {
        const esc = Math.min(44 / img.w, 22 / img.h), w = img.w * esc, h = img.h * esc;
        xr -= w; partes.push(Buffer.from(poeFigura({ img: registra(img), x: xr, y: yr, w: w, h: h }), 'latin1')); xr -= 8;
      });
    }
    let recursos = '/Font << /F1 3 0 R /F2 4 0 R >>';
    if (figuras.length) recursos += ' /XObject << ' + figuras.map(function (_, k) { return '/Im' + k + ' ' + (idFigura(k) + 1) + ' 0 R'; }).join(' ') + ' >>';
    if (opts.pe) {
      // PE COM A MARCA: linha fina, o logo a esquerda e os dizeres ao lado
      const base = 34, lado = 24, xTxt = MARGEM + 104;
      const escreve = function (fonte, tam, cinza, x, y, txt) {
        partes.push(Buffer.from('BT /' + fonte + ' ' + tam + ' Tf ' + cinza + ' g ' + num(x) + ' ' + num(y) + ' Td (', 'latin1'));
        partes.push(bytesDe(txt)); partes.push(Buffer.from(') Tj ET\n', 'latin1'));
      };
      partes.push(Buffer.from('0.82 G 0.6 w ' + MARGEM + ' ' + (base + 34) + ' m ' + num(L - MARGEM) + ' ' + (base + 34) + ' l S\n' + desenhaMarca(MARGEM, base + 1, lado), 'latin1'));
      escreve('F2', 9.5, '0.12', MARGEM + lado + 6, base + 9, opts.pe.marca || '');
      (opts.pe.linhas || []).slice(0, 3).forEach(function (ln, k) { escreve('F1', 6.6, '0.38', xTxt, base + 20 - k * 9.4, ln); });
      const pg = 'página ' + (i + 1) + ' de ' + total;
      escreve('F1', 6.6, '0.38', L - MARGEM - largura(pg, 6.6, false), base - 8, pg);
      recursos += ' /Shading << /Sh1 << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [' + MARGEM + ' ' + (base + 1 + lado) + ' ' + (MARGEM + lado) + ' ' + (base + 1) +
        '] /Function << /FunctionType 2 /Domain [0 1] /C0 [0.122 0.29 0.659] /C1 [0.741 0.443 0.875] /N 1 >> /Extend [true true] >> >>';
    } else {
      const pe = (opts.rodape ? opts.rodape + '  ·  ' : '') + 'página ' + (i + 1) + ' de ' + total;
      partes.push(Buffer.from('0.75 G 0.6 w ' + MARGEM + ' ' + (MARGEM + 22) + ' m ' + num(L - MARGEM) + ' ' + (MARGEM + 22) + ' l S\nBT /F1 8 Tf 0.4 g ' + MARGEM + ' ' + (MARGEM + 8) + ' Td (', 'latin1'));
      partes.push(bytesDe(pe));
      partes.push(Buffer.from(') Tj ET\n', 'latin1'));
    }
    const fluxo = Buffer.concat(partes);
    objeto(idPagina(i), '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + L + ' ' + A + '] /Resources << ' + recursos + ' >> /Contents ' + (idPagina(i) + 1) + ' 0 R >>');
    desloc[idPagina(i) + 1] = pos;
    poe((idPagina(i) + 1) + ' 0 obj\n<< /Length ' + fluxo.length + ' >>\nstream\n'); poe(fluxo); poe('\nendstream\nendobj\n');
  });

  // cada figura sao dois objetos: a MASCARA (onde ha traco, com a suavidade da caneta) e a TINTA (um ponto da cor da caneta)
  const tinta = Buffer.from(opts.tinta || [16, 24, 64]);
  figuras.forEach(function (f, k) {
    desloc[idFigura(k)] = pos;
    poe(idFigura(k) + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + f.w + ' /Height ' + f.h + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' + f.alfa.length + ' >>\nstream\n');
    poe(f.alfa); poe('\nendstream\nendobj\n');
    desloc[idFigura(k) + 1] = pos;
    poe((idFigura(k) + 1) + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ' + idFigura(k) + ' 0 R /Length 3 >>\nstream\n');
    poe(tinta); poe('\nendstream\nendobj\n');
  });
  const n = 5 + total * 2 + figuras.length * 2, ondeXref = pos;
  poe('xref\n0 ' + n + '\n0000000000 65535 f \n');
  for (let k = 1; k < n; k++) poe(String(desloc[k]).padStart(10, '0') + ' 00000 n \n');
  poe('trailer\n<< /Size ' + n + ' /Root 1 0 R >>\nstartxref\n' + ondeXref + '\n%%EOF\n');
  return Buffer.concat(pedacos);
}

module.exports = { gera, quebra, quebraRica, largura, bytesDe };
