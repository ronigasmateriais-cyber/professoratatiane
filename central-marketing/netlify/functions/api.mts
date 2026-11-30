// POST /api/painel {k: senha, acao, ...}: tudo o que o painel da agência faz.
import type { Config } from "@netlify/functions";
import {
  aleatorio, db, dia, ehAdmin, erro, ID, json, lerCorpo, lerMarca, lerPost, listar, num, redes, texto, textoLongo,
  type Camp, type Kw, type Marca, type Post,
} from "../lib/core.mts";

const FORMATOS = ["imagem", "carrossel", "video", "texto", "story", "reels"];
const PLATAFORMAS = ["google", "meta", "tiktok", "outra"];

function montarMarca(d: Record<string, any>, antiga: Marca | null): Marca {
  const cor = /^#[0-9a-fA-F]{6}$/.test(d.cor) ? d.cor : antiga?.cor || "#2563eb";
  return {
    id: antiga?.id || aleatorio(10),
    nome: texto(d.nome, 60) || "Sem nome",
    setor: texto(d.setor, 80), tom: texto(d.tom, 200), publico: texto(d.publico, 200),
    cor, logo: texto(d.logo, 300), site: texto(d.site, 200), cidade: texto(d.cidade, 80),
    contato: texto(d.contato, 60), whatsapp: String(d.whatsapp ?? "").replace(/\D/g, "").slice(0, 13),
    email: texto(d.email, 120), redes: redes(d.redes), exigeAprovacao: !!d.exigeAprovacao,
    token: antiga?.token || aleatorio(20), criado: antiga?.criado || Date.now(),
  };
}

async function apagarPrefixo(p: string) {
  const s = db();
  const { blobs } = await s.list({ prefix: p });
  await Promise.all(blobs.map((b) => s.delete(b.key)));
}

export default async (req: Request) => {
  const b = await lerCorpo(req);
  if (!process.env.ADMIN_CHAVE) return erro("Falta configurar a senha ADMIN_CHAVE na Netlify.", 500);
  if (!ehAdmin(b.k)) return erro("Senha errada.", 401);
  const s = db();
  const marcaId = String(b.marca || "");

  switch (b.acao) {
    case "entrar":
      return json({ ok: true });

    // ---------- Marcas ----------
    case "marcas": {
      let marcas = await listar<Marca>("marca/");
      if (!marcas.length) {
        // Primeira vez: já deixa as lojas cadastradas
        marcas = [
          { nome: "Roni Materiais", setor: "material de construção", cor: "#e11d48", redes: ["instagram", "facebook", "google"] },
          { nome: "Roni Gás", setor: "gás de cozinha", cor: "#2563eb", redes: ["instagram", "facebook", "google", "whatsapp"] },
          { nome: "Tim Store", setor: "loja de celular", cor: "#1d4ed8", redes: ["instagram", "facebook", "google"] },
        ].map((d) => montarMarca(d, null));
        await Promise.all(marcas.map((m) => s.setJSON("marca/" + m.id, m)));
      }
      const posts = await listar<Post>("post/");
      const agora = Date.now(), semana = agora + 7 * 864e5;
      const resumo = marcas.sort((a, c) => a.nome.localeCompare(c.nome)).map((m) => {
        const p = posts.filter((x) => x.marca === m.id);
        return {
          ...m,
          rascunhos: p.filter((x) => x.status === "rascunho").length,
          semana: p.filter((x) => x.status === "agendado" && x.quando && x.quando >= agora && x.quando <= semana).length,
          pendentes: p.filter((x) => x.aprovacao === "pendente").length,
          alteracoes: p.filter((x) => x.aprovacao === "alteracoes").length,
          atrasados: p.filter((x) => x.status === "agendado" && x.quando && x.quando < agora).length,
        };
      });
      return json({ marcas: resumo });
    }
    case "salvarMarca": {
      const antiga = b.id ? await lerMarca(String(b.id)) : null;
      if (b.id && !antiga) return erro("Marca não encontrada.", 404);
      const m = montarMarca(b.dados || {}, antiga);
      await s.setJSON("marca/" + m.id, m);
      return json({ marca: m });
    }
    case "novoLinkCliente": {
      const m = await lerMarca(marcaId);
      if (!m) return erro("Marca não encontrada.", 404);
      m.token = aleatorio(20);
      await s.setJSON("marca/" + m.id, m);
      return json({ marca: m });
    }
    case "apagarMarca": {
      const m = await lerMarca(marcaId);
      if (!m) return erro("Marca não encontrada.", 404);
      if (b.confirma !== m.nome) return erro("Digite o nome da marca para confirmar.");
      await Promise.all([apagarPrefixo(`post/${m.id}/`), apagarPrefixo(`kw/${m.id}/`), apagarPrefixo(`camp/${m.id}/`)]);
      await s.delete("marca/" + m.id);
      return json({ ok: true });
    }

    // ---------- Posts ----------
    case "posts": {
      if (!marcaId) return json({ posts: await listar<Post>("post/") });
      if (!ID.test(marcaId)) return erro("Marca inválida.");
      return json({ posts: await listar<Post>(`post/${marcaId}/`) });
    }
    case "salvarPost": {
      const m = await lerMarca(marcaId);
      if (!m) return erro("Marca não encontrada.", 404);
      const d = b.dados || {};
      const antigo = b.id ? await lerPost(m.id, String(b.id)) : null;
      if (b.id && !antigo) return erro("Post não encontrado.", 404);
      const quando = d.quando ? Number(new Date(d.quando)) : null;
      if (d.quando && !isFinite(quando as number)) return erro("Data inválida.");
      const midias = (Array.isArray(d.midias) ? d.midias : []).filter((x: unknown) => typeof x === "string" && /^[a-z0-9]{6,24}$/.test(x)).slice(0, 10);
      const agora = Date.now();
      const p: Post = {
        id: antigo?.id || aleatorio(12), marca: m.id,
        titulo: texto(d.titulo, 100), legenda: textoLongo(d.legenda, 2200), hashtags: texto(d.hashtags, 500),
        redes: redes(d.redes), formato: FORMATOS.includes(d.formato) ? d.formato : midias.length > 1 ? "carrossel" : "imagem",
        midias, quando: quando || null,
        status: antigo?.status === "publicado" && d.status !== "agendado" ? "publicado" : quando ? "agendado" : "rascunho",
        aprovacao: antigo?.aprovacao || "nao_precisa", comentarioCliente: antigo?.comentarioCliente || "",
        historico: antigo?.historico || [], criado: antigo?.criado || agora, atualizado: agora,
      };
      if (d.status === "publicado") p.status = "publicado";
      // Marca que exige aprovação: post com data vai para o cliente aprovar (e volta para ele se foi editado)
      if (m.exigeAprovacao && p.quando && p.status !== "publicado") {
        const mudou = !antigo || antigo.legenda !== p.legenda || antigo.quando !== p.quando || antigo.midias.join() !== p.midias.join();
        if (!antigo || antigo.aprovacao !== "aprovado" || mudou) p.aprovacao = "pendente";
      }
      if (!p.quando && p.aprovacao === "pendente") p.aprovacao = "nao_precisa";
      p.historico.push({ t: agora, quem: "agência", txt: antigo ? "Post editado" : "Post criado" });
      p.historico = p.historico.slice(-30);
      await s.setJSON(`post/${m.id}/${p.id}`, p);
      return json({ post: p });
    }
    case "marcarPublicado": {
      const p = await lerPost(marcaId, String(b.id || ""));
      if (!p) return erro("Post não encontrado.", 404);
      p.status = "publicado";
      if (!p.quando) p.quando = Date.now();
      p.historico.push({ t: Date.now(), quem: "agência", txt: "Marcado como publicado" });
      await s.setJSON(`post/${p.marca}/${p.id}`, p);
      return json({ post: p });
    }
    case "duplicarPost": {
      const p = await lerPost(marcaId, String(b.id || ""));
      if (!p) return erro("Post não encontrado.", 404);
      const n: Post = { ...p, id: aleatorio(12), titulo: (p.titulo + " (cópia)").slice(0, 100), quando: null, status: "rascunho",
        aprovacao: "nao_precisa", comentarioCliente: "", historico: [{ t: Date.now(), quem: "agência", txt: "Duplicado" }],
        criado: Date.now(), atualizado: Date.now() };
      await s.setJSON(`post/${n.marca}/${n.id}`, n);
      return json({ post: n });
    }
    case "apagarPost": {
      if (!ID.test(marcaId) || !ID.test(String(b.id || ""))) return erro("Post inválido.");
      await s.delete(`post/${marcaId}/${b.id}`);
      return json({ ok: true });
    }

    // ---------- Palavras-chave ----------
    case "kws":
      if (!ID.test(marcaId)) return erro("Marca inválida.");
      return json({ kws: await listar<Kw>(`kw/${marcaId}/`) });
    case "salvarKw": {
      if (!(await lerMarca(marcaId))) return erro("Marca não encontrada.", 404);
      const termos = String(b.termos || b.termo || "").split(/\n/).map((t) => texto(t, 120)).filter(Boolean).slice(0, 50);
      if (!termos.length) return erro("Escreva a palavra-chave.");
      const novos: Kw[] = termos.map((termo) => ({ id: aleatorio(10), marca: marcaId, termo, url: texto(b.url, 200),
        volume: b.volume ? num(b.volume) : null, posicoes: [], criado: Date.now() }));
      await Promise.all(novos.map((k) => s.setJSON(`kw/${marcaId}/${k.id}`, k)));
      return json({ kws: novos });
    }
    case "posicaoKw": {
      const k = ID.test(marcaId) && ID.test(String(b.id || "")) ? ((await s.get(`kw/${marcaId}/${b.id}`, { type: "json" })) as Kw | null) : null;
      if (!k) return erro("Palavra-chave não encontrada.", 404);
      const d = dia(b.dia) || new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
      const pos = Math.round(num(b.posicao, 0, 101));
      k.posicoes = k.posicoes.filter((x) => x.d !== d);
      if (pos > 0) k.posicoes.push({ d, p: pos });
      k.posicoes.sort((a, c) => a.d.localeCompare(c.d));
      k.posicoes = k.posicoes.slice(-60);
      if (b.volume !== undefined) k.volume = b.volume === "" ? null : num(b.volume);
      await s.setJSON(`kw/${marcaId}/${k.id}`, k);
      return json({ kw: k });
    }
    case "apagarKw":
      if (!ID.test(marcaId) || !ID.test(String(b.id || ""))) return erro("Inválido.");
      await s.delete(`kw/${marcaId}/${b.id}`);
      return json({ ok: true });

    // ---------- Campanhas ----------
    case "camps":
      if (!ID.test(marcaId)) return erro("Marca inválida.");
      return json({ camps: await listar<Camp>(`camp/${marcaId}/`) });
    case "salvarCamp": {
      if (!(await lerMarca(marcaId))) return erro("Marca não encontrada.", 404);
      const d = b.dados || {};
      const antiga = b.id ? ((await s.get(`camp/${marcaId}/${b.id}`, { type: "json" })) as Camp | null) : null;
      const c: Camp = {
        id: antiga?.id || aleatorio(10), marca: marcaId, nome: texto(d.nome, 100) || "Campanha",
        plataforma: PLATAFORMAS.includes(d.plataforma) ? d.plataforma : "meta", objetivo: texto(d.objetivo, 100),
        orcamentoDia: num(d.orcamentoDia), status: ["ativa", "pausada", "encerrada"].includes(d.status) ? d.status : "ativa",
        inicio: dia(d.inicio) || "", lancamentos: antiga?.lancamentos || [], criado: antiga?.criado || Date.now(),
      };
      await s.setJSON(`camp/${marcaId}/${c.id}`, c);
      return json({ camp: c });
    }
    case "lancarCamp": {
      const c = ID.test(marcaId) && ID.test(String(b.id || "")) ? ((await s.get(`camp/${marcaId}/${b.id}`, { type: "json" })) as Camp | null) : null;
      if (!c) return erro("Campanha não encontrada.", 404);
      const d = dia(b.dia);
      if (!d) return erro("Escolha o dia.");
      c.lancamentos = c.lancamentos.filter((x) => x.d !== d);
      if (!b.remover) c.lancamentos.push({ d, gasto: num(b.gasto), cliques: Math.round(num(b.cliques)), impressoes: Math.round(num(b.impressoes)),
        conversoes: Math.round(num(b.conversoes)), receita: num(b.receita) });
      c.lancamentos.sort((a, x) => a.d.localeCompare(x.d));
      c.lancamentos = c.lancamentos.slice(-400);
      await s.setJSON(`camp/${marcaId}/${c.id}`, c);
      return json({ camp: c });
    }
    case "apagarCamp":
      if (!ID.test(marcaId) || !ID.test(String(b.id || ""))) return erro("Inválido.");
      await s.delete(`camp/${marcaId}/${b.id}`);
      return json({ ok: true });

    // ---------- Configuração (chave da Windsor) ----------
    case "config": {
      const c = ((await s.get("config", { type: "json" })) as { windsorKey?: string } | null) || {};
      const k = c.windsorKey || "";
      return json({ windsor: k ? "••••" + k.slice(-4) : "" });
    }
    case "salvarWindsor": {
      const k = String(b.chave || "").trim();
      if (k && !/^[A-Za-z0-9_-]{16,200}$/.test(k)) return erro("Essa chave não parece certa. Copie de novo, só o código.");
      const c = ((await s.get("config", { type: "json" })) as Record<string, unknown> | null) || {};
      await s.setJSON("config", { ...c, windsorKey: k });
      return json({ windsor: k ? "••••" + k.slice(-4) : "" });
    }

    // ---------- Cópia de segurança ----------
    case "backup": {
      const { blobs } = await s.list();
      const dados: Record<string, unknown> = {};
      for (const x of blobs) if (!x.key.startsWith("img/") && x.key !== "config") dados[x.key] = await s.get(x.key, { type: "json" });
      return json({ versao: 1, gerado: Date.now(), dados });
    }
    default:
      return erro("Ação desconhecida.");
  }
};

export const config: Config = { path: "/api/painel", method: ["POST"] };
