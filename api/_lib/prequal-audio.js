'use strict';
/* ============================================================
   PRÉ-QUALIFICAÇÃO — OUVIR OS ÁUDIOS DO CANDIDATO

   O WhatsApp entrega o áudio; aqui ele é baixado (pela mesma
   Evolution que já envia as mensagens) e transformado em texto por
   um serviço de transcrição. A IA da conversa lê só o texto.

   O serviço é configurado por variável de ambiente (nada no código):
     TRANSCRICAO_API_KEY   a chave (também aceita OPENAI_API_KEY ou GROQ_API_KEY)
     TRANSCRICAO_URL       opcional: outro endereço compatível com /audio/transcriptions
     TRANSCRICAO_MODELO    opcional: outro modelo

   O arquivo de áudio NÃO é guardado no sistema: só a transcrição
   entra no histórico da conversa. O áudio continua no WhatsApp.
   ============================================================ */
const send = require('./send');

const MAX_BYTES = 20 * 1024 * 1024;        // ~20 MB: mais que isso o serviço recusa
function provedor() {
  const propria = process.env.TRANSCRICAO_API_KEY || '', openai = process.env.OPENAI_API_KEY || '', groq = process.env.GROQ_API_KEY || '';
  const chave = propria || openai || groq;
  if (!chave) return null;
  const ehGroq = /^gsk_/.test(chave) || (!propria && !openai && !!groq);
  return { chave: chave, nome: process.env.TRANSCRICAO_URL ? 'personalizado' : (ehGroq ? 'Groq' : 'OpenAI'),
    url: process.env.TRANSCRICAO_URL || (ehGroq ? 'https://api.groq.com/openai/v1/audio/transcriptions' : 'https://api.openai.com/v1/audio/transcriptions'),
    modelo: process.env.TRANSCRICAO_MODELO || (ehGroq ? 'whisper-large-v3-turbo' : 'whisper-1') };
}
function pronto() { return !!provedor(); }

// O arquivo do áudio, em base64. Se a Evolution já mandou junto no webhook, usa; senão, pede a ela.
async function baixa(dados, instancia) {
  const msg = (dados && dados.message) || {}, mime = String((msg.audioMessage && msg.audioMessage.mimetype) || 'audio/ogg');
  const junto = (typeof msg.base64 === 'string' && msg.base64) || (typeof dados.base64 === 'string' && dados.base64) || '';
  if (junto.length > 200) return { base64: junto, mime: mime };
  const evo = await send.carregaEvo();
  if (!evo.base || !evo.key || !instancia) throw new Error('WhatsApp não configurado para baixar o áudio');
  const r = await fetch(evo.base + '/chat/getBase64FromMediaMessage/' + encodeURIComponent(instancia), { method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { key: dados.key }, convertToMp4: false }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(function () { return null; });
  const b64 = j && (j.base64 || (j.data && j.data.base64));
  if (!r.ok || !b64) throw new Error('não foi possível baixar o áudio do WhatsApp (HTTP ' + r.status + ')');
  return { base64: b64, mime: String(j.mimetype || mime) };
}
async function manda(p, arquivo) {
  const fd = new FormData(), ext = /mp4|m4a|aac/.test(arquivo.mime) ? 'm4a' : (/mpeg|mp3/.test(arquivo.mime) ? 'mp3' : 'ogg');
  fd.append('file', new Blob([Buffer.from(arquivo.base64, 'base64')], { type: arquivo.mime.split(';')[0] }), 'audio.' + ext);
  fd.append('model', p.modelo); fd.append('language', 'pt'); fd.append('response_format', 'json');
  const r = await fetch(p.url, { method: 'POST', headers: { Authorization: 'Bearer ' + p.chave }, body: fd, signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(function () { return null; });
  if (!r.ok) throw new Error('serviço de transcrição: ' + ((j && j.error && (j.error.message || j.error)) || 'HTTP ' + r.status));
  return String((j && j.text) || '').trim();
}
// Devolve { ok, texto } ou { ok: false, erro }. Em caso de falha tenta UMA vez de novo, e para.
async function transcreve(dados, instancia) {
  const p = provedor();
  if (!p) return { ok: false, erro: 'A transcrição de áudio não está configurada (falta a chave TRANSCRICAO_API_KEY).', sem_chave: true };
  let arquivo;
  try { arquivo = await baixa(dados, instancia); } catch (e) { return { ok: false, erro: e.message }; }
  if (arquivo.base64.length * 0.75 > MAX_BYTES) return { ok: false, erro: 'O áudio é longo demais para transcrever.' };
  let erro = '';
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const texto = await manda(p, arquivo);
      if (texto) return { ok: true, texto: texto.slice(0, 4000), provedor: p.nome, tentativas: tentativa };
      erro = 'a transcrição veio vazia (áudio sem fala?)';
    } catch (e) { erro = e.message; }
    if (tentativa === 1) await new Promise(function (ok) { setTimeout(ok, 800); });
  }
  return { ok: false, erro: erro };
}

module.exports = { provedor, pronto, baixa, transcreve };
