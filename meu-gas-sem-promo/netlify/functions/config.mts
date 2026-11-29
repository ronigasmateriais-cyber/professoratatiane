// GET /api/config: dados públicos da empresa (nome, WhatsApp, preço, horário, cidade, loja e motos).
// Fica guardado no cache da Netlify (não gasta função a cada visita); o painel limpa o cache ao salvar.
import type { Config } from "@netlify/functions";
import { configPublica, json, lerConfig } from "../lib/core.mts";

export default async () => {
  const c = await lerConfig();
  return json(configPublica(c), 200, {
    "cache-control": "public, max-age=0, must-revalidate",
    "netlify-cdn-cache-control": "public, durable, s-maxage=3600, stale-while-revalidate=60",
    "netlify-cache-tag": "config",
  });
};

export const config: Config = { path: "/api/config", method: ["GET"] };
