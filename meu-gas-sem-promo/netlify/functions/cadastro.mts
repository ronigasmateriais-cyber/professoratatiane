// POST /api/cadastro: o cliente cria o próprio cadastro.
import type { Config } from "@netlify/functions";
import { clientePublico, erro, fone, json, lerCliente, lerCorpo, salvarCliente, texto } from "../lib/core.mts";

export default async (req: Request) => {
  const b = await lerCorpo(req);
  if (b.site) return erro("Não foi possível cadastrar.", 400); // campo escondido (robô)
  const nome = texto(b.nome, 60), tel = fone(b.telefone);
  if (nome.length < 2 || !tel) return erro("Confira o nome e o WhatsApp (com DDD).");
  const ja = await lerCliente(tel);
  if (ja) return erro("Esse WhatsApp já tem cadastro. Toque em \"Já tenho cadastro\" para entrar.", 409);
  const c = {
    nome, telefone: tel, endereco: texto(b.endereco, 120), bairro: texto(b.bairro, 60),
    compras: 0, criado: Date.now(), ultimaCompra: null, entregaAtiva: null,
  };
  await salvarCliente(c);
  return json({ telefone: tel, cliente: clientePublico(c), entregaAtiva: null });
};

export const config: Config = { path: "/api/cadastro", method: ["POST"] };
