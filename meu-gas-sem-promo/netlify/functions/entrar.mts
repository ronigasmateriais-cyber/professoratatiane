// POST /api/entrar: o cliente entra com o WhatsApp cadastrado.
import type { Config } from "@netlify/functions";
import { clientePublico, erro, fone, json, lerCliente, lerCorpo, lerEntrega } from "../lib/core.mts";

export default async (req: Request) => {
  const b = await lerCorpo(req);
  const tel = fone(b.telefone);
  const c = tel ? await lerCliente(tel) : null;
  if (!c) return erro("Não achei esse WhatsApp. Faça seu cadastro.", 404);
  let ativa: string | null = null;
  if (c.entregaAtiva) {
    const e = await lerEntrega(c.entregaAtiva);
    if (e && (e.status === "fila" || e.status === "caminho")) ativa = e.id;
  }
  return json({ telefone: c.telefone, cliente: clientePublico(c), entregaAtiva: ativa });
};

export const config: Config = { path: "/api/entrar", method: ["POST"] };
