// /api/ent
//   GET  ?id=<entrega>[&leve=1]  acompanhamento do cliente (público, só com o código da entrega)
//   POST {k, acao, ...}          app do motoboy (k = chave dos entregadores ou senha do dono)
import type { Config } from "@netlify/functions";
import {
  db, ehAdmin, entregasAtivas, erro, finalizar, json, lerConfig, lerCorpo, lerEntrega, lerPos,
  marcarVersao, otimizar, salvarEntrega, versao, type Entrega,
} from "../lib/core.mts";

const POS_VALIDA_MS = 10 * 60_000; // posição com mais de 10 min não aparece para o cliente

async function acompanhar(url: URL) {
  const e = await lerEntrega(url.searchParams.get("id") || "");
  if (!e) return erro("Entrega não encontrada.", 404);
  const aberta = e.status === "fila" || e.status === "caminho";
  const [pos, v] = aberta ? await Promise.all([lerPos(e.moto), versao(e.moto)]) : [null, 0];
  const agora = Date.now();
  const fresca = pos && agora - pos.t < POS_VALIDA_MS ? pos : null;
  const base = {
    status: e.status, v,
    posicao: fresca ? { lat: fresca.lat, lng: fresca.lng } : null,
    idade: fresca ? Math.max(0, agora - fresca.t) : null,
  };
  if (url.searchParams.get("leve")) return json(base);
  const cfg = await lerConfig();
  const moto = cfg.motos.find((m) => m.id === e.moto);
  let antes: { lat: number; lng: number }[] = [];
  if (aberta && e.status === "fila") {
    const fila = (await entregasAtivas()).filter((x) => x.moto === e.moto);
    const i = fila.findIndex((x) => x.id === e.id);
    // outras paradas antes da sua: só posição aproximada (~100 m), nunca nome ou endereço
    antes = fila.slice(0, Math.max(0, i)).map((x) => ({ lat: +x.lat.toFixed(3), lng: +x.lng.toFixed(3) }));
  }
  return json({
    ...base,
    destino: { lat: e.lat, lng: e.lng },
    cliente: e.cliente.split(" ")[0],
    endereco: e.endereco,
    naFrente: antes.length,
    antes,
    moto: { id: e.moto, nome: moto ? moto.nome : "Moto " + e.moto },
    loja: cfg.loja ? { lat: cfg.loja.lat, lng: cfg.loja.lng } : null,
  });
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : NaN);

async function motoboy(req: Request) {
  const b = await lerCorpo(req);
  const cfg = await lerConfig();
  if (!(ehAdmin(b.k) || (typeof b.k === "string" && b.k === cfg.chaveEntregador)))
    return erro("Acesso negado.", 401);
  const motoOk = (m: unknown) => typeof m === "string" && cfg.motos.some((x) => x.id === m);
  const pegar = async (): Promise<Entrega | null> => lerEntrega(String(b.id || ""));

  switch (b.acao) {
    case "config":
      return json({ empresa: cfg.empresa, motos: cfg.motos });
    case "lista":
      return json({ entregas: await entregasAtivas() });
    case "versao":
      return json({ v: motoOk(b.moto) ? await versao(b.moto) : 0 });
    case "gps": {
      const lat = num(b.lat), lng = num(b.lng);
      if (!motoOk(b.moto)) return erro("Essa moto não existe mais. Escolha a sua moto de novo.", 400);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return erro("Posição inválida.", 400);
      await db().setJSON("pos/" + b.moto, { lat, lng, t: Date.now() });
      return json({ ok: true, v: await versao(b.moto) });
    }
    case "motos": {
      const out: Record<string, unknown> = {};
      await Promise.all(cfg.motos.map(async (m) => { const p = await lerPos(m.id); if (p) out[m.id] = p; }));
      return json({ motos: out });
    }
    case "aceitar": {
      const e = await pegar();
      if (!e) return erro("Entrega não encontrada.", 404);
      if (!e.aceitaEm) { e.aceitaEm = Date.now(); await salvarEntrega(e); }
      return json({ ok: true });
    }
    case "status": {
      const e = await pegar();
      if (!e) return erro("Entrega não encontrada.", 404);
      if (b.status === "caminho") {
        if (e.status === "fila") { e.status = "caminho"; e.saiuEm = Date.now(); if (!e.aceitaEm) e.aceitaEm = e.saiuEm; await salvarEntrega(e); }
      } else if (b.status === "entregue" || b.status === "cancelada") {
        if (e.status === "fila" || e.status === "caminho") await finalizar(e, b.status);
      } else return erro("Situação inválida.");
      return json({ ok: true });
    }
    case "otimizar":
      if (motoOk(b.moto)) await otimizar(b.moto, cfg);
      return json({ ok: true });
    case "mover": {
      const e = await pegar();
      if (!e) return erro("Entrega não encontrada.", 404);
      if (!motoOk(b.moto)) return erro("Moto inválida.");
      const antiga = e.moto;
      if (antiga !== b.moto) {
        e.moto = b.moto; e.ordem = Date.now(); e.aceitaEm = null;
        if (e.status === "caminho") e.status = "fila";
        await salvarEntrega(e);
        await marcarVersao(antiga);
      }
      return json({ ok: true });
    }
    default:
      return erro("Ação desconhecida.");
  }
}

export default async (req: Request) => {
  if (req.method === "GET") return acompanhar(new URL(req.url));
  return motoboy(req);
};

export const config: Config = { path: "/api/ent", method: ["GET", "POST"] };
