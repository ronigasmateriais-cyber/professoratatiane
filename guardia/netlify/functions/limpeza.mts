// Guardiã – apagamento automático diário (LGPD).
// Apaga o áudio e o trajeto (posições) das ocorrências encerradas há mais de
// RETENCAO_DIAS dias (padrão 90), os dados dos alertas de teste depois de 7 dias,
// cadastros recusados/desativados vencidos e registros de auditoria muito antigos.
import type { Config } from "@netlify/functions"
import { limparAntigos } from "./api.mts"

export default async () => {
  const r = await limparAntigos()
  console.log("Limpeza LGPD concluída", JSON.stringify(r))
}

export const config: Config = {
  // 06:17 UTC = 03:17 no horário de Brasília (UTC-3, sem horário de verão)
  schedule: "17 6 * * *",
}
