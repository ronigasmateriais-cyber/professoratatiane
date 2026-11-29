// Guardiã Maria da Penha – Serrana-SP · back-end (v5)
// Uma única Netlify Function atende todas as rotas /api/*.
// Dados guardados no Netlify Blobs (loja "guardia"), nunca públicos por URL:
// toda leitura passa por aqui e exige token.
//
// v5: login individual dos guardas (matrícula + senha com hash scrypt), painel do
// administrador, aprovação das vítimas, LGPD (termo, apagar meus dados, apagamento
// automático, auditoria), alerta de teste e rota /api/saude.
import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto"
import webpush from "web-push"

const VERSAO = 5
const SESSAO_DIAS = 14
const SESSAO_ADMIN_HORAS = 12
const MAX_BIN = 4 * 1024 * 1024
const STATUS_EQUIPE = ["recebido", "despachado", "no_local", "encerrado"]
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SITUACOES = ["pendente", "aprovada", "recusada", "desativada"]

// Prazos de guarda (dias). Podem ser trocados por variáveis no Netlify.
const diasCfg = (nome: string, padrao: number) => {
  const n = Number(Netlify.env.get(nome))
  return Number.isFinite(n) && n > 0 ? n : padrao
}
const RETENCAO_DIAS = () => diasCfg("RETENCAO_DIAS", 90) // áudio e trajeto de ocorrências encerradas
const RETENCAO_TESTE_DIAS = () => diasCfg("RETENCAO_TESTE_DIAS", 7) // alertas de teste
const RETENCAO_RECUSADA_DIAS = () => diasCfg("RETENCAO_RECUSADA_DIAS", 30) // cadastros recusados
const RETENCAO_DESATIVADA_DIAS = () => diasCfg("RETENCAO_DESATIVADA_DIAS", 180) // cadastros desativados
const RETENCAO_AUDITORIA_DIAS = () => diasCfg("RETENCAO_AUDITORIA_DIAS", 1825) // registro de auditoria (5 anos)

type Quem =
  | { tipo: "vitima"; id: string; dados: any }
  | { tipo: "base"; m: string; nome: string; trocar: boolean }
  | { tipo: "viatura"; m: string; nome: string; vtr: string; trocar: boolean }
  | { tipo: "admin" }

const loja = () => getStore({ name: "guardia", consistency: "strong" })

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
const erro = (msg: string, status = 400, extra: object = {}) => json({ erro: msg, ...extra }, status)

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
const normMatricula = (v: unknown) => limpa(v, 30).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20)
const DIA = 86400000

// ---------- Senhas (scrypt com salt) ----------
const scryptP = (senha: string, salt: Buffer) =>
  new Promise<Buffer>((ok, falha) => scrypt(senha.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? falha(e) : ok(k))))
async function hashSenha(senha: string) {
  const salt = randomBytes(16)
  const k = await scryptP(senha, salt)
  return { alg: "scrypt-16384-8-1", salt: salt.toString("base64"), hash: k.toString("base64") }
}
async function confereSenha(senha: string, h: any) {
  if (!h || !h.salt || !h.hash) return false
  const k = await scryptP(senha, Buffer.from(h.salt, "base64"))
  const esperado = Buffer.from(h.hash, "base64")
  return k.length === esperado.length && timingSafeEqual(k, esperado)
}
const senhaInicial = () => String(randomInt(0, 1000000)).padStart(6, "0")

// ---------- Tokens assinados ----------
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
const marcaAdmin = (senha: string) => sha("admin:" + senha).slice(0, 16)

async function quemE(req: Request): Promise<Quem | null> {
  const h = req.headers.get("authorization") || ""
  const m = h.match(/^Bearer (.+)$/)
  if (!m) return null
  const tok = m[1]
  if (tok.startsWith("v:")) {
    const [, id, segredoV] = tok.split(":")
    if (!id || !segredoV || !UUID_RE.test(id)) return null
    const v = (await loja().get("vitima/" + id, { type: "json" })) as any
    if (!v || !v.tokenHash || !iguais(v.tokenHash, sha(segredoV))) return null
    return { tipo: "vitima", id, dados: v }
  }
  if (tok.startsWith("s:")) {
    const [corpo, sig] = tok.slice(2).split(".")
    if (!corpo || !sig) return null
    const esperado = createHmac("sha256", await segredo()).update(corpo).digest("base64url")
    if (!iguais(sig, esperado)) return null
    let d: any
    try { d = JSON.parse(Buffer.from(corpo, "base64url").toString()) } catch { return null }
    if (!d.exp || d.exp < Date.now()) return null
    if (d.p === "admin") {
      const senha = Netlify.env.get("ADMIN_SENHA") || ""
      if (!senha || d.h !== marcaAdmin(senha)) return null // senha do admin trocada: sessões antigas caem
      return { tipo: "admin" }
    }
    // Guardas: sem matrícula = token antigo do PIN fixo -> não vale mais
    if (!d.m) return null
    const g = (await loja().get("guarda/" + d.m, { type: "json" })) as any
    if (!g || !g.ativo || g.ver !== d.ver || g.perfil !== d.p) return null // desativado ou senha resetada: cai na hora
    const trocar = !!g.trocarSenha
    if (d.p === "base") return { tipo: "base", m: g.matricula, nome: g.nome, trocar }
    if (d.p === "viatura" && d.v) return { tipo: "viatura", m: g.matricula, nome: g.nome, vtr: d.v, trocar }
  }
  return null
}
const ehEquipe = (q: Quem | null): q is Extract<Quem, { tipo: "base" | "viatura" }> => !!q && (q.tipo === "base" || q.tipo === "viatura") && !q.trocar
const ehBase = (q: Quem | null) => ehEquipe(q) && q.tipo === "base"
const ehBaseOuAdmin = (q: Quem | null) => ehBase(q) || (!!q && q.tipo === "admin")

// ---------- Limite contra tentativas ----------
async function limite(chave: string, max: number, janelaMs: number) {
  const s = loja()
  const k = "tentativa/" + sha(chave).slice(0, 32)
  const t = ((await s.get(k, { type: "json" })) as any) || { n: 0, desde: Date.now() }
  if (Date.now() - t.desde > janelaMs) { t.n = 0; t.desde = Date.now() }
  return {
    bloqueado: t.n >= max,
    async falhou() { t.n++; await s.setJSON(k, t) },
    async limpar() { await s.delete(k) },
  }
}

// ---------- Auditoria ----------
function descreve(q: Quem | null) {
  if (!q) return { tipo: "sistema" }
  if (q.tipo === "admin") return { tipo: "admin", nome: "Administrador" }
  if (q.tipo === "vitima") return { tipo: "vitima", id: q.id }
  return { tipo: q.tipo, matricula: q.m, nome: q.nome, vtr: q.tipo === "viatura" ? q.vtr : undefined }
}
async function auditar(q: Quem | null, acao: string, detalhe: Record<string, unknown> = {}) {
  try {
    const t = Date.now()
    await loja().setJSON(`auditoria/${String(t).padStart(15, "0")}-${randomBytes(3).toString("hex")}`, { t, quem: descreve(q), acao, ...detalhe })
  } catch (e) { console.error("Falha na auditoria", e) }
}
// Registra só uma vez por janela (ex.: o painel da ocorrência atualiza a cada 2 s)
const vistosMem = new Map<string, number>()
async function auditarUmaVez(chave: string, minutos: number, q: Quem | null, acao: string, detalhe: Record<string, unknown> = {}) {
  const agora = Date.now()
  const janela = minutos * 60000
  if (agora - (vistosMem.get(chave) || 0) < janela) return
  const s = loja()
  const k = "auditvisto/" + sha(chave).slice(0, 40)
  const ult = Number(await s.get(k)) || 0
  vistosMem.set(chave, agora)
  if (agora - ult < janela) return
  await s.set(k, String(agora))
  await auditar(q, acao, detalhe)
}

function dataUrlParaBin(d: unknown): { bin: Uint8Array; tipo: string } | null {
  if (typeof d !== "string") return null
  const m = d.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)
  if (!m) return null
  const bin = Buffer.from(m[2], "base64")
  if (!bin.length || bin.length > MAX_BIN) return null
  return { bin: new Uint8Array(bin), tipo: m[1] }
}

const situacaoDe = (v: any) => (v && SITUACOES.includes(v.situacao) ? v.situacao : "pendente")

function dadosPublicos(v: any) {
  return {
    id: v.id, ...v.dados, contatos: v.dados.contatos || [],
    temFotoAgressor: !!v.temFotoAgressor, temFotoVitima: !!v.temFotoVitima, criado: v.criado,
    situacao: situacaoDe(v), motivo: v.motivo || "", consentimento: v.consentimento || null,
    aprovadoEm: v.aprovadoEm || null, aprovadoPor: v.aprovadoPor || null,
  }
}

// ---------- Aparelhos, "em serviço / de folga" e notificações (Web Push) ----------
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
    if (a.teste) tarefas.push(base("🧪 TESTE – " + r.texto, "A vítima está testando o aplicativo. Não envie viatura. Toque para confirmar o teste."))
    else if (a.naoAprovado) tarefas.push(base("⚠️ SOS de cadastro NÃO APROVADO – " + r.texto, "Cadastro ainda sem aprovação. Pode ser uma emergência real: abra e confira agora."))
    else tarefas.push(base("🆘 SOS – " + r.texto, (a.origem === "sacudir" ? "Acionado ao sacudir o celular" : "Acionado pelo botão SOS") + ". Toque para abrir o alerta."))
  } else if (evento === "recebido") {
    if (a.teste) tarefas.push(vitima("✅ Seu teste chegou à base", "O aplicativo está funcionando. A Guarda Municipal viu o seu teste."))
    else tarefas.push(vitima("✅ A base recebeu seu alerta", "A Guarda Municipal já está vendo sua localização."))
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
    if (a.teste) {
      if (por === "base") tarefas.push(vitima("✅ Teste conferido pela base", "Seu aplicativo está funcionando."))
    } else {
      const corpo = "Atendimento encerrado" + (por ? " por " + por : "") + "."
      if (por !== "base") tarefas.push(base("✅ Encerrado – " + r.texto, corpo))
      if (a.vtr && por !== a.vtr) tarefas.push(viatura(a.vtr, "✅ Encerrado – " + r.texto, corpo))
      if (!por.startsWith("vítima")) tarefas.push(vitima("🟢 Atendimento encerrado", "Se precisar de novo, aperte o SOS ou ligue 153."))
    }
  }
  await Promise.allSettled(tarefas)
}

async function salvarAparelho(req: Request, quem: Quem | null) {
  if (!quem || quem.tipo === "admin" || (quem.tipo !== "vitima" && quem.trocar)) return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const id = String(b.aparelho || "")
  if (!UUID_RE.test(id)) return erro("Aparelho inválido.")
  const perfil: Perfil = quem.tipo
  const s = loja()
  const chave = `aparelho/${perfil}/${id}`
  const atual = ((await s.get(chave, { type: "json" })) as any) || { id, perfil, emServico: perfil === "vitima", sub: null, criado: Date.now() }
  if (quem.tipo === "viatura") atual.vtr = quem.vtr
  if (quem.tipo === "vitima") atual.vitimaId = quem.id
  if (quem.tipo === "base" || quem.tipo === "viatura") { atual.nome = quem.nome; atual.matricula = quem.m }
  if ("sub" in b) {
    if (b.sub === null) atual.sub = null
    else if (subValida(b.sub)) atual.sub = { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }
    else return erro("Inscrição de notificação inválida.")
  }
  const mudouServico = typeof b.emServico === "boolean" && perfil !== "vitima" && b.emServico !== atual.emServico
  if (typeof b.emServico === "boolean" && perfil !== "vitima") atual.emServico = b.emServico
  atual.t = Date.now()
  await s.setJSON(chave, atual)
  if (mudouServico) await auditar(quem, atual.emServico ? "entrou em serviço" : "ficou de folga")
  if (quem.tipo === "viatura" && typeof b.emServico === "boolean") {
    const kv = "vtr/" + slug(quem.vtr)
    const v = ((await s.get(kv, { type: "json" })) as any) || { nome: quem.vtr }
    v.emServico = atual.emServico
    v.guarda = quem.nome
    v.t = Date.now()
    if (!atual.emServico) { delete v.lat; delete v.lng; delete v.acc }
    await s.setJSON(kv, v)
  }
  return json({ ok: true, aparelho: { emServico: atual.emServico, nome: atual.nome || "", temPush: !!atual.sub, vtr: atual.vtr || "" } })
}

async function testarPush(req: Request, quem: Quem | null) {
  if (!quem || quem.tipo === "admin") return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const id = String(b.aparelho || "")
  if (!UUID_RE.test(id)) return erro("Aparelho inválido.")
  const ap = (await loja().get(`aparelho/${quem.tipo}/${id}`, { type: "json" })) as any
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
    .map((a) => ({ perfil: a.perfil, nome: a.nome || "", matricula: a.matricula || "", vtr: a.vtr || "", temPush: !!a.sub, t: a.t }))
    .sort((x, y) => (x.perfil + x.vtr + x.nome).localeCompare(y.perfil + y.vtr + y.nome))
}

// ---------- Administrador ----------
async function entrarAdmin(req: Request, ctx: Context) {
  const senhaCerta = Netlify.env.get("ADMIN_SENHA") || ""
  if (!senhaCerta) return erro("A senha do administrador ainda não foi configurada no Netlify (variável ADMIN_SENHA).", 503)
  const lim = await limite("admin:" + (ctx.ip || "?"), 5, 15 * 60000)
  if (lim.bloqueado) return erro("Muitas tentativas erradas. Aguarde 15 minutos.", 429)
  const b = await req.json().catch(() => ({}))
  const senha = typeof b.senha === "string" ? b.senha : ""
  if (!iguais(sha(senha), sha(senhaCerta))) {
    await lim.falhou()
    await auditar(null, "tentativa errada de entrar como administrador")
    return erro("Senha incorreta.", 401)
  }
  await lim.limpar()
  const exp = Date.now() + SESSAO_ADMIN_HORAS * 3600000
  const token = "s:" + (await assinar({ p: "admin", h: marcaAdmin(senhaCerta), exp, n: randomUUID() }))
  await auditar({ tipo: "admin" }, "administrador entrou")
  return json({ token, exp })
}

function guardaPublico(g: any) {
  return {
    matricula: g.matricula, nome: g.nome, perfil: g.perfil, ativo: !!g.ativo, trocarSenha: !!g.trocarSenha,
    criado: g.criado, ultimoAcesso: g.ultimoAcesso || null, desativadoEm: g.desativadoEm || null,
  }
}

async function listarGuardas() {
  const s = loja()
  const { blobs } = await s.list({ prefix: "guarda/" })
  const lista = (await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean) as any[]
  return lista.map(guardaPublico).sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome))
}

async function criarGuarda(req: Request, quem: Quem) {
  const b = await req.json().catch(() => ({}))
  const nome = limpa(b.nome, 80)
  const matricula = normMatricula(b.matricula)
  const perfil = b.perfil === "viatura" ? "viatura" : b.perfil === "base" ? "base" : ""
  if (!nome) return erro("Informe o nome do guarda.")
  if (matricula.length < 2) return erro("Informe a matrícula (só letras e números).")
  if (!perfil) return erro("Escolha o perfil: base ou viatura.")
  const senha = senhaInicial()
  const g = { matricula, nome, perfil, ativo: true, trocarSenha: true, ver: 1, senha: await hashSenha(senha), criado: Date.now() }
  const r = await loja().setJSON("guarda/" + matricula, g, { onlyIfNew: true })
  if (r && (r as any).modified === false) return erro("Já existe um guarda com a matrícula " + matricula + ".", 409)
  await auditar(quem, "cadastrou guarda", { alvo: matricula, nomeAlvo: nome, perfil })
  return json({ ok: true, guarda: guardaPublico(g), senhaInicial: senha })
}

async function acaoGuarda(req: Request, quem: Quem, matricula: string, acao: string) {
  const s = loja()
  const m = normMatricula(matricula)
  const g = (await s.get("guarda/" + m, { type: "json" })) as any
  if (!g) return erro("Guarda não encontrado.", 404)
  let senha: string | undefined
  if (acao === "desativar") { g.ativo = false; g.desativadoEm = Date.now(); g.ver++ }
  else if (acao === "ativar") { g.ativo = true; g.desativadoEm = null; g.ver++ }
  else if (acao === "resetar") { senha = senhaInicial(); g.senha = await hashSenha(senha); g.trocarSenha = true; g.ver++ }
  else return erro("Ação inválida.")
  await s.setJSON("guarda/" + m, g)
  if (acao === "desativar") {
    // tira os celulares dele da lista de quem recebe notificação
    for (const perfil of ["base", "viatura"] as const) {
      for (const ap of await listarAparelhos(perfil)) {
        if (ap.matricula === m) { ap.emServico = false; ap.sub = null; await s.setJSON(`aparelho/${perfil}/${ap.id}`, ap) }
      }
    }
  }
  await auditar(quem, { desativar: "desativou guarda", ativar: "reativou guarda", resetar: "gerou nova senha para guarda" }[acao]!, { alvo: m, nomeAlvo: g.nome })
  return json({ ok: true, guarda: guardaPublico(g), senhaInicial: senha })
}

async function listarAuditoria(url: URL) {
  const s = loja()
  const limiteN = Math.min(1000, Math.max(1, Number(url.searchParams.get("limite")) || 300))
  const { blobs } = await s.list({ prefix: "auditoria/" })
  const chaves = blobs.map((b) => b.key).sort().reverse().slice(0, limiteN)
  const itens = (await Promise.all(chaves.map((k) => s.get(k, { type: "json" })))).filter(Boolean)
  return json({ itens, total: blobs.length })
}

async function listarOcorrencias() {
  const s = loja()
  const { blobs } = await s.list({ prefix: "alerta/" })
  const lista = (await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean) as any[]
  lista.sort((a, b) => b.criado - a.criado)
  const recentes = lista.slice(0, 300)
  const nomes: Record<string, string> = {}
  await Promise.all(
    [...new Set(recentes.map((a) => a.vitimaId))].map(async (vid) => {
      const v = (await s.get("vitima/" + vid, { type: "json" })) as any
      nomes[vid] = v ? v.dados.nome : "(cadastro apagado)"
    })
  )
  return json({
    itens: recentes.map((a) => ({
      id: a.id, criado: a.criado, status: a.status, vtr: a.vtr, teste: !!a.teste, naoAprovado: !!a.naoAprovado,
      origem: a.origem, encerrado: a.encerrado || null, dadosApagados: a.dadosApagados || null, vitima: nomes[a.vitimaId],
      historico: a.historico,
    })),
    total: lista.length,
  })
}

// ---------- Login dos guardas ----------
async function entrarGuarda(req: Request, ctx: Context) {
  const b = await req.json().catch(() => ({}))
  const ip = ctx.ip || "desconhecido"
  const matricula = normMatricula(b.matricula)
  const senha = typeof b.senha === "string" ? b.senha : ""
  const papel = b.papel === "viatura" ? "viatura" : "base"
  const limIp = await limite("login-ip:" + ip, 10, 10 * 60000)
  if (limIp.bloqueado) return erro("Muitas tentativas erradas. Aguarde 10 minutos.", 429)
  const limM = await limite("login-m:" + matricula, 5, 15 * 60000)
  if (limM.bloqueado) return erro("Esta matrícula foi bloqueada por 15 minutos depois de 5 senhas erradas.", 429)
  const s = loja()
  const g = matricula ? ((await s.get("guarda/" + matricula, { type: "json" })) as any) : null
  const certa = g ? await confereSenha(senha, g.senha) : (await hashSenha(senha), false) // mesmo tempo com ou sem matrícula
  if (!g || !certa) {
    await limIp.falhou(); await limM.falhou()
    if (g) await auditar(null, "senha errada no login", { alvo: matricula })
    return erro("Matrícula ou senha incorreta.", 401)
  }
  if (!g.ativo) return erro("Seu acesso foi desativado. Fale com o administrador.", 403)
  if (g.perfil !== papel)
    return erro(g.perfil === "viatura" ? "Esta matrícula é de VIATURA. Entre pela tela da viatura." : "Esta matrícula é da BASE. Entre pela tela da base.", 403)
  const vtr = papel === "viatura" ? limpa(b.vtr, 30).toUpperCase() : ""
  if (papel === "viatura" && !vtr) return erro("Informe a identificação da viatura (ex.: VTR 01).")
  await limIp.limpar(); await limM.limpar()
  g.ultimoAcesso = Date.now()
  await s.setJSON("guarda/" + matricula, g)
  const exp = Date.now() + SESSAO_DIAS * DIA
  const token = "s:" + (await assinar({ p: papel, m: matricula, ver: g.ver, v: vtr || undefined, exp, n: randomUUID() }))
  const q: Quem = papel === "base" ? { tipo: "base", m: matricula, nome: g.nome, trocar: false } : { tipo: "viatura", m: matricula, nome: g.nome, vtr, trocar: false }
  await auditar(q, "entrou no sistema" + (vtr ? " (" + vtr + ")" : ""))
  return json({ token, papel, vtr, exp, nome: g.nome, matricula, trocarSenha: !!g.trocarSenha })
}

async function trocarSenha(req: Request, quem: Quem | null) {
  if (!quem || (quem.tipo !== "base" && quem.tipo !== "viatura")) return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const nova = typeof b.nova === "string" ? b.nova : ""
  const s = loja()
  const g = (await s.get("guarda/" + quem.m, { type: "json" })) as any
  if (!g) return erro("Não autorizado.", 401)
  if (!quem.trocar) {
    const atual = typeof b.atual === "string" ? b.atual : ""
    if (!(await confereSenha(atual, g.senha))) return erro("A senha atual está errada.", 401)
  }
  if (nova.length < 6) return erro("A nova senha precisa ter pelo menos 6 caracteres.")
  if (nova.length > 100) return erro("Senha longa demais.")
  if (/^(\d)\1+$/.test(nova) || ["123456", "654321", "000000", "123123"].includes(nova)) return erro("Senha fácil demais. Escolha outra.")
  if (await confereSenha(nova, g.senha)) return erro("A nova senha precisa ser diferente da atual.")
  g.senha = await hashSenha(nova)
  g.trocarSenha = false
  g.ver++
  await s.setJSON("guarda/" + quem.m, g)
  await auditar(quem, "trocou a própria senha")
  const exp = Date.now() + SESSAO_DIAS * DIA
  const token = "s:" + (await assinar({ p: quem.tipo, m: quem.m, ver: g.ver, v: quem.tipo === "viatura" ? quem.vtr : undefined, exp, n: randomUUID() }))
  return json({ token, papel: quem.tipo, vtr: quem.tipo === "viatura" ? quem.vtr : "", exp, nome: g.nome, matricula: quem.m, trocarSenha: false })
}

// ---------- Vítima ----------
async function salvarVitima(req: Request, quem: Quem | null, ctx: Context) {
  const b = await req.json().catch(() => null)
  if (!b) return erro("Dados inválidos.")
  const s = loja()
  const contatos = (Array.isArray(b.contatos) ? b.contatos : [])
    .map((c: any) => ({ nome: limpa(c && c.nome, 60), telefone: limpa(c && c.telefone, 30) }))
    .filter((c: any) => c.telefone)
    .slice(0, 3)
  const dados = {
    nome: limpa(b.nome, 120),
    telefone: limpa(b.telefone, 30),
    endereco: limpa(b.endereco, 200),
    bairro: limpa(b.bairro, 80),
    medida: limpa(b.medida, 60),
    agressorNome: limpa(b.agressorNome, 120),
    contatos,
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
    const c = b.consentimento
    if (!c || c.aceito !== true || !limpa(c.versao, 40)) return erro("Para se cadastrar é preciso ler e aceitar o termo de consentimento.")
    const lim = await limite("cadastro:" + (ctx.ip || "?"), Number(Netlify.env.get("LIMITE_CADASTROS_HORA")) || 20, 3600000)
    if (lim.bloqueado) return erro("Muitos cadastros feitos deste local. Tente mais tarde ou ligue 153.", 429)
    await lim.falhou()
    id = randomUUID()
    tokenRet = novoToken()
    reg = {
      id, tokenHash: sha(tokenRet), dados, criado: Date.now(), atualizado: Date.now(), situacao: "pendente",
      consentimento: { aceito: true, versao: limpa(c.versao, 40), aceitoEm: Date.now(), textoHash: limpa(c.textoHash, 80) || undefined },
    }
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
  if (tokenRet) {
    await s.set("pendente/" + id, String(Date.now()))
    await auditar({ tipo: "vitima", id, dados: reg }, "vítima fez o cadastro e aceitou o termo", { alvo: id, versaoTermo: reg.consentimento.versao })
    await emSegundoPlano(ctx, avisar({ perfil: "base" }, { titulo: "📝 Novo cadastro aguardando aprovação", corpo: dados.nome + (dados.bairro ? " – " + dados.bairro : "") + ". Abra a base para conferir.", url: "/base/?cadastros=1", tag: "cadastro-" + id, tipo: "cadastro" }))
  }
  return json({ id, token: tokenRet ? `v:${id}:${tokenRet}` : undefined, vitima: dadosPublicos(reg) })
}

async function apagarVitima(id: string) {
  const s = loja()
  const { blobs: idx } = await s.list({ prefix: `vitalerta/${id}/` })
  for (const b of idx) {
    const aid = b.key.split("/").pop() as string
    await apagarDadosDoAlerta(aid, true)
    await s.delete(b.key)
  }
  await s.delete(`foto/${id}/agressor`)
  await s.delete(`foto/${id}/vitima`)
  await s.delete("pendente/" + id)
  for (const ap of await listarAparelhos("vitima")) if (ap.vitimaId === id) await s.delete(`aparelho/vitima/${ap.id}`)
  await s.delete("vitima/" + id)
}

async function apagarMeusDados(quem: Quem | null) {
  if (!quem || quem.tipo !== "vitima") return erro("Não autorizado.", 401)
  const s = loja()
  const { blobs: idx } = await s.list({ prefix: `vitalerta/${quem.id}/` })
  for (const b of idx) {
    const a = (await s.get("alerta/" + b.key.split("/").pop(), { type: "json" })) as any
    if (a && a.status !== "encerrado") return erro("Você tem um alerta aberto. Cancele ou espere o atendimento terminar antes de apagar os dados.", 409)
  }
  await apagarVitima(quem.id)
  await auditar(null, "vítima apagou os próprios dados (pedido da titular)", { alvo: quem.id })
  return json({ ok: true })
}

async function listarVitimas(quem: Quem, url: URL) {
  const s = loja()
  const filtro = url.searchParams.get("situacao") || ""
  const { blobs } = await s.list({ prefix: "vitima/" })
  const lista = (await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))).filter(Boolean) as any[]
  const itens = lista.map(dadosPublicos).filter((v) => !filtro || v.situacao === filtro)
  // cadastros antigos sem situação entram na lista de pendentes (só o marcador; o cadastro não é alterado)
  for (const v of lista) if (!v.situacao) await s.set("pendente/" + v.id, String(v.criado || Date.now()), { onlyIfNew: true })
  itens.sort((a, b) => (a.situacao === "pendente" ? 0 : 1) - (b.situacao === "pendente" ? 0 : 1) || b.criado - a.criado)
  await auditarUmaVez("lista-vitimas:" + JSON.stringify(descreve(quem)), 30, quem, "abriu a lista de cadastros de vítimas")
  return json({ itens })
}

async function acaoVitima(req: Request, quem: Quem, vid: string, acao: string, ctx: Context) {
  if (!UUID_RE.test(vid)) return erro("Cadastro inválido.")
  const s = loja()
  const v = (await s.get("vitima/" + vid, { type: "json" })) as any
  if (!v) return erro("Cadastro não encontrado.", 404)
  const b = await req.json().catch(() => ({}))
  const motivo = limpa(b.motivo, 200)
  const por = descreve(quem)
  const antes = situacaoDe(v)
  if (acao === "aprovar") { v.situacao = "aprovada"; v.aprovadoEm = Date.now(); v.aprovadoPor = por; v.motivo = "" }
  else if (acao === "recusar") { v.situacao = "recusada"; v.recusadoEm = Date.now(); v.motivo = motivo }
  else if (acao === "desativar") { v.situacao = "desativada"; v.desativadoEm = Date.now(); v.motivo = motivo || "Desativado pela Guarda" }
  else if (acao === "reativar") { v.situacao = "aprovada"; v.desativadoEm = null; v.motivo = ""; v.aprovadoEm = Date.now(); v.aprovadoPor = por }
  else return erro("Ação inválida.")
  v.historicoSituacao = [...(v.historicoSituacao || []), { t: Date.now(), de: antes, para: v.situacao, por, motivo: motivo || undefined }].slice(-30)
  await s.setJSON("vitima/" + vid, v)
  if (v.situacao === "pendente") await s.set("pendente/" + vid, String(Date.now()))
  else await s.delete("pendente/" + vid)
  const rot = { aprovar: "aprovou cadastro de vítima", recusar: "recusou cadastro de vítima", desativar: "desativou cadastro de vítima", reativar: "reativou cadastro de vítima" }[acao]!
  await auditar(quem, rot, { alvo: vid, nomeAlvo: v.dados.nome, motivo: motivo || undefined })
  const msg: Record<string, [string, string]> = {
    aprovar: ["✅ Cadastro aprovado", "A Guarda Municipal aprovou seu cadastro. O botão SOS já está funcionando."],
    reativar: ["✅ Cadastro reativado", "A Guarda Municipal reativou seu cadastro. O botão SOS já está funcionando."],
    recusar: ["Cadastro não aprovado", "A Guarda Municipal não aprovou o cadastro. Em emergência ligue 153."],
    desativar: ["Cadastro desativado", "A Guarda Municipal desativou seu cadastro. Em emergência ligue 153."],
  }
  await emSegundoPlano(ctx, avisar({ perfil: "vitima", vitimaId: vid }, { titulo: msg[acao][0], corpo: msg[acao][1], url: "/vitima/", tag: "cadastro", tipo: "cadastro" }))
  return json({ ok: true, vitima: dadosPublicos(v) })
}

async function alertaDaVitima(quem: Quem | null, aid: string) {
  if (!quem || quem.tipo !== "vitima" || !UUID_RE.test(aid)) return null
  const a = (await loja().get("alerta/" + aid, { type: "json" })) as any
  if (!a || a.vitimaId !== quem.id) return null
  return a
}

async function criarAlerta(req: Request, quem: Quem | null, ctx?: Context) {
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
  const teste = b.teste === true
  if (teste) {
    const ult = quem.dados.ultimoTeste || 0
    if (agora - ult < 2 * 60000) return erro("Você acabou de fazer um teste. Espere 2 minutos para fazer outro.", 429)
    quem.dados.ultimoTeste = agora
    await s.setJSON("vitima/" + quem.id, quem.dados)
  }
  const situacao = situacaoDe(quem.dados)
  const a = {
    id: aid,
    vitimaId: quem.id,
    criado: num(b.inicio) && Math.abs(num(b.inicio)! - agora) < DIA ? num(b.inicio) : agora,
    recebidoServidor: agora,
    origem: teste ? "teste" : b.origem === "sacudir" ? "sacudir" : "botao",
    teste,
    // Decisão: SOS de cadastro não aprovado NÃO é descartado. Vai para a base destacado,
    // para a Guarda decidir (pode ser uma emergência real).
    naoAprovado: situacao !== "aprovada",
    situacaoCadastro: situacao,
    status: "novo",
    vtr: "",
    historico: [{ t: agora, status: "novo", por: teste ? "vítima (teste)" : "vítima" }],
  }
  const r = await s.setJSON("alerta/" + aid, a, { onlyIfNew: true })
  if (r && (r as any).modified === false) return json({ ok: true, alerta: (await s.get("alerta/" + aid, { type: "json" })) })
  await s.set("ativo/" + aid, String(agora))
  await s.set(`vitalerta/${quem.id}/${aid}`, String(agora))
  await emSegundoPlano(ctx, avisosDoAlerta(a, "novo"))
  return json({ ok: true, alerta: a })
}

async function receberPosicao(req: Request, quem: Quem | null, aid: string) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  const b = await req.json().catch(() => ({}))
  const lista = Array.isArray(b.pontos) ? b.pontos : [b]
  const pontos = lista
    .map((p: any) => ({ lat: num(p.lat), lng: num(p.lng), acc: num(p.acc), t: num(p.t) || Date.now() }))
    .filter((p: any) => p.lat !== null && p.lng !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)
    .slice(0, 500)
  if (!pontos.length) return erro("Posição inválida.")
  if (a.dadosApagados) return json({ ok: true, status: a.status, vtr: a.vtr })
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

async function receberAudio(req: Request, quem: Quem | null, aid: string, url: URL) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  if (a.teste || a.dadosApagados) return json({ ok: true, ignorado: true })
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

async function situacaoVitima(quem: Quem | null, aid: string) {
  const a = await alertaDaVitima(quem, aid)
  if (!a) return erro("Não autorizado.", 403)
  return json({ status: a.status, vtr: a.vtr, historico: a.historico, teste: !!a.teste, naoAprovado: !!a.naoAprovado })
}

async function cancelarPelaVitima(quem: Quem | null, aid: string, ctx?: Context) {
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
      return { ...a, ultima, vitima: v ? { nome: v.dados.nome, bairro: v.dados.bairro, telefone: v.dados.telefone, situacao: situacaoDe(v) } : null }
    })
  )
  return (itens.filter(Boolean) as any[]).sort((x, y) => y.criado - x.criado)
}

async function painelBase(quem: Quem | null) {
  if (!ehBase(quem)) return erro(quem && (quem as any).trocar ? "Troque a senha primeiro." : "Não autorizado.", 401)
  const [alertas, viaturas, equipe, pend] = await Promise.all([alertasAtivos(), listarViaturas(), equipeEmServico(), loja().list({ prefix: "pendente/" })])
  return json({ agora: Date.now(), alertas, viaturas, equipe, pendentes: pend.blobs.length })
}

async function painelViatura(quem: Quem | null) {
  if (!ehEquipe(quem) || quem.tipo !== "viatura") return erro("Não autorizado.", 401)
  const alertas = (await alertasAtivos()).filter((a) => a.vtr === quem.vtr && a.status !== "encerrado")
  return json({ agora: Date.now(), vtr: quem.vtr, alertas })
}

async function podeVerAlerta(quem: Quem | null, aid: string) {
  if (!ehEquipe(quem) || !UUID_RE.test(aid)) return null
  const a = (await loja().get("alerta/" + aid, { type: "json" })) as any
  if (!a) return null
  if (quem.tipo === "base") return a
  if (quem.tipo === "viatura" && a.vtr === quem.vtr) return a
  return null
}

async function detalheAlerta(quem: Quem | null, aid: string, url: URL) {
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
  await auditarUmaVez("abriu:" + aid + ":" + (quem as any).m, 30, quem, "abriu a ocorrência" + (a.teste ? " (teste)" : ""), { alerta: aid, nomeAlvo: v ? v.dados.nome : undefined })
  const t = trilha || []
  const audios = aud.blobs
    .map((b) => {
      const nome = b.key.split("/").pop() as string
      const [seq, tt, dur] = nome.split("-").map(Number)
      return { nome, seq, t: tt, dur }
    })
    .sort((x, y) => x.seq - y.seq)
  return json({ agora: Date.now(), alerta: a, vitima: v ? dadosPublicos(v) : null, trilha: t.slice(desde), total: t.length, audios, viaturas })
}

async function mudarStatus(req: Request, quem: Quem | null, aid: string, ctx?: Context) {
  const a = await podeVerAlerta(quem, aid)
  if (!a || !ehEquipe(quem)) return erro("Não autorizado.", 403)
  const b = await req.json().catch(() => ({}))
  const status = String(b.status || "")
  if (!STATUS_EQUIPE.includes(status)) return erro("Status inválido.")
  if (a.status === "encerrado") return json({ ok: true, alerta: a })
  const por = quem.tipo === "base" ? "base" : quem.vtr
  let vtrAnterior = ""
  if (status === "despachado") {
    if (quem.tipo !== "base") return erro("Só a base envia viatura.", 403)
    if (a.teste) return erro("Este alerta é um TESTE da vítima. Não se envia viatura para teste.", 409)
    const vtr = limpa(b.vtr, 30).toUpperCase()
    if (!vtr) return erro("Escolha a viatura.")
    const reg = (await loja().get("vtr/" + slug(vtr), { type: "json" })) as any
    if (reg && reg.emServico === false) return erro(vtr + " está DE FOLGA. Escolha uma viatura em serviço.", 409)
    vtrAnterior = a.vtr
    a.vtr = vtr
  }
  if (status === "recebido" && a.status !== "novo") return json({ ok: true, alerta: a })
  a.status = status
  a.historico.push({ t: Date.now(), status, por, quem: quem.nome + " (" + quem.m + ")", vtr: status === "despachado" ? a.vtr : undefined })
  if (status === "encerrado") a.encerrado = Date.now()
  const s = loja()
  await s.setJSON("alerta/" + aid, a)
  if (status === "encerrado") await s.delete("ativo/" + aid)
  const acoes: Record<string, string> = { recebido: "marcou ocorrência como recebida", despachado: "enviou viatura " + a.vtr, no_local: "registrou chegada no local", encerrado: "encerrou a ocorrência" }
  await auditar(quem, acoes[status] + (a.teste ? " (teste)" : ""), { alerta: aid })
  await emSegundoPlano(ctx, avisosDoAlerta(a, status, { por, vtrAnterior }))
  return json({ ok: true, alerta: a })
}

async function posicaoViatura(req: Request, quem: Quem | null) {
  if (!ehEquipe(quem) || quem.tipo !== "viatura") return erro("Não autorizado.", 401)
  const b = await req.json().catch(() => ({}))
  const lat = num(b.lat)
  const lng = num(b.lng)
  if (lat === null || lng === null) return erro("Posição inválida.")
  const s = loja()
  const kv = "vtr/" + slug(quem.vtr)
  const atual = ((await s.get(kv, { type: "json" })) as any) || {}
  if (atual.emServico === false) return json({ ok: true, deFolga: true })
  await s.setJSON(kv, { ...atual, nome: quem.vtr, guarda: quem.nome, lat, lng, acc: num(b.acc), t: Date.now(), emServico: true })
  return json({ ok: true })
}

async function servirFoto(quem: Quem | null, vid: string, tipo: string) {
  if (!quem || !UUID_RE.test(vid) || !["agressor", "vitima"].includes(tipo)) return erro("Não autorizado.", 403)
  if (quem.tipo === "vitima" && quem.id !== vid) return erro("Não autorizado.", 403)
  if ((quem.tipo === "base" || quem.tipo === "viatura") && quem.trocar) return erro("Não autorizado.", 403)
  if (quem.tipo === "viatura") {
    const ativos = await alertasAtivos()
    if (!ativos.some((a) => a.vitimaId === vid && a.vtr === quem.vtr)) return erro("Não autorizado.", 403)
  }
  const r = await loja().getWithMetadata(`foto/${vid}/${tipo}`, { type: "arrayBuffer" })
  if (r === null) return erro("Sem foto.", 404)
  if (quem.tipo !== "vitima") await auditarUmaVez("foto:" + vid + ":" + JSON.stringify(descreve(quem)), 30, quem, "viu as fotos do cadastro da vítima", { alvo: vid })
  return new Response(r.data as ArrayBuffer, {
    headers: { "content-type": String((r.metadata as any)?.tipo || "image/jpeg"), "cache-control": "private, no-store" },
  })
}

async function servirAudio(quem: Quem | null, aid: string, nome: string) {
  const a = await podeVerAlerta(quem, aid)
  if (!a || !/^\d{6}-\d+-\d+$/.test(nome)) return erro("Não autorizado.", 403)
  const r = await loja().getWithMetadata(`audio/${aid}/${nome}`, { type: "arrayBuffer" })
  if (r === null) return erro("Áudio não encontrado.", 404)
  await auditarUmaVez("audio:" + aid + ":" + (quem as any).m, 10, quem, "ouviu o áudio da ocorrência", { alerta: aid, trecho: Number(nome.slice(0, 6)) + 1 })
  return new Response(r.data as ArrayBuffer, {
    headers: { "content-type": String((r.metadata as any)?.tipo || "audio/mp4"), "cache-control": "private, no-store" },
  })
}

// ---------- LGPD: apagamento automático ----------
async function apagarDadosDoAlerta(aid: string, tudo = false) {
  const s = loja()
  const { blobs } = await s.list({ prefix: `audio/${aid}/` })
  for (const b of blobs) await s.delete(b.key)
  await s.delete("trilha/" + aid)
  await s.delete("ultima/" + aid)
  if (tudo) {
    const a = (await s.get("alerta/" + aid, { type: "json" })) as any
    if (a) { a.dadosApagados = Date.now(); a.titularApagou = true; await s.setJSON("alerta/" + aid, a) }
    await s.delete("ativo/" + aid)
  }
  return blobs.length
}

// Roda todo dia (função agendada "limpeza") e pode ser chamada pelo administrador.
export async function limparAntigos(agora = Date.now()) {
  const s = loja()
  const r = { ocorrencias: 0, trechosAudio: 0, testes: 0, cadastros: 0, auditoria: 0, tentativas: 0 }
  const { blobs } = await s.list({ prefix: "alerta/" })
  for (const b of blobs) {
    const a = (await s.get(b.key, { type: "json" })) as any
    if (!a || a.status !== "encerrado" || a.dadosApagados) continue
    const fim = a.encerrado || a.criado
    const prazo = (a.teste ? RETENCAO_TESTE_DIAS() : RETENCAO_DIAS()) * DIA
    if (agora - fim < prazo) continue
    r.trechosAudio += await apagarDadosDoAlerta(a.id)
    a.dadosApagados = agora
    await s.setJSON(b.key, a)
    r.ocorrencias++
    if (a.teste) r.testes++
  }
  const { blobs: vits } = await s.list({ prefix: "vitima/" })
  for (const b of vits) {
    const v = (await s.get(b.key, { type: "json" })) as any
    if (!v) continue
    if ((v.situacao === "recusada" && v.recusadoEm && agora - v.recusadoEm > RETENCAO_RECUSADA_DIAS() * DIA) ||
        (v.situacao === "desativada" && v.desativadoEm && agora - v.desativadoEm > RETENCAO_DESATIVADA_DIAS() * DIA)) {
      await apagarVitima(v.id)
      r.cadastros++
    }
  }
  const { blobs: aud } = await s.list({ prefix: "auditoria/" })
  const corte = String(agora - RETENCAO_AUDITORIA_DIAS() * DIA).padStart(15, "0")
  for (const b of aud) if (b.key.slice(10, 25) < corte) { await s.delete(b.key); r.auditoria++ }
  const { blobs: tent } = await s.list({ prefix: "tentativa/" })
  for (const b of tent) {
    const t = (await s.get(b.key, { type: "json" })) as any
    if (!t || agora - t.desde > DIA) { await s.delete(b.key); r.tentativas++ }
  }
  if (r.ocorrencias || r.cadastros || r.auditoria)
    await auditar(null, "apagamento automático (LGPD)", { resultado: r, prazoDias: RETENCAO_DIAS() })
  return r
}

// ---------- Saúde do sistema ----------
async function saude() {
  const t0 = Date.now()
  let blobs = "ok"
  try {
    const s = loja()
    const marca = randomUUID()
    await s.set("saude/ping", marca)
    if ((await s.get("saude/ping")) !== marca) blobs = "falhou"
  } catch (e) { console.error("Saúde: Blobs falhou", e); blobs = "falhou" }
  const ok = blobs === "ok"
  return json({
    ok, versao: VERSAO, hora: new Date().toISOString(), funcoes: "ok", blobs,
    notificacoes: Netlify.env.get("VAPID_PUBLIC_KEY") && Netlify.env.get("VAPID_PRIVATE_KEY") ? "configuradas" : "sem chaves",
    admin: Netlify.env.get("ADMIN_SENHA") ? "configurado" : "falta a variável ADMIN_SENHA",
    retencaoDias: RETENCAO_DIAS(), ms: Date.now() - t0,
  }, ok ? 200 : 503)
}

// ---------- Roteador ----------
export default async (req: Request, context: Context) => {
  const url = new URL(req.url)
  const partes = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean)
  const M = req.method
  try {
    if (partes[0] === "saude") return await saude()
    if (partes[0] === "entrar" && M === "POST") return await entrarGuarda(req, context)
    if (partes[0] === "acesso") return erro("O acesso por PIN foi desligado. Entre com sua matrícula e senha pessoal.", 410)
    if (partes[0] === "admin" && partes[1] === "entrar" && M === "POST") return await entrarAdmin(req, context)
    if (partes[0] === "push" && partes[1] === "chave" && M === "GET") return json({ chave: Netlify.env.get("VAPID_PUBLIC_KEY") || "" })
    const quem = await quemE(req)
    if (partes[0] === "eu" && M === "GET") {
      if (!quem) return erro("Não autorizado.", 401)
      if (quem.tipo === "vitima") return json({ tipo: "vitima" })
      return json(quem.tipo === "admin" ? { tipo: "admin" } : { tipo: quem.tipo, nome: quem.nome, matricula: quem.m, trocarSenha: quem.trocar })
    }
    if (partes[0] === "guarda" && partes[1] === "senha" && M === "POST") return await trocarSenha(req, quem)
    if (partes[0] === "admin") {
      if (!quem || quem.tipo !== "admin") return erro("Não autorizado.", 401)
      if (partes[1] === "guardas" && partes.length === 2 && M === "GET") return json({ itens: await listarGuardas() })
      if (partes[1] === "guardas" && partes.length === 2 && M === "POST") return await criarGuarda(req, quem)
      if (partes[1] === "guardas" && partes.length === 4 && M === "POST") return await acaoGuarda(req, quem, partes[2], partes[3])
      if (partes[1] === "auditoria" && M === "GET") return await listarAuditoria(url)
      if (partes[1] === "ocorrencias" && M === "GET") return await listarOcorrencias()
      if (partes[1] === "limpeza" && M === "POST") { const r = await limparAntigos(); await auditar(quem, "rodou o apagamento automático manualmente", { resultado: r }); return json({ ok: true, resultado: r }) }
      return erro("Rota não encontrada.", 404)
    }
    if (partes[0] === "vitimas") {
      if (!ehBaseOuAdmin(quem)) return erro("Não autorizado.", 401)
      if (partes.length === 1 && M === "GET") return await listarVitimas(quem!, url)
      if (partes.length === 3 && M === "POST") return await acaoVitima(req, quem!, partes[1], partes[2], context)
    }
    if (partes[0] === "vitima" && partes.length === 1) {
      if (M === "POST") return await salvarVitima(req, quem, context)
      if (M === "GET") return quem && quem.tipo === "vitima" ? json({ vitima: dadosPublicos(quem.dados) }) : erro("Não autorizado.", 401)
      if (M === "DELETE") return await apagarMeusDados(quem)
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
