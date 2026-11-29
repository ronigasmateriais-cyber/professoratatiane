// POST /api/admin {k: senha do dono, acao, ...}: painel do dono.
import type { Config as FnConfig } from "@netlify/functions";
import { purgeCache } from "@netlify/functions";
import {
  aleatorio, clientePublico, db, diaDe, ehAdmin, entregasAtivas, entregasDoDia, erro, fone, json,
  lerCliente, lerConfig, lerCorpo, lerPos, salvarCliente, salvarConfig, salvarEntrega, texto,
  type Cliente, type Config, type Entrega,
} from "../lib/core.mts";

const limpaCache = async () => { try { await purgeCache({ tags: ["config"] }); } catch (e) { console.log("purgeCache:", e); } };
const coord = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : NaN);

async function resumo() {
  const s = db();
  const cfg = await lerConfig();
  const [{ blobs }, recentesF, ativas, hoje] = await Promise.all([
    s.list({ prefix: "cli/" }),
    s.get("recentes", { type: "json" }) as Promise<string[] | null>,
    entregasAtivas(),
    entregasDoDia(diaDe(Date.now())),
  ]);
  const recentes = (await Promise.all((recentesF || []).slice(0, 20).map(lerCliente))).filter(Boolean) as Cliente[];
  const posicoes: Record<string, unknown> = {};
  await Promise.all(cfg.motos.map(async (m) => { const p = await lerPos(m.id); if (p) posicoes[m.id] = p; }));
  return json({
    total: blobs.length,
    recentes: recentes.map(clientePublico),
    config: cfg,
    ativas, hoje, posicoes, agora: Date.now(),
  });
}

async function salvarConfiguracao(b: Record<string, any>) {
  const cfg = await lerConfig();
  const d = b.dados || {};
  const zap = String(d.whatsapp ?? "").replace(/\D/g, "");
  let w = zap;
  if (w && !(w.length === 12 || w.length === 13)) { const f = fone(w); if (!f) return erro("Confira o WhatsApp de pedidos (com DDD)."); w = "55" + f; }
  const novo: Config = {
    ...cfg,
    empresa: texto(d.empresa, 40) || "Meu Gás",
    whatsapp: w,
    preco: texto(d.preco, 30),
    horario: texto(d.horario, 120),
    cidade: texto(d.cidade, 60),
  };
  if (d.loja === null) novo.loja = null;
  else if (d.loja) {
    const lat = coord(d.loja.lat), lng = coord(d.loja.lng);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) novo.loja = { endereco: texto(d.loja.endereco, 120), lat, lng };
  }
  if (Array.isArray(d.motos)) {
    const usados = new Set<string>();
    let maior = cfg.motos.reduce((m, x) => Math.max(m, +x.id || 0), 0);
    const motos = d.motos.slice(0, 30).map((m: any) => {
      let id = typeof m?.id === "string" && /^\d{1,3}$/.test(m.id) && !usados.has(m.id) ? m.id : "";
      if (!id) { maior += 1; id = String(maior); }
      usados.add(id);
      maior = Math.max(maior, +id);
      return { id, nome: texto(m?.nome, 30) || "Moto " + id };
    });
    if (!motos.length) return erro("Deixe pelo menos uma moto.");
    // não deixa apagar moto que ainda tem entrega em aberto
    const ativas = await entregasAtivas();
    const presa = cfg.motos.find((m) => !motos.some((x: any) => x.id === m.id) && ativas.some((e) => e.moto === m.id));
    if (presa) return erro(`A ${presa.nome} ainda tem entrega em aberto. Passe as entregas para outra moto antes de tirá-la.`);
    novo.motos = motos;
  }
  await salvarConfig(novo);
  await limpaCache();
  return json({ ok: true, config: novo });
}

async function novaEntrega(b: Record<string, any>) {
  const cfg = await lerConfig();
  const moto = String(b.moto || "");
  if (!cfg.motos.some((m) => m.id === moto)) return erro("Escolha a moto.");
  const lat = coord(b.lat), lng = coord(b.lng);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return erro("Marque no mapa onde é a casa do cliente.");
  const tel = b.telefone ? fone(b.telefone) : null;
  if (b.telefone && !tel) return erro("Confira o WhatsApp do cliente (com DDD).");
  let cli = tel ? await lerCliente(tel) : null;
  const nome = texto(b.nome, 60) || cli?.nome || "";
  const endereco = texto(b.endereco, 120) || cli?.endereco || "";
  const bairro = texto(b.bairro, 60) || cli?.bairro || "";
  if (nome.length < 2) return erro("Digite o nome do cliente.");
  if (endereco.length < 3) return erro("Digite o endereço da entrega.");
  const agora = Date.now();
  const e: Entrega = {
    id: aleatorio(8), cliente: nome, fone: tel || "", endereco: bairro ? endereco + " - " + bairro : endereco, bairro,
    lat, lng, moto, status: "fila", obs: texto(b.obs, 140), criado: agora, aceitaEm: null, saiuEm: null, fimEm: null, ordem: agora,
  };
  await salvarEntrega(e);
  await db().set("dia/" + diaDe(agora) + "/" + e.id, moto);
  if (tel) {
    if (!cli) cli = { nome, telefone: tel, endereco, bairro, compras: 0, criado: agora, ultimaCompra: null, entregaAtiva: null };
    cli.entregaAtiva = e.id;
    if (!cli.endereco) cli.endereco = endereco;
    await salvarCliente(cli);
  }
  return json({ ok: true, entrega: e });
}

export default async (req: Request) => {
  const b = await lerCorpo(req);
  if (!ehAdmin(b.k)) return erro("Acesso negado.", 401);
  switch (b.acao) {
    case "resumo":
      return resumo();
    case "buscar": {
      const tel = fone(b.telefone);
      const c = tel ? await lerCliente(tel) : null;
      return json({ cliente: c ? clientePublico(c) : null });
    }
    case "compra": {
      const tel = fone(b.telefone);
      const c = tel ? await lerCliente(tel) : null;
      if (!c) return erro("Não achei esse WhatsApp. Cadastre o cliente primeiro.", 404);
      c.compras = (c.compras || 0) + 1; c.ultimaCompra = Date.now();
      await salvarCliente(c);
      return json({ cliente: clientePublico(c), compras: c.compras });
    }
    case "cadastrar": {
      const nome = texto(b.nome, 60), tel = fone(b.telefone);
      if (nome.length < 2 || !tel) return erro("Confira o nome e o WhatsApp (com DDD).");
      let c = await lerCliente(tel);
      const jaExistia = !!c;
      if (!c) c = { nome, telefone: tel, endereco: texto(b.endereco, 120), bairro: texto(b.bairro, 60), compras: 0, criado: Date.now(), ultimaCompra: null, entregaAtiva: null };
      if (b.compra) { c.compras = (c.compras || 0) + 1; c.ultimaCompra = Date.now(); }
      await salvarCliente(c);
      return json({ cliente: clientePublico(c), telefone: tel, jaExistia });
    }
    case "config":
      return salvarConfiguracao(b);
    case "novaChave": {
      const cfg = await lerConfig();
      cfg.chaveEntregador = aleatorio(16);
      await salvarConfig(cfg);
      return json({ ok: true, chaveEntregador: cfg.chaveEntregador });
    }
    case "entrega":
      return novaEntrega(b);
    case "apagarTudo": {
      if (b.confirma !== "APAGAR") return erro("Digite APAGAR para confirmar.");
      const s = db();
      const cfg = await lerConfig();
      const { deletedBlobs } = await s.deleteAll();
      if (!b.tudo) await salvarConfig(cfg); // mantém a configuração da empresa e das motos
      await limpaCache();
      return json({ ok: true, apagados: deletedBlobs });
    }
    default:
      return erro("Ação desconhecida.");
  }
};

export const config: FnConfig = { path: "/api/admin", method: ["POST"] };
