// /api — tudo que as telas usam. Sempre POST com JSON {acao, tk, ...}.
// tk = token de login (cliente ou dono). Os dados nunca ficam públicos por URL.
import type { Config } from "@netlify/functions";
import {
  aleatorio, clientes, confereSenha, db, diaDe, ehChaveAdmin, erro, fone, gravar, hashSenha, hojeBR, idImei,
  json, lerCliente, lerConfig, lerCorpo, lerDia, lerEstado, lerJSON, lerVeiculo, listar, resumo, situacao,
  texto, veiculos, type Alerta, type Cliente, type Config as Cfg, type Veiculo,
} from "../lib/core.mts";

type Sessao = { tipo: "admin" | "cli"; cli: string; exp: number };
const DIA = 86400_000;

async function sessao(tk: unknown): Promise<Sessao | null> {
  if (typeof tk !== "string" || !/^[a-z0-9]{32}$/.test(tk)) return null;
  const s = await lerJSON<Sessao>("ses/" + tk);
  if (!s || s.exp < Date.now()) return null;
  return s;
}
async function novaSessao(tipo: Sessao["tipo"], cli: string) {
  const tk = aleatorio(32);
  await gravar("ses/" + tk, { tipo, cli, exp: Date.now() + (tipo === "admin" ? 30 : 90) * DIA });
  return tk;
}

// Estado público de um veículo (sem campos internos).
async function comEstado(v: Veiculo) {
  const e = await lerEstado(v.id);
  return {
    ...v,
    pos: e ? { lat: e.lat, lng: e.lng, t: e.t, v: e.v, r: e.r, ign: e.ign, bat: e.bat, recebido: e.recebido, dentro: e.dentro } : null,
  };
}

const semSenha = (c: Cliente, tol: number) => {
  const { senha, ...r } = c;
  return { ...r, situacao: situacao(c, tol) };
};

function maisUmMes(base: string, vencDia: number) {
  const hoje = hojeBR();
  const ref = base && base >= hoje ? base : hoje;
  let [a, m] = ref.split("-").map(Number);
  m += 1; if (m > 12) { m = 1; a++; }
  const ult = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${a}-${String(m).padStart(2, "0")}-${String(Math.min(vencDia || 10, ult)).padStart(2, "0")}`;
}

// Tentativas de login: 8 erros seguidos bloqueiam 15 minutos.
async function podeTentar(k: string) {
  const r = await lerJSON<{ n: number; t: number }>("tent/" + k);
  return !r || r.n < 8 || Date.now() - r.t > 15 * 60_000;
}
async function errou(k: string) {
  const r = (await lerJSON<{ n: number; t: number }>("tent/" + k)) || { n: 0, t: 0 };
  await gravar("tent/" + k, { n: Date.now() - r.t > 15 * 60_000 ? 1 : r.n + 1, t: Date.now() });
}

async function salvarVeiculo(b: any) {
  const cli = await lerCliente(String(b.cli || ""));
  if (!cli) return erro("Cliente não encontrado.");
  const imei = idImei(b.imei);
  if (imei.length < 3) return erro("Informe o identificador (IMEI) do rastreador ou do celular.");
  const s = db();
  const dono = (await s.get("imei/" + imei, { type: "text" }));
  const ant = b.id ? await lerVeiculo(String(b.id)) : null;
  if (dono && dono !== ant?.id) return erro("Esse identificador já está em outro veículo.");
  const v: Veiculo = {
    id: ant?.id || aleatorio(10), cli: cli.id, nome: texto(b.nome, 40) || "Veículo", placa: texto(b.placa, 10).toUpperCase(),
    imei, tipo: ["carro", "moto", "caminhao", "van", "maquina", "outro"].includes(b.tipo) ? b.tipo : "carro",
    cor: texto(b.cor, 20), limite: Math.max(0, Math.min(250, Math.round(Number(b.limite) || 0))),
    cerca: ant?.cerca || null, criado: ant?.criado || Date.now(),
  };
  if (ant && ant.imei !== imei) await s.delete("imei/" + ant.imei);
  await s.set("imei/" + imei, v.id);
  await gravar("vei/" + v.id, v);
  await s.delete("novo/" + imei);
  return json({ ok: true, veiculo: v });
}

async function apagarVeiculo(id: string) {
  const v = await lerVeiculo(id);
  if (!v) return;
  const s = db();
  await s.delete("imei/" + v.imei);
  await s.delete("vei/" + v.id);
  await s.delete("pos/" + v.id);
  const { blobs } = await s.list({ prefix: "h/" + v.id + "/" });
  for (const x of blobs) await s.delete(x.key);
}

async function admin(b: any, cfg: Cfg) {
  const s = db();
  switch (b.acao) {
    case "painel": {
      const [cl, ve, novos] = await Promise.all([clientes(), veiculos(), listar<any>("novo/")]);
      const vs = await Promise.all(ve.map(comEstado));
      const ativos = cl.filter((c) => !c.bloqueado);
      return json({
        cfg, clientes: cl.map((c) => semSenha(c, cfg.toleranciaDias)).sort((a, b) => a.nome.localeCompare(b.nome)),
        veiculos: vs, novos: novos.sort((a, b) => b.t - a.t),
        receita: ativos.reduce((t, c) => t + (c.mensalidade || 0), 0),
      });
    }
    case "salvarConfig": {
      const c: Cfg = {
        empresa: texto(b.empresa, 60) || "Rastreamento", whatsapp: fone(b.whatsapp) || "", cidade: texto(b.cidade, 60),
        planos: String(b.planos ?? "").slice(0, 3000), toleranciaDias: Math.max(0, Math.min(60, Math.round(Number(b.toleranciaDias) || 0))),
      };
      await gravar("cfg", c);
      return json({ ok: true });
    }
    case "salvarCliente": {
      const f = fone(b.fone);
      if (!texto(b.nome, 80)) return erro("Informe o nome do cliente.");
      if (!f) return erro("WhatsApp inválido. Use DDD + número.");
      const todos = await clientes();
      if (todos.some((c) => c.fone === f && c.id !== b.id)) return erro("Já existe cliente com esse WhatsApp.");
      const ant = b.id ? await lerCliente(String(b.id)) : null;
      let senhaNova = "";
      if (!ant || b.senha) senhaNova = texto(b.senha, 40) || String(100000 + Math.floor(Math.random() * 900000));
      if (senhaNova && senhaNova.length < 4) return erro("A senha precisa ter pelo menos 4 caracteres.");
      const vencDia = Math.max(1, Math.min(28, Math.round(Number(b.vencDia) || 10)));
      const c: Cliente = {
        id: ant?.id || aleatorio(10), nome: texto(b.nome, 80), fone: f, doc: texto(b.doc, 20),
        senha: senhaNova ? await hashSenha(senhaNova) : ant!.senha,
        mensalidade: Math.max(0, Math.round((Number(String(b.mensalidade).replace(",", ".")) || 0) * 100) / 100),
        vencDia, pagoAte: /^\d{4}-\d{2}-\d{2}$/.test(b.pagoAte) ? b.pagoAte : ant?.pagoAte || maisUmMes("", vencDia),
        bloqueado: !!ant?.bloqueado, obs: texto(b.obs, 300), criado: ant?.criado || Date.now(),
      };
      await gravar("cli/" + c.id, c);
      return json({ ok: true, cliente: semSenha(c, cfg.toleranciaDias), senha: senhaNova || null });
    }
    case "pago": {
      const c = await lerCliente(String(b.id || ""));
      if (!c) return erro("Cliente não encontrado.");
      c.pagoAte = maisUmMes(c.pagoAte, c.vencDia);
      c.bloqueado = false;
      await gravar("cli/" + c.id, c);
      return json({ ok: true, pagoAte: c.pagoAte });
    }
    case "bloquear": {
      const c = await lerCliente(String(b.id || ""));
      if (!c) return erro("Cliente não encontrado.");
      c.bloqueado = !!b.bloquear;
      await gravar("cli/" + c.id, c);
      return json({ ok: true });
    }
    case "apagarCliente": {
      const c = await lerCliente(String(b.id || ""));
      if (!c) return erro("Cliente não encontrado.");
      for (const v of (await veiculos()).filter((v) => v.cli === c.id)) await apagarVeiculo(v.id);
      const { blobs } = await s.list({ prefix: "al/" + c.id + "/" });
      for (const x of blobs) await s.delete(x.key);
      await s.delete("cli/" + c.id);
      return json({ ok: true });
    }
    case "salvarVeiculo": return salvarVeiculo(b);
    case "apagarVeiculo": await apagarVeiculo(String(b.id || "")); return json({ ok: true });
    case "esquecerNovo": await s.delete("novo/" + idImei(b.imei)); return json({ ok: true });
    case "entrarComo": { // abre o painel do cliente (para suporte)
      const c = await lerCliente(String(b.id || ""));
      if (!c) return erro("Cliente não encontrado.");
      return json({ tk: await novaSessao("cli", c.id) });
    }
  }
  return null;
}

async function cliente(b: any, ses: Sessao, cfg: Cfg) {
  const c = await lerCliente(ses.cli);
  if (!c) return erro("Cadastro não encontrado. Entre de novo.", 401);
  const sit = situacao(c, cfg.toleranciaDias);
  const meus = (await veiculos()).filter((v) => v.cli === c.id);
  const contato = { empresa: cfg.empresa, whatsapp: cfg.whatsapp };
  if (c.bloqueado || sit === "atrasado")
    return json({ bloqueado: true, nome: c.nome, ...contato, msg: c.bloqueado ? "Acesso suspenso." : "Mensalidade em atraso." });
  const pegar = () => meus.find((v) => v.id === b.vei) || null;
  switch (b.acao) {
    case "meus":
      return json({ nome: c.nome, situacao: sit, pagoAte: c.pagoAte, ...contato, veiculos: await Promise.all(meus.map(comEstado)) });
    case "historico": {
      const v = pegar();
      if (!v) return erro("Veículo não encontrado.", 404);
      const dia = /^\d{4}-\d{2}-\d{2}$/.test(b.dia) ? b.dia : hojeBR();
      const pts = await lerDia(v.id, dia);
      return json({ dia, pontos: pts.map((p) => [p.lat, p.lng, p.t, p.v, p.ign === true ? 1 : p.ign === false ? 0 : -1]), resumo: resumo(pts) });
    }
    case "alertas": {
      const { blobs } = await db().list({ prefix: "al/" + c.id + "/" });
      const ult = blobs.map((x) => x.key).sort().slice(-60);
      const l = (await Promise.all(ult.map((k) => lerJSON<Alerta>(k)))).filter(Boolean) as Alerta[];
      return json({ alertas: l.sort((a, b) => b.t - a.t) });
    }
    case "ajustes": {
      const v = pegar();
      if (!v) return erro("Veículo não encontrado.", 404);
      if (b.nome != null) v.nome = texto(b.nome, 40) || v.nome;
      if (b.limite != null) v.limite = Math.max(0, Math.min(250, Math.round(Number(b.limite) || 0)));
      if (b.cerca === null) v.cerca = null;
      else if (b.cerca && typeof b.cerca === "object") {
        const lat = Number(b.cerca.lat), lng = Number(b.cerca.lng), raio = Math.round(Number(b.cerca.raio));
        if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && raio >= 50 && raio <= 100000)) return erro("Cerca inválida.");
        v.cerca = { lat, lng, raio };
        const e = await lerEstado(v.id);
        if (e) { e.dentro = null; await gravar("pos/" + v.id, e); }
      }
      await gravar("vei/" + v.id, v);
      return json({ ok: true, veiculo: v });
    }
    case "compartilhar": {
      const v = pegar();
      if (!v) return erro("Veículo não encontrado.", 404);
      const horas = [1, 4, 24, 72].includes(Number(b.horas)) ? Number(b.horas) : 4;
      const l = aleatorio(20);
      await gravar("lnk/" + l, { vei: v.id, exp: Date.now() + horas * 3600_000 });
      return json({ link: l, horas });
    }
    case "senha": {
      const n = texto(b.nova, 40);
      if (n.length < 4) return erro("A senha nova precisa ter pelo menos 4 caracteres.");
      if (!(await confereSenha(String(b.atual || ""), c.senha))) return erro("Senha atual errada.");
      c.senha = await hashSenha(n);
      await gravar("cli/" + c.id, c);
      return json({ ok: true });
    }
  }
  return erro("Ação desconhecida.");
}

export default async (req: Request) => {
  if (req.method !== "POST") return erro("Use POST.", 405);
  const b = await lerCorpo(req);
  const cfg = await lerConfig();

  if (b.acao === "info")
    return json({ empresa: cfg.empresa, whatsapp: cfg.whatsapp, planos: cfg.planos, cidade: cfg.cidade });

  if (b.acao === "entrar") {
    if (b.chave != null) {
      if (!(await podeTentar("admin"))) return erro("Muitas tentativas. Espere 15 minutos.", 429);
      if (!ehChaveAdmin(b.chave)) { await errou("admin"); return erro("Senha do dono errada.", 401); }
      return json({ tk: await novaSessao("admin", ""), tipo: "admin" });
    }
    const f = fone(b.fone);
    if (!f) return erro("Digite seu WhatsApp com DDD.");
    if (!(await podeTentar(f))) return erro("Muitas tentativas. Espere 15 minutos.", 429);
    const c = (await clientes()).find((x) => x.fone === f);
    if (!c || !(await confereSenha(String(b.senha || ""), c.senha))) { await errou(f); return erro("WhatsApp ou senha errados.", 401); }
    await db().delete("tent/" + f);
    return json({ tk: await novaSessao("cli", c.id), tipo: "cli" });
  }

  if (b.acao === "ver") { // link de compartilhamento (público, temporário)
    const l = await lerJSON<{ vei: string; exp: number }>("lnk/" + String(b.link || "").replace(/[^a-z0-9]/g, ""));
    if (!l || l.exp < Date.now()) return erro("Este link expirou.", 404);
    const v = await lerVeiculo(l.vei);
    if (!v) return erro("Este link expirou.", 404);
    const c = await lerCliente(v.cli);
    if (!c || c.bloqueado || situacao(c, cfg.toleranciaDias) === "atrasado") return erro("Este link não está disponível.", 403);
    const x = await comEstado(v);
    return json({ empresa: cfg.empresa, nome: v.nome, placa: v.placa, tipo: v.tipo, pos: x.pos, exp: l.exp });
  }

  const ses = await sessao(b.tk);
  if (!ses) return erro("Entre de novo.", 401);
  if (b.acao === "sair") { await db().delete("ses/" + b.tk); return json({ ok: true }); }
  if (ses.tipo === "admin") {
    const r = await admin(b, cfg);
    if (r) return r;
    return erro("Ação desconhecida.");
  }
  return cliente(b, ses, cfg);
};

export const config: Config = { path: "/api" };
