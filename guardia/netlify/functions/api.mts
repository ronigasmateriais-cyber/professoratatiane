// Guardiã Maria da Penha – Serrana-SP · back-end (v4)
// Uma única Netlify Function atende todas as rotas /api/*.
// Dados guardados no Netlify Blobs (loja "guardia"), nunca públicos por URL:
// toda leitura passa por aqui e exige token.
import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import webpush from "web-push"

// PINs de teste. Podem ser trocados criando as variáveis PIN_BASE / PIN_VIATURA no Netlify.
const PIN_BASE_PADRAO = "1530"
const PIN_VIATURA_PADRAO = "1531"

const SESSAO_DIAS = 30
const MAX_BIN = 4 * 1024 * 1024
const STATUS_EQUIPE = ["recebido", "despachado", "no_local", "encerrado"]
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type Papel = { tipo: "vitima"; id: string; dados: any } | { tipo: "base" } | { tipo: "viatura"; vtr: string }

const loja = () => getStore({ name: "guardia", consistency: "strong" })

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
const erro = (msg: string, status = 400) => json({ erro: msg }, status)

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
const b64url = (s: string) => Buffer.from(s).toString("base64url")
const iguais = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
const novoToken = () => (randomUUID() + randomUUID()).replace(/-/g, "")
const pad = (n: number) => String(n).padStart(6, "0")
const limpa = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30)

async function segredo(): Promise<string> {
  const s = loja()
  const atual = await s.get("config/segredo")
  if (atual) return atual
  await s.set("config/segredo", novoToken() + novoToken(), { onlyIfNew: true })
  return (await s.get("config/segredo")) as string
}

async function assinar(dados: object): Promise<string> {
  const corpo = b64url(JSON.stringify(dados))
  const sig = createHmac("sha256", await segredo()).update(corpo).digest("base64url")
  return corpo + "." + sig
}

async function quemE(req: Request): Promise<Papel | null> {
  const h = req.headers.get("authorization") || ""
  const m = h.match(/^Bearer (.+)$/)
  if (!m) return null
  const tok = m[1]
  if (tok.startsWith("v:")) {
    const [, id, segredoV] = tok.split(":")
    if (!id || !segredoV || !UUID_RE.test(id)) return null
    const v = (await loja().get("vitima/" + id, { type: "json" })) as any
    if (!v || !iguais(v.tokenHash, sha(segredoV))) return null
    return { tipo: "vitima", id, dados: v }
  }
  if (tok.startsWith("s:")) {
    const [corpo, sig] = tok.slice(2).split(".")
    if (!corpo || !sig) return null
    const esperado = createHmac("sha256", await segredo()).update(corpo).digest("base64url")
    if (!iguais(sig, esperado)) return null
    try {
      const d = JSON.parse(Buffer.from(corpo, "base64url").toString())
      if (!d.exp || d.exp < Date.now()) return null
      if (d.p === "base") return { tipo: "base" }
      if (d.p === "viatura" && d.v) return { tipo: "viatura", vtr: d.v }
    } catch {}
  }
  return null
}

function dataUrlParaBin(d: unknown): { bin: Uint8Array; tipo: string } | null {
  if (typeof d !== "string") return null
  const m = d.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)
  if (!m) return null
  const bin = Buffer.from(m[2], "base64")
  if (!bin.length || bin.length > MAX_BIN) return null
  return { bin: new Uint8Array(bin), tipo: m[1] }
}

function dadosPublicos(v: any) {
  return { id: v.id, ...v.dados, temFotoAgressor: !!v.temFotoAgressor, temFotoVitima: !!v.temFotoVitima, criado: v.criado }
}

// ---------- Aparelhos, "em serviço / de folga" e notificações (Web Push) ----------
// Cada celular tem um identificador próprio (gerado no aparelho). Registro guardado em
// aparelho/<perfil>/<id>: { id, perfil, vtr?, vitimaId?, nome?, emServico, sub (inscrição push), t }
const PERFIS = ["base", "viatura", "vitima"] as const
type Perfil = (typeof PERFIS)[number]
type Envio = { titulo: string; corpo: string; url: string; tag: string; id?: string; tipo?: string }

let vapidPronto: boolean | null = null
function prepararVapid() {
  if (vapidPronto !== null) return vapidPronto
  const pub = Netlify.env.get("VAPID_PUBLIC_KEY")
  const priv = Netlify.env.get("VAPID_PRIVATE_KEY")
  const assunto = Netlify.env.get("VAPID_SUBJECT") || "mailto:guardia@example.com"
  if (!pub || !priv) { console.warn("VAPID não configurado: notificações desligadas"); vapidPronto = false; return false }
  webpush.setVapidDetails(assunto, pub, priv)
  vapidPronto = true
  return true
}

function subValida(sub: any) {
  return (
    sub && typeof sub.endpoint === "string" && /^https:\/\//.test(sub.endpoint) && sub.endpoint.length < 1000 &&
    sub.keys && typeof sub.keys.p256dh === "string" && typeof sub.keys.auth === "string"
  )
}

async function listarAparelhos(perfil: Perfil) {
  const s = loja()
  const { blobs } = await s.list({ prefix: `aparelho/${perfil}/` })
  const lista = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))
  return lista.filter(Boolean) as any[]
}

// Quem recebe cada aviso. Guardas de folga NUNCA recebem.
async function destinatarios(alvo: { perfil: Perfil; vtr?: string; vitimaId?: string }) {
  const todos = await listarAparelhos(alvo.perfil)
  return todos.filter((a) => {
    if (!a.sub) return false
    if (alvo.perfil === "vitima") return a.vitimaId === alvo.vitimaId
    if (a.emServico !== true) return false
    if (alvo.perfil === "viatura") return !!alvo.vtr && a.vtr === alvo.vtr
    return true
  })
}

async function enviarPara(aparelhos: any[], msg: Envio) {
  if (!aparelhos.length || !prepararVapid()) return { enviados: 0 }
  const s = loja()
  const corpo = JSON.stringify(msg)
  let enviados = 0
  await Promise.allSettled(
    aparelhos.map(async (ap) => {
      try {
        await webpush.sendNotification(ap.sub, corpo, { TTL: 12 * 3600, urgency: "high", topic: msg.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "") || undefined, timeout: 8000 })
        enviados++
      } catch (e: any) {
        const st = e && e.statusCode
        if (st === 404 || st === 410) {
          // inscrição vencida: apaga do servidor
          const chave = `aparelho/${ap.perfil}/${ap.id}`
          const atual = (await s.get(chave, { type: "json" })) as any
          if (atual && atual.sub && atual.sub.endpoint === ap.sub.endpoint) { atual.sub = null; await s.setJSON(chave, atual) }
        } else console.error("Falha ao enviar notificação", st || e)
      }
    })
  )
  return { enviados }
}

async function avisar(alvo: { perfil: Perfil; vtr?: string; vitimaId?: string }, msg: Envio) {
  try { return await enviarPara(await destinatarios(alvo), msg) } catch (e) { console.error("Erro ao avisar", e); return { enviados: 0 } }
}

// Executa sem atrasar a resposta quando o Netlify permite (waitUntil); senão espera.
async function emSegundoPlano(ctx: Context | undefined, p: Promise<unknown>) {
  if (ctx && typeof (ctx as any).waitUntil === "function") (ctx as any).waitUntil(p)
  else await p
}

async function rotuloAlerta(a: any) {
  const v = (await loja().get("vitima/" + a.vitimaId, { type: "json" })) as any
  const nome = (v && v.dados.nome) || "Vítima"
  const bairro = (v && v.dados.bairro) || ""
  return { nome, bairro, texto: nome + (bairro ? " – " + bairro : "") }
}

// Avisos de cada mudança de status de um alerta
async function avisosDoAlerta(a: any, evento: string, extra: { por?: string; vtrAnterior?: string } = {}) {
  const r = await rotuloAlerta(a)
  const id = a.id
  const tag = "alerta-" + id
  const base = (titulo: string, corpo: string) => avisar({ perfil: "base" }, { titulo, corpo, url: "/base/?alerta=" + id, tag, id, tipo: evento })
  const viatura = (vtr: string, titulo: string, corpo: string) =>
    avisar({ perfil: "viatura", vtr }, { titulo, corpo, url: "/viatura/?alerta=" + id, tag, id, tipo: evento })
  const vitima = (titulo: string, corpo: string) =>
    avisar({ perfil: "vitima", vitimaId: a.vitimaId }, { titulo, corpo, url: "/vitima/", tag: "situacao-" + id, id, tipo: evento })
  const tarefas: Promise<unknown>[] = []
  if (evento === "novo") {
    tarefas.push(base("🆘 SOS – " + r.texto, (a.origem === "sacudir" ? "Acionado ao sacudir o celular" : "Acionado pelo botão SOS") + ". Toque para abrir o alerta."))
  } else if (evento === "recebido") {
    tarefas.push(vitima("✅ A base recebeu seu alerta", "A Guarda Municipal já está vendo sua localização."))
  } else if (evento === "despachado") {
    tarefas.push(viatura(a.vtr, "🚨 OCORRÊNCIA – " + r.texto, "A base enviou " + a.vtr + ". Toque para ver o mapa e a rota."))
    if (extra.vtrAnterior && extra.vtrAnterior !== a.vtr)
      tarefas.push(viatura(extra.vtrAnterior, "↪️ Ocorrência passada para " + a.vtr, r.texto + " – você não precisa mais ir."))
    tarefas.push(vitima("🚓 Viatura a caminho", "A viatura " + a.vtr + " está indo até você."))
  } else if (evento === "no_local") {
    tarefas.push(base("📍 " + (a.vtr || "Viatura") + " chegou – " + r.texto, "A viatura registrou a chegada no local."))
    tarefas.push(vitima("📍 A viatura chegou", "A Guarda Municipal chegou ao local."))
  } else if (evento === "encerrado") {
    const por = extra.por || ""
    const corpo = "Atendimento encerrado" + (por ? " por " + por : "") + "."
    if (por !== "base") tarefas.push(base("✅ Encerrado – " + r.texto, corpo))
    if (a.vtr && por !== a.vtr) tarefas.push(viatura(a.vtr, "✅ Encerrado – " + r.texto, corpo))
    if (!por.startsWith("vítima")) tarefas.push(vitima("🟢 Atendimento encerrado", "Se precisar de novo, aperte o SOS ou ligue 153."))
  }
  await Promise.allSettled(tarefas)
}

function perfilDe(quem: Papel): Perfil { return quem.tipo }

async function salvarAparelho(req: Request, quem: Papel | null) {
  if (!quem) return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const id = String(b.aparelho || "")
  if (!UUID_RE.test(id)) return erro("Aparelho inválido.")
  const perfil = perfilDe(quem)
  const s = loja()
  const chave = `aparelho/${perfil}/${id}`
  const atual = ((await s.get(chave, { type: "json" })) as any) || { id, perfil, emServico: perfil === "vitima", sub: null, criado: Date.now() }
  if (quem.tipo === "viatura") atual.vtr = quem.vtr
  if (quem.tipo === "vitima") atual.vitimaId = quem.id
  if ("sub" in b) {
    if (b.sub === null) atual.sub = null
    else if (subValida(b.sub)) atual.sub = { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }
    else return erro("Inscrição de notificação inválida.")
  }
  if (typeof b.emServico === "boolean" && perfil !== "vitima") atual.emServico = b.emServico
  if (typeof b.nome === "string") atual.nome = limpa(b.nome, 60)
  atual.t = Date.now()
  await s.setJSON(chave, atual)
  // a viatura de folga sai da lista da base
  if (quem.tipo === "viatura" && typeof b.emServico === "boolean") {
    const kv = "vtr/" + slug(quem.vtr)
    const v = ((await s.get(kv, { type: "json" })) as any) || { nome: quem.vtr }
    v.emServico = atual.emServico
    v.guarda = atual.nome || v.guarda || ""
    v.t = Date.now()
    if (!atual.emServico) { delete v.lat; delete v.lng; delete v.acc }
    await s.setJSON(kv, v)
  }
  return json({ ok: true, aparelho: { emServico: atual.emServico, nome: atual.nome || "", temPush: !!atual.sub, vtr: atual.vtr || "" } })
}

async function testarPush(req: Request, quem: Papel | null) {
  if (!quem) return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const id = String(b.aparelho || "")
  if (!UUID_RE.test(id)) return erro("Aparelho inválido.")
  const ap = (await loja().get(`aparelho/${perfilDe(quem)}/${id}`, { type: "json" })) as any
  if (!ap || !ap.sub) return erro("Este aparelho ainda não ativou as notificações.")
  if (!prepararVapid()) return erro("Notificações ainda não configuradas no servidor.", 503)
  const url = quem.tipo === "base" ? "/base/" : quem.tipo === "viatura" ? "/viatura/" : "/vitima/"
  const r = await enviarPara([ap], { titulo: "🔔 Teste da Guardiã", corpo: "As notificações estão funcionando neste celular.", url, tag: "teste-" + id, tipo: "teste" })
  return r.enviados ? json({ ok: true }) : erro("O serviço de notificação não aceitou. Ative de novo as notificações.", 502)
}

async function equipeEmServico() {
  const [b, v] = await Promise.all([listarAparelhos("base"), listarAparelhos("viatura")])
  return [...b, ...v]
    .filter((a) => a.emServico === true && Date.now() - (a.t || 0) < 24 * 3600000)
    .map((a) => ({ perfil: a.perfil, nome: a.nome || "", vtr: a.vtr || "", temPush: !!a.sub, t: a.t }))
    .sort((x, y) => (x.perfil + x.vtr + x.nome).localeCompare(y.perfil + y.vtr + y.nome))
}

// ---------- Acesso da equipe (PIN) ----------
async function acesso(req: Request, ctx: Context) {
  const b = await req.json().catch(() => ({}))
  const s = loja()
  const ip = ctx.ip || "desconhecido"
  const chaveT = "tentativa/" + sha(ip).slice(0, 32)
  const t = ((await s.get(chaveT, { type: "json" })) as any) || { n: 0, desde: Date.now() }
  if (Date.now() - t.desde > 10 * 60 * 1000) { t.n = 0; t.desde = Date.now() }
  if (t.n >= 10) return erro("Muitas tentativas. Aguarde 10 minutos.", 429)
  const papel = b.papel === "viatura" ? "viatura" : "base"
  const pinCerto =
    papel === "base"
      ? Netlify.env.get("PIN_BASE") || PIN_BASE_PADRAO
      : Netlify.env.get("PIN_VIATURA") || PIN_VIATURA_PADRAO
  if (!iguais(String(b.pin || ""), pinCerto)) {
    t.n++
    await s.setJSON(chaveT, t)
    return erro("PIN incorreto.", 401)
  }
  await s.delete(chaveT)
  const vtr = papel === "viatura" ? limpa(b.vtr, 30).toUpperCase() : ""
  if (papel === "viatura" && !vtr) return erro("Informe a identificação da viatura (ex.: VTR 01).")
  const exp = Date.now() + SESSAO_DIAS * 86400000
  const token = "s:" + (await assinar({ p: papel, v: vtr || undefined, exp, n: randomUUID() }))
  return json({ token, papel, vtr, exp })
}

// ---------- Vítima ----------
async function salvarVitima(req: Request, quem: Papel | null) {
  const b = await req.json().catch(() => null)
  if (!b) return erro("Dados inválidos.")
  const s = loja()
  const dados = {
    nome: limpa(b.nome, 120),
    telefone: limpa(b.telefone, 30),
    endereco: limpa(b.endereco, 200),
    bairro: limpa(b.bairro, 80),
    medida: limpa(b.medida, 60),
    agressorNome: limpa(b.agressorNome, 120),
  }
  if (!dados.nome || !dados.telefone) return erro("Nome e telefone são obrigatórios.")
  let id: string
  let tokenRet: string | undefined
  let reg: any
  if (quem && quem.tipo === "vitima") {
    id = quem.id
    reg = quem.dados
    reg.dados = dados
    reg.atualizado = Date.now()
  } else {
    id = randomUUID()
    tokenRet = novoToken()
    reg = { id, tokenHash: sha(tokenRet), dados, criado: Date.now(), atualizado: Date.now() }
  }
  for (const tipo of ["agressor", "vitima"] as const) {
    const campo = tipo === "agressor" ? "fotoAgressor" : "fotoVitima"
    const flag = tipo === "agressor" ? "temFotoAgressor" : "temFotoVitima"
    if (b[campo] === null) {
      await s.delete(`foto/${id}/${tipo}`)
      reg[flag] = false
    } else if (b[campo]) {
      const f = dataUrlParaBin(b[campo])
      if (!f) return erro("Foto inválida ou grande demais.")
      await s.set(`foto/${id}/${tipo}`, new Blob([f.bin]), { metadata: { tipo: f.tipo } })
      reg[flag] = true
    }
  }
  await s.setJSON("vitima/" + id, reg)
  return json({ id, token: tokenRet ? `v:${id}:${tokenRet}` : undefined, vitima: dadosPublicos(reg) })
}

async function alertaDaVitima(quem: Papel | null, aid: string) {
  if (!quem || quem.tipo !== "vitima" || !UUID_RE.test(aid)) return null
  const a = (await loja().get("alerta/" + aid, { type: "json" })) as any
  if (!a || a.vitimaId !== quem.id) return null
  return a
}

async function criarAlerta(req: Request, quem: Papel | null, ctx?: Context) {
  if (!quem || quem.tipo !== "vitima") return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const aid = String(b.id || "")
  if (!UUID_RE.test(aid)) return erro("Identificador inválido.")
  const s = loja()
  const existe = (await s.get("alerta/" + aid, { type: "json" })) as any
  if (existe) {
    if (existe.vitimaId !== quem.id) return erro("Não autorizado.", 403)
    return json({ ok: true, alerta: existe })
  }
  const agora = Date.now()
  const a = {
    id: aid,
    vitimaId: quem.id,
    criado: num(b.inicio) && Math.abs(num(b.inicio)! - agora) < 86400000 ? num(b.inicio) : agora,
    recebidoServidor: agora,
    origem: b.origem === "sacudir" ? "sacudir" : "botao",
    status: "novo",
    vtr: "",
    historico: [{ t: agora, status: "novo", por: "vítima" }],
  }
  const r = await s.setJSON("alerta/" + aid, a, { onlyIfNew: true })
  await s.set("ativo/" + aid, String(agora))
  if (!r || (r as any).modified !== false) await emSegundoPlano(ctx, avisosDoAlerta(a, "novo"))
  return json({ ok: true, alerta: a })
}

async function receberPosicao(req: Request, quem: Papel | null, aid: string) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  const b = await req.json().catch(() => ({}))
  const lista = Array.isArray(b.pontos) ? b.pontos : [b]
  const pontos = lista
    .map((p: any) => ({ lat: num(p.lat), lng: num(p.lng), acc: num(p.acc), t: num(p.t) || Date.now() }))
    .filter((p: any) => p.lat !== null && p.lng !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)
    .slice(0, 500)
  if (!pontos.length) return erro("Posição inválida.")
  const s = loja()
  const trilha = ((await s.get("trilha/" + aid, { type: "json" })) as any[]) || []
  for (const p of pontos) trilha.push({ ...p, r: Date.now() })
  trilha.sort((x, y) => x.t - y.t)
  if (trilha.length > 20000) trilha.splice(0, trilha.length - 20000)
  await s.setJSON("trilha/" + aid, trilha)
  const ultima = trilha[trilha.length - 1]
  await s.setJSON("ultima/" + aid, { ...ultima, n: trilha.length })
  return json({ ok: true, status: a.status, vtr: a.vtr })
}

async function receberAudio(req: Request, quem: Papel | null, aid: string, url: URL) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  const seq = Number(url.searchParams.get("seq"))
  const t = Number(url.searchParams.get("t")) || Date.now()
  const dur = Math.max(0, Math.min(600, Number(url.searchParams.get("dur")) || 0))
  if (!Number.isInteger(seq) || seq < 0 || seq > 999999) return erro("Sequência inválida.")
  const tipo = (req.headers.get("content-type") || "audio/mp4").split(";")[0]
  if (!/^audio\/(mp4|webm|ogg|mpeg|aac|x-m4a|wav)$/.test(tipo)) return erro("Formato de áudio não aceito.")
  const buf = await req.arrayBuffer()
  if (!buf.byteLength || buf.byteLength > MAX_BIN) return erro("Áudio vazio ou grande demais.")
  await loja().set(`audio/${aid}/${pad(seq)}-${t}-${dur}`, buf, { metadata: { tipo } })
  return json({ ok: true })
}

async function situacaoVitima(quem: Papel | null, aid: string) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  return json({ status: a.status, vtr: a.vtr, historico: a.historico })
}

async function cancelarPelaVitima(quem: Papel | null, aid: string, ctx?: Context) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  if (a.status !== "encerrado") {
    a.status = "encerrado"
    a.encerrado = Date.now()
    a.historico.push({ t: Date.now(), status: "encerrado", por: "vítima (cancelou)" })
    await loja().setJSON("alerta/" + aid, a)
    await loja().delete("ativo/" + aid)
    await emSegundoPlano(ctx, avisosDoAlerta(a, "encerrado", { por: "vítima (cancelou)" }))
  }
  return json({ ok: true, status: a.status })
}

// ---------- Equipe (base e viatura) ----------
async function listarViaturas() {
  const s = loja()
  const { blobs } = await s.list({ prefix: "vtr/" })
  const lista = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))
  return (lista.filter(Boolean) as any[])
    .filter((v) => Date.now() - v.t < 12 * 3600000)
    .map((v) => ({ ...v, emServico: v.emServico !== false }))
    .sort((x, y) => Number(y.emServico) - Number(x.emServico) || x.nome.localeCompare(y.nome))
}

async function alertasAtivos() {
  const s = loja()
  const { blobs } = await s.list({ prefix: "ativo/" })
  const itens = await Promise.all(
    blobs.map(async (b) => {
      const aid = b.key.slice(6)
      const [a, ultima] = await Promise.all([
        s.get("alerta/" + aid, { type: "json" }) as Promise<any>,
        s.get("ultima/" + aid, { type: "json" }) as Promise<any>,
      ])
      if (!a) return null
      const v = (await s.get("vitima/" + a.vitimaId, { type: "json" })) as any
      return { ...a, ultima, vitima: v ? { nome: v.dados.nome, bairro: v.dados.bairro, telefone: v.dados.telefone } : null }
    })
  )
  return (itens.filter(Boolean) as any[]).sort((x, y) => y.criado - x.criado)
}

async function painelBase(quem: Papel | null) {
  if (!quem || quem.tipo !== "base") return erro("Não autorizado.", 401)
  const [alertas, viaturas, equipe] = await Promise.all([alertasAtivos(), listarViaturas(), equipeEmServico()])
  return json({ agora: Date.now(), alertas, viaturas, equipe })
}

async function painelViatura(quem: Papel | null) {
  if (!quem || quem.tipo !== "viatura") return erro("Não autorizado.", 401)
  const alertas = (await alertasAtivos()).filter((a) => a.vtr === quem.vtr && a.status !== "encerrado")
  return json({ agora: Date.now(), vtr: quem.vtr, alertas })
}

async function podeVerAlerta(quem: Papel | null, aid: string) {
  if (!quem || !UUID_RE.test(aid)) return null
  const a = (await loja().get("alerta/" + aid, { type: "json" })) as any
  if (!a) return null
  if (quem.tipo === "base") return a
  if (quem.tipo === "viatura" && a.vtr === quem.vtr) return a
  return null
}

async function detalheAlerta(quem: Papel | null, aid: string, url: URL) {
  const a = await podeVerAlerta(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  const s = loja()
  const desde = Math.max(0, Number(url.searchParams.get("desde")) || 0)
  const [v, trilha, aud, viaturas] = await Promise.all([
    s.get("vitima/" + a.vitimaId, { type: "json" }) as Promise<any>,
    s.get("trilha/" + aid, { type: "json" }) as Promise<any[]>,
    s.list({ prefix: `audio/${aid}/` }),
    listarViaturas(),
  ])
  const t = trilha || []
  const audios = aud.blobs
    .map((b) => {
      const nome = b.key.split("/").pop() as string
      const [seq, tt, dur] = nome.split("-").map(Number)
      return { nome, seq, t: tt, dur }
    })
    .sort((x, y) => x.seq - y.seq)
  return json({
    agora: Date.now(),
    alerta: a,
    vitima: v ? dadosPublicos(v) : null,
    trilha: t.slice(desde),
    total: t.length,
    audios,
    viaturas,
  })
}

async function mudarStatus(req: Request, quem: Papel | null, aid: string, ctx?: Context) {
  const a = await podeVerAlerta(quem, aid)
  if (!a || !quem) return erro("Não autorizado.", 403)
  const b = await req.json().catch(() => ({}))
  const status = String(b.status || "")
  if (!STATUS_EQUIPE.includes(status)) return erro("Status inválido.")
  if (a.status === "encerrado") return json({ ok: true, alerta: a })
  const por = quem.tipo === "base" ? "base" : (quem as any).vtr
  let vtrAnterior = ""
  if (status === "despachado") {
    if (quem.tipo !== "base") return erro("Só a base envia viatura.", 403)
    const vtr = limpa(b.vtr, 30).toUpperCase()
    if (!vtr) return erro("Escolha a viatura.")
    const reg = (await loja().get("vtr/" + slug(vtr), { type: "json" })) as any
    if (reg && reg.emServico === false) return erro(vtr + " está DE FOLGA. Escolha uma viatura em serviço.", 409)
    vtrAnterior = a.vtr
    a.vtr = vtr
  }
  if (status === "recebido" && a.status !== "novo") return json({ ok: true, alerta: a })
  a.status = status
  a.historico.push({ t: Date.now(), status, por, vtr: status === "despachado" ? a.vtr : undefined })
  if (status === "encerrado") a.encerrado = Date.now()
  const s = loja()
  await s.setJSON("alerta/" + aid, a)
  if (status === "encerrado") await s.delete("ativo/" + aid)
  await emSegundoPlano(ctx, avisosDoAlerta(a, status, { por, vtrAnterior }))
  return json({ ok: true, alerta: a })
}

async function posicaoViatura(req: Request, quem: Papel | null) {
  if (!quem || quem.tipo !== "viatura") return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const lat = num(b.lat)
  const lng = num(b.lng)
  if (lat === null || lng === null) return erro("Posição inválida.")
  const s = loja()
  const kv = "vtr/" + slug(quem.vtr)
  const atual = ((await s.get(kv, { type: "json" })) as any) || {}
  // viatura de folga não envia posição
  if (atual.emServico === false) return json({ ok: true, deFolga: true })
  await s.setJSON(kv, { ...atual, nome: quem.vtr, lat, lng, acc: num(b.acc), t: Date.now(), emServico: true })
  return json({ ok: true })
}

async function servirFoto(quem: Papel | null, vid: string, tipo: string) {
  if (!quem || !UUID_RE.test(vid) || !["agressor", "vitima"].includes(tipo)) return erro("Não autorizado.", 403)
  if (quem.tipo === "vitima" && quem.id !== vid) return erro("Não autorizado.", 403)
  if (quem.tipo === "viatura") {
    // a viatura só vê fotos de vítimas cujo alerta foi enviado para ela
    const ativos = await alertasAtivos()
    if (!ativos.some((a) => a.vitimaId === vid && a.vtr === quem.vtr)) return erro("Não autorizado.", 403)
  }
  const r = await loja().getWithMetadata(`foto/${vid}/${tipo}`, { type: "arrayBuffer" })
  if (r === null) return erro("Sem foto.", 404)
  return new Response(r.data as ArrayBuffer, {
    headers: { "content-type": String((r.metadata as any)?.tipo || "image/jpeg"), "cache-control": "private, no-store" },
  })
}

async function servirAudio(quem: Papel | null, aid: string, nome: string) {
  const a = await podeVerAlerta(quem, aid)
  if (!a || !/^\d{6}-\d+-\d+$/.test(nome)) return erro("Não autorizado.", 403)
  const r = await loja().getWithMetadata(`audio/${aid}/${nome}`, { type: "arrayBuffer" })
  if (r === null) return erro("Áudio não encontrado.", 404)
  return new Response(r.data as ArrayBuffer, {
    headers: { "content-type": String((r.metadata as any)?.tipo || "audio/mp4"), "cache-control": "private, no-store" },
  })
}

// ---------- Roteador ----------
export default async (req: Request, context: Context) => {
  const url = new URL(req.url)
  const partes = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean)
  const M = req.method
  try {
    if (partes[0] === "acesso" && M === "POST") return await acesso(req, context)
    if (partes[0] === "saude") return json({ ok: true, versao: 4 })
    if (partes[0] === "push" && partes[1] === "chave" && M === "GET") return json({ chave: Netlify.env.get("VAPID_PUBLIC_KEY") || "" })
    const quem = await quemE(req)
    if (partes[0] === "vitima" && partes.length === 1) {
      if (M === "POST") return await salvarVitima(req, quem)
      if (M === "GET") return quem && quem.tipo === "vitima" ? json({ vitima: dadosPublicos(quem.dados) }) : erro("Não autorizado.", 401)
    }
    if (partes[0] === "alerta") {
      const aid = partes[1] || ""
      if (partes.length === 1 && M === "POST") return await criarAlerta(req, quem, context)
      if (partes.length === 2 && M === "GET") return await detalheAlerta(quem, aid, url)
      if (partes[2] === "posicao" && M === "POST") return await receberPosicao(req, quem, aid)
      if (partes[2] === "audio" && partes.length === 3 && M === "POST") return await receberAudio(req, quem, aid, url)
      if (partes[2] === "audio" && partes.length === 4 && M === "GET") return await servirAudio(quem, aid, partes[3])
      if (partes[2] === "situacao" && M === "GET") return await situacaoVitima(quem, aid)
      if (partes[2] === "cancelar" && M === "POST") return await cancelarPelaVitima(quem, aid, context)
      if (partes[2] === "status" && M === "POST") return await mudarStatus(req, quem, aid, context)
    }
    if (partes[0] === "aparelho" && M === "POST") return await salvarAparelho(req, quem)
    if (partes[0] === "push" && partes[1] === "teste" && M === "POST") return await testarPush(req, quem)
    if (partes[0] === "painel" && M === "GET") return await painelBase(quem)
    if (partes[0] === "viatura" && partes[1] === "painel" && M === "GET") return await painelViatura(quem)
    if (partes[0] === "viatura" && partes[1] === "posicao" && M === "POST") return await posicaoViatura(req, quem)
    if (partes[0] === "foto" && M === "GET") return await servirFoto(quem, partes[1] || "", partes[2] || "")
    return erro("Rota não encontrada.", 404)
  } catch (e) {
    console.error("Erro na API", e)
    return erro("Erro interno. Tente de novo.", 500)
  }
}

export const config: Config = {
  path: "/api/*",
}
