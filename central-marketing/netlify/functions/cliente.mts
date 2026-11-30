// Portal do cliente: /api/cliente  {m: marca, t: token, acao: "ver" | "aprovar" | "alteracoes", id, comentario}
// O cliente só vê a própria marca, sem senha: o link secreto (token) é a chave.
import type { Config } from "@netlify/functions";
import { db, erro, json, lerCorpo, lerMarca, lerPost, listar, textoLongo, tokenOk, type Post } from "../lib/core.mts";

const publico = (p: Post) => ({
  id: p.id, titulo: p.titulo, legenda: p.legenda, hashtags: p.hashtags, redes: p.redes, formato: p.formato,
  midias: p.midias, quando: p.quando, status: p.status, aprovacao: p.aprovacao, comentarioCliente: p.comentarioCliente,
});

export default async (req: Request) => {
  const b = await lerCorpo(req);
  const m = await lerMarca(String(b.m || ""));
  if (!tokenOk(m, b.t)) return erro("Link inválido ou trocado. Peça um link novo à agência.", 403);
  const marca = m!;

  if (b.acao === "ver") {
    const posts = (await listar<Post>(`post/${marca.id}/`)).filter((p) => p.status !== "rascunho");
    const ha30 = Date.now() - 30 * 864e5;
    return json({
      marca: { nome: marca.nome, cor: marca.cor, logo: marca.logo, exigeAprovacao: marca.exigeAprovacao },
      posts: posts.filter((p) => p.aprovacao === "pendente" || p.aprovacao === "alteracoes" || (p.quando || 0) >= ha30)
        .sort((a, c) => (a.quando || 0) - (c.quando || 0)).map(publico),
    });
  }

  if (b.acao === "aprovar" || b.acao === "alteracoes") {
    const p = await lerPost(marca.id, String(b.id || ""));
    if (!p || p.status === "rascunho") return erro("Post não encontrado.", 404);
    const coment = textoLongo(b.comentario, 1000);
    if (b.acao === "alteracoes" && !coment) return erro("Escreva o que precisa mudar.");
    p.aprovacao = b.acao === "aprovar" ? "aprovado" : "alteracoes";
    p.comentarioCliente = coment;
    p.historico.push({ t: Date.now(), quem: "cliente", txt: b.acao === "aprovar" ? "Aprovado" + (coment ? ": " + coment : "") : "Pediu alterações: " + coment });
    p.historico = p.historico.slice(-30);
    await db().setJSON(`post/${marca.id}/${p.id}`, p);
    return json({ post: publico(p) });
  }
  return erro("Ação desconhecida.");
};

export const config: Config = { path: "/api/cliente", method: ["POST"] };
