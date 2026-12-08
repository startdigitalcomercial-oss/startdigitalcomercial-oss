'use strict';
/* ============================================================
   DOCX — um gerador pequeno, sem biblioteca

   Um arquivo .docx é um ZIP com alguns XML dentro. Aqui montamos
   os dois na mão: o ZIP (com o zlib que já vem no Node) e os XML
   do Word.

   PARA QUE SERVE: a cópia EDITÁVEL do contrato, para uso interno.
   A versão oficial e imutável continua sendo o PDF — baixar ou
   mexer no DOCX não muda nada no que está guardado no sistema.

   Recebe os MESMOS blocos do PDF (api/_lib/pdf.js), então os dois
   arquivos sempre saem do mesmo texto congelado.
   ============================================================ */
const zlib = require('zlib');

/* ---------------- ZIP ---------------- */
const TABELA = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = TABELA[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
// Data fixa dentro do ZIP: o mesmo conteúdo gera sempre o mesmo arquivo.
const HORA = 0, DIA = ((2026 - 1980) << 9) | (1 << 5) | 1;
function zip(arquivos) {
  const partes = [], central = [];
  let pos = 0;
  arquivos.forEach(function (a) {
    const nome = Buffer.from(a.nome, 'utf8'), cru = Buffer.from(a.conteudo, 'utf8');
    const comp = zlib.deflateRawSync(cru, { level: 9 }), crc = crc32(cru);
    const cab = Buffer.alloc(30);
    cab.writeUInt32LE(0x04034b50, 0); cab.writeUInt16LE(20, 4); cab.writeUInt16LE(0x0800, 6); cab.writeUInt16LE(8, 8);
    cab.writeUInt16LE(HORA, 10); cab.writeUInt16LE(DIA, 12); cab.writeUInt32LE(crc, 14);
    cab.writeUInt32LE(comp.length, 18); cab.writeUInt32LE(cru.length, 22); cab.writeUInt16LE(nome.length, 26); cab.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(HORA, 12); c.writeUInt16LE(DIA, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(cru.length, 24); c.writeUInt16LE(nome.length, 28);
    c.writeUInt32LE(pos, 42);
    partes.push(cab, nome, comp); central.push(c, nome);
    pos += 30 + nome.length + comp.length;
  });
  const dir = Buffer.concat(central), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat(partes.concat([dir, fim]));
}

/* ---------------- XML do Word ---------------- */
function esc(t) {
  // caracteres de controle não podem entrar num XML
  return String(t == null ? '' : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// "texto **forte** texto" → pedaços com ou sem negrito
function pedacos(txt, rico) {
  if (!rico) return [{ txt: String(txt), negrito: false }];
  const saida = [];
  String(txt).split('**').forEach(function (p, i) { if (p) saida.push({ txt: p, negrito: i % 2 === 1 }); });
  return saida;
}
function corrida(txt, o) {
  o = o || {};
  const props = (o.negrito ? '<w:b/>' : '') + (o.cor ? '<w:color w:val="' + o.cor + '"/>' : '') + (o.tam ? '<w:sz w:val="' + o.tam + '"/>' : '');
  // quebra de linha dentro do parágrafo vira <w:br/>
  return String(txt).split('\n').map(function (ln, i) {
    return '<w:r>' + (props ? '<w:rPr>' + props + '</w:rPr>' : '') + (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + esc(ln) + '</w:t></w:r>';
  }).join('');
}
function paragrafo(b) {
  if (b.t === 'pagina') return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  if (b.t === 'linha') return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFC4CE"/></w:pBdr><w:spacing w:after="120"/></w:pPr></w:p>';
  if (b.t === 'h1') return '<w:p><w:pPr><w:pStyle w:val="Titulo1"/></w:pPr>' + corrida(b.x) + '</w:p>';
  if (b.t === 'h2') return '<w:p><w:pPr><w:pStyle w:val="Titulo2"/></w:pPr>' + corrida(b.x) + '</w:p>';
  if (b.t === 'pq') return '<w:p><w:pPr><w:spacing w:after="80"/></w:pPr>' + corrida(b.x, { tam: 17, cor: '5B6272' }) + '</w:p>';
  const rico = b.t === 'rico' || b.t === 'li';
  const dentro = pedacos(b.x || '', rico).map(function (p) { return corrida(p.txt, { negrito: p.negrito || b.t === 'b' }); }).join('');
  if (b.t === 'li') return '<w:p><w:pPr><w:spacing w:after="60"/><w:ind w:left="360" w:hanging="240"/></w:pPr>' + corrida('•  ') + dentro + '</w:p>';
  return '<w:p>' + dentro + '</w:p>';
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/* blocos: os mesmos do PDF — [{ t: 'h1'|'h2'|'p'|'b'|'pq'|'rico'|'li'|'linha'|'pagina', x }]
   opts:   { rodape: ['linha 1', 'linha 2', ...], titulo: 'nome do documento' }            */
function gera(blocos, opts) {
  opts = opts || {};
  const corpo = (blocos || []).map(paragrafo).join('');
  const documento = CAB + '<w:document ' + NS + '><w:body>' + corpo +
    '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1247" w:right="1247" w:bottom="1361" w:left="1247" w:header="708" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const rodape = CAB + '<w:ftr ' + NS + '>' +
    '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="6" w:color="BFC4CE"/></w:pBdr><w:spacing w:after="0"/></w:pPr>' + corrida('StartDigital', { negrito: true, tam: 18 }) + '</w:p>' +
    (opts.rodape || []).map(function (ln) { return '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>' + corrida(ln, { tam: 14, cor: '5B6272' }) + '</w:p>'; }).join('') + '</w:ftr>';
  const estilos = CAB + '<w:styles ' + NS + '>' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Titulo1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="120" w:after="200"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Titulo2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:szCs w:val="23"/></w:rPr></w:style>' +
    '</w:styles>';
  const nucleo = CAB + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<dc:title>' + esc(opts.titulo || 'Contrato') + '</dc:title><dc:creator>StartDigital</dc:creator></cp:coreProperties>';
  return zip([
    { nome: '[Content_Types].xml', conteudo: CAB + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
    { nome: '_rels/.rels', conteudo: CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
    { nome: 'docProps/core.xml', conteudo: nucleo },
    { nome: 'word/document.xml', conteudo: documento },
    { nome: 'word/styles.xml', conteudo: estilos },
    { nome: 'word/footer1.xml', conteudo: rodape },
    { nome: 'word/_rels/document.xml.rels', conteudo: CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>' }
  ]);
}

module.exports = { gera, zip, crc32 };
