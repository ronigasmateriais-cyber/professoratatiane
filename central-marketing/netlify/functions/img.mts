// Imagens dos posts.
//   POST /api/img          (cabeçalho x-chave: senha; corpo: o arquivo)  -> {id}
//   GET  /api/img/<id>     a imagem (o id é aleatório e difícil de adivinhar)
import type { Config, Context } from "@netlify/functions";
import { aleatorio, db, ehAdmin, erro, json } from "../lib/core.mts";

const TIPOS = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4"];
const MAX = 5_500_000;

export default async (req: Request, ctx: Context) => {
  const s = db();
  if (req.method === "GET") {
    const id = ctx.params.id || "";
    if (!/^[a-z0-9]{6,24}$/.test(id)) return new Response("Não encontrado", { status: 404 });
    const r = await s.getWithMetadata("img/" + id, { type: "arrayBuffer" });
    if (!r) return new Response("Não encontrado", { status: 404 });
    return new Response(r.data, {
      headers: { "content-type": String(r.metadata?.tipo || "image/jpeg"), "cache-control": "public, max-age=31536000, immutable" },
    });
  }
  if (!ehAdmin(req.headers.get("x-chave"))) return erro("Senha errada.", 401);
  const tipo = (req.headers.get("content-type") || "").split(";")[0];
  if (!TIPOS.includes(tipo)) return erro("Envie imagem (JPG, PNG, WEBP, GIF) ou vídeo MP4.");
  const dados = await req.arrayBuffer();
  if (!dados.byteLength) return erro("Arquivo vazio.");
  if (dados.byteLength > MAX) return erro("Arquivo grande demais (máximo 5 MB). Vídeos maiores: use um link.");
  const id = aleatorio(16);
  await s.set("img/" + id, dados, { metadata: { tipo } });
  return json({ id });
};

export const config: Config = { path: ["/api/img", "/api/img/:id"], method: ["GET", "POST"] };
