// Núcleo da Central de Marketing: dados no Netlify Blobs (loja "central").
// Chaves:
//   marca/<id>                 marca (cliente da agência)
//   post/<marca>/<id>          post do calendário
//   kw/<marca>/<id>            palavra-chave acompanhada (com histórico de posições)
//   camp/<marca>/<id>          campanha de anúncio (com lançamentos de resultados)
//   img/<id>                   imagem enviada (binário)
import { getStore } from "@netlify/blobs";
import { randomBytes, timingSafeEqual } from "node:crypto";

export type Marca = {
  id: string; nome: string; setor: string; tom: string; publico: string;
  cor: string; logo: string; site: string; cidade: string;
  contato: string; whatsapp: string; email: string;
  redes: string[]; exigeAprovacao: boolean; token: string; criado: number;
};
export type Aprovacao = "nao_precisa" | "pendente" | "aprovado" | "alteracoes";
export type Post = {
  id: string; marca: string; titulo: string; legenda: string; hashtags: string;
  redes: string[]; formato: "imagem" | "carrossel" | "video" | "texto" | "story" | "reels";
  midias: string[]; quando: number | null; // null = rascunho
  status: "rascunho" | "agendado" | "publicado";
  aprovacao: Aprovacao; comentarioCliente: string; historico: { t: number; quem: string; txt: string }[];
  criado: number; atualizado: number;
};
export type Kw = { id: string; marca: string; termo: string; url: string; volume: number | null; posicoes: { d: string; p: number }[]; criado: number };
export type Camp = {
  id: string; marca: string; nome: string; plataforma: "google" | "meta" | "tiktok" | "outra";
  objetivo: string; orcamentoDia: number; status: "ativa" | "pausada" | "encerrada"; inicio: string;
  lancamentos: { d: string; gasto: number; cliques: number; impressoes: number; conversoes: number; receita: number }[];
  criado: number;
};

export const db = () => getStore({ name: "central", consistency: "strong" });

export const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
export const erro = (msg: string, status = 400) => json({ erro: msg }, status);

export const aleatorio = (n: number) => {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
};
export const texto = (v: unknown, max: number) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, max);
export const textoLongo = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
export const num = (v: unknown, min = 0, max = 1e9) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  return isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
};
export const dia = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
export const ID = /^[a-z0-9]{6,24}$/;

export const REDES = ["instagram", "facebook", "tiktok", "google", "linkedin", "youtube", "whatsapp", "x"];
export const redes = (v: unknown) => (Array.isArray(v) ? v.filter((r) => REDES.includes(r)) : []);

const iguais = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const ehAdmin = (k: unknown) => {
  const a = process.env.ADMIN_CHAVE || "";
  return !!a && typeof k === "string" && iguais(k, a);
};
export const tokenOk = (m: Marca | null, t: unknown) => !!m && typeof t === "string" && iguais(t, m.token);

export async function lerCorpo(req: Request): Promise<Record<string, any>> {
  try { const b = await req.json(); return b && typeof b === "object" ? b : {}; } catch { return {}; }
}

export const lerMarca = async (id: string) => (ID.test(id) ? ((await db().get("marca/" + id, { type: "json" })) as Marca | null) : null);
export const lerPost = async (m: string, id: string) =>
  ID.test(m) && ID.test(id) ? ((await db().get(`post/${m}/${id}`, { type: "json" })) as Post | null) : null;

export async function listar<T>(prefixo: string): Promise<T[]> {
  const s = db();
  const { blobs } = await s.list({ prefix: prefixo });
  const itens = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }) as Promise<T | null>));
  return itens.filter(Boolean) as T[];
}
