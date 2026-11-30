// Limpeza diária: apaga histórico de trajeto e alertas com mais de RETENCAO_DIAS (padrão 90),
// sessões e links vencidos e aparelhos desconhecidos parados há mais de 30 dias.
import type { Config } from "@netlify/functions";
import { db, diaDe, lerJSON } from "../lib/core.mts";

export default async () => {
  const s = db();
  const dias = Number(Netlify.env.get("RETENCAO_DIAS")) || 90;
  const corte = Date.now() - dias * 86400_000, diaCorte = diaDe(corte);
  let n = 0;
  for (const x of (await s.list({ prefix: "h/" })).blobs) {
    const dia = x.key.split("/")[2];
    if (dia && dia < diaCorte) { await s.delete(x.key); n++; }
  }
  for (const x of (await s.list({ prefix: "al/" })).blobs) {
    const t = Number(x.key.split("/")[2]?.split("-")[0]);
    if (t && t < corte) { await s.delete(x.key); n++; }
  }
  for (const p of ["ses/", "lnk/"]) for (const x of (await s.list({ prefix: p })).blobs) {
    const v = await lerJSON<{ exp: number }>(x.key);
    if (!v || v.exp < Date.now()) { await s.delete(x.key); n++; }
  }
  for (const x of (await s.list({ prefix: "novo/" })).blobs) {
    const v = await lerJSON<{ t: number }>(x.key);
    if (!v || v.t < Date.now() - 30 * 86400_000) { await s.delete(x.key); n++; }
  }
  console.log("limpeza: apagados", n);
};

export const config: Config = { schedule: "23 6 * * *" }; // 03:23 em Brasília
