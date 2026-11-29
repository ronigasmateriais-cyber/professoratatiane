// Núcleo do back-end do Meu Gás: dados guardados no Netlify Blobs (loja "meugas").
// Chaves usadas:
//   config              configuração da empresa, das motos e a chave dos entregadores
//   cli/<fone>          cliente
//   recentes            lista dos últimos telefones mexidos (para o painel)
//   ent/<id>            entrega (registro completo)
//   ativa/<id>          marcador das entregas em aberto (fila ou a caminho)
//   dia/<AAAA-MM-DD>/<id> marcador das entregas criadas no dia (horário de Brasília)
//   pos/<moto>          última posição GPS da moto
//   ver/<moto>          "versão" da fila da moto (muda a cada alteração)
import { getStore } from "@netlify/blobs";
import { randomBytes, timingSafeEqual } from "node:crypto";

export type Moto = { id: string; nome: string };
export type Config = {
  empresa: string;
  whatsapp: string;
  preco: string;
  horario: string;
  cidade: string;
  loja: { endereco: string; lat: number; lng: number } | null;
  motos: Moto[];
  chaveEntregador: string;
};
export type Cliente = {
  nome: string; telefone: string; endereco: string; bairro: string;
  compras: number; criado: number; ultimaCompra: number | null; entregaAtiva: string | null;
};
export type Entrega = {
  id: string; cliente: string; fone: string; endereco: string; bairro: string;
  lat: number; lng: number; moto: string; status: "fila" | "caminho" | "entregue" | "cancelada";
  obs: string; criado: number; aceitaEm: number | null; saiuEm: number | null; fimEm: number | null; ordem: number;
};
export type Pos = { lat: number; lng: number; t: number };

export const db = () => getStore({ name: "meugas", consistency: "strong" });

export const json = (dados: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
export const erro = (msg: string, status = 400) => json({ erro: msg }, status);

export const aleatorio = (n: number) => {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
};

export const texto = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Telefone brasileiro: só dígitos, sem o 55 do país. Aceita 10 ou 11 dígitos (DDD + número).
export const fone = (v: unknown): string | null => {
  let d = String(v ?? "").replace(/\D/g, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11 && d[2] !== "9") return null;
  return d.length === 10 || d.length === 11 ? d : null;
};

export const motosPadrao = (): Moto[] => [1, 2, 3, 4].map((n) => ({ id: String(n), nome: "Moto " + n }));

const CONFIG_PADRAO = (): Config => ({
  empresa: "Meu Gás", whatsapp: "", preco: "", horario: "", cidade: "", loja: null,
  motos: motosPadrao(), chaveEntregador: aleatorio(16),
});

export async function lerConfig(): Promise<Config> {
  const s = db();
  const c = (await s.get("config", { type: "json" })) as Config | null;
  if (c) return { ...CONFIG_PADRAO(), ...c };
  const novo = CONFIG_PADRAO();
  const r = await s.setJSON("config", novo, { onlyIfNew: true });
  if (r.modified) return novo;
  return ((await s.get("config", { type: "json" })) as Config) || novo;
}
export const salvarConfig = (c: Config) => db().setJSON("config", c);

// Parte da configuração que qualquer pessoa pode ver (sem chaves).
export const configPublica = (c: Config) => ({
  empresa: c.empresa, whatsapp: c.whatsapp, preco: c.preco, horario: c.horario, cidade: c.cidade,
  loja: c.loja, motos: c.motos,
});

const iguais = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const chaveAdmin = () => Netlify.env.get("ADMIN_CHAVE") || "";
export const ehAdmin = (k: unknown) => {
  const a = chaveAdmin();
  return !!a && typeof k === "string" && iguais(k, a);
};

// Dia no horário de Brasília (UTC-3), para o relatório "entregas de hoje".
export const diaDe = (t: number) => new Date(t - 3 * 3600_000).toISOString().slice(0, 10);

export async function marcarVersao(moto: string) {
  await db().set("ver/" + moto, String(Date.now()));
}
export async function versao(moto: string) {
  return Number((await db().get("ver/" + moto)) || 0);
}

export async function lerCliente(f: string) {
  return (await db().get("cli/" + f, { type: "json" })) as Cliente | null;
}
export async function salvarCliente(c: Cliente) {
  await db().setJSON("cli/" + c.telefone, c);
  const s = db();
  const r = ((await s.get("recentes", { type: "json" })) as string[] | null) || [];
  const nova = [c.telefone, ...r.filter((x) => x !== c.telefone)].slice(0, 30);
  await s.setJSON("recentes", nova);
}

export async function lerEntrega(id: string) {
  if (!/^[a-z0-9]{4,20}$/.test(id)) return null;
  return (await db().get("ent/" + id, { type: "json" })) as Entrega | null;
}
export async function salvarEntrega(e: Entrega) {
  const s = db();
  await s.setJSON("ent/" + e.id, e);
  if (e.status === "fila" || e.status === "caminho") await s.set("ativa/" + e.id, e.moto);
  else await s.delete("ativa/" + e.id);
  await marcarVersao(e.moto);
}

export async function entregasAtivas(): Promise<Entrega[]> {
  const s = db();
  const { blobs } = await s.list({ prefix: "ativa/" });
  const lista = await Promise.all(blobs.map((b) => lerEntrega(b.key.slice(6))));
  return (lista.filter(Boolean) as Entrega[])
    .filter((e) => e.status === "fila" || e.status === "caminho")
    .sort(ordenar);
}
export async function entregasDoDia(dia: string): Promise<Entrega[]> {
  const { blobs } = await db().list({ prefix: "dia/" + dia + "/" });
  const lista = await Promise.all(blobs.map((b) => lerEntrega(b.key.split("/").pop() || "")));
  return (lista.filter(Boolean) as Entrega[]).sort((a, b) => a.criado - b.criado);
}
// "a caminho" primeiro, depois a ordem da fila
export const ordenar = (a: Entrega, b: Entrega) =>
  (a.status === "caminho" ? 0 : 1) - (b.status === "caminho" ? 0 : 1) || a.ordem - b.ordem || a.criado - b.criado;

export async function lerPos(moto: string) {
  return (await db().get("pos/" + moto, { type: "json" })) as Pos | null;
}

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r;
  const q = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(q));
};

// Reordena a fila da moto pelo vizinho mais próximo, a partir da posição da moto (ou da loja).
export async function otimizar(moto: string, cfg: Config) {
  const minhas = (await entregasAtivas()).filter((e) => e.moto === moto);
  if (minhas.length < 2) return;
  const pos = (await lerPos(moto)) || cfg.loja;
  const caminho = minhas.filter((e) => e.status === "caminho");
  let resto = minhas.filter((e) => e.status !== "caminho");
  const ordem: Entrega[] = [...caminho];
  let atual: { lat: number; lng: number } | null = caminho[caminho.length - 1] || pos || null;
  while (resto.length) {
    let i = 0;
    if (atual) {
      let melhor = Infinity;
      resto.forEach((e, j) => { const d = km(atual!, e); if (d < melhor) { melhor = d; i = j; } });
    }
    const e = resto.splice(i, 1)[0];
    ordem.push(e); atual = e;
  }
  const base = Date.now();
  let mudou = false;
  for (let i = 0; i < ordem.length; i++) {
    const e = ordem[i];
    if (e.ordem !== base + i) { e.ordem = base + i; await db().setJSON("ent/" + e.id, e); mudou = true; }
  }
  if (mudou) await marcarVersao(moto);
}

// Fecha a entrega: tira da fila, limpa o "acompanhar" do cliente e, se entregue, conta a compra.
export async function finalizar(e: Entrega, status: "entregue" | "cancelada") {
  e.status = status; e.fimEm = Date.now();
  await salvarEntrega(e);
  if (e.fone) {
    const c = await lerCliente(e.fone);
    if (c) {
      if (c.entregaAtiva === e.id) c.entregaAtiva = null;
      if (status === "entregue") { c.compras = (c.compras || 0) + 1; c.ultimaCompra = Date.now(); }
      await salvarCliente(c);
    }
  }
}

export async function lerCorpo(req: Request): Promise<Record<string, any>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    return {};
  }
}

export const clientePublico = (c: Cliente) => ({
  nome: c.nome, telefone: c.telefone, endereco: c.endereco, bairro: c.bairro, compras: c.compras,
});
