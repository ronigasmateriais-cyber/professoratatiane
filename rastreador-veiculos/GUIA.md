# Rastreador de veículos: guia

Sistema para vender monitoramento veicular por mensalidade. O dono cadastra clientes e veículos, o rastreador (ou um celular) manda a posição, e o cliente acompanha pelo celular.

| Quem | Endereço |
|---|---|
| Página de vendas | `https://SEU-SITE/` |
| Cliente | `https://SEU-SITE/entrar/` (WhatsApp + senha) |
| Dono | `https://SEU-SITE/entrar/#dono` (senha do dono = variável `ADMIN_CHAVE` na Netlify) |
| Celular como rastreador / simulador | `https://SEU-SITE/celular/?id=IDENTIFICADOR` |
| Link compartilhado | `https://SEU-SITE/v/...` (gerado pelo cliente, expira sozinho) |
| Endereço que recebe as posições | `https://SEU-SITE/gps` |

## O que o cliente tem
- Veículos ao vivo no mapa (andando, parado, sem sinal), velocidade, ignição, endereço aproximado.
- Trajeto de qualquer dia (últimos 90 dias): km rodados, velocidade máxima, tempo em movimento, paradas de 5 min ou mais e "replay" do caminho.
- Cerca virtual (alerta ao sair e ao voltar), alerta de velocidade, alerta de ignição (quando o rastreador informa).
- Link temporário para compartilhar a localização (1 h, 4 h, 24 h ou 3 dias).
- "Como chegar" pelo Google Maps; app na tela inicial do celular.

## O que o dono tem
- Receita mensal, clientes ativos, veículos com sinal, mensalidades vencidas.
- Cadastro de cliente com mensalidade e dia de vencimento; botão **Recebi pagamento** (empurra o vencimento um mês).
- Botão **Cobrar** no WhatsApp quando venceu; depois da tolerância (padrão 5 dias) o cliente perde o acesso sozinho. Também dá para **Bloquear** na mão. O rastreador continua gravando.
- **Mandar acesso**: gera senha e manda o login pronto no WhatsApp do cliente.
- **Ver como cliente**: abre o painel do cliente em outra aba, para suporte.
- **Aparelhos novos**: rastreador que mandou sinal mas não está cadastrado aparece ali para vincular.
- Mapa geral com todos os veículos. Planos da página de vendas editáveis em Configurações.

## Tipos de rastreador
1. **Celular** com o app gratuito Traccar Client: identificador = o do veículo; URL do servidor = `https://SEU-SITE/gps`.
2. **Rastreador de chip** (GT06, Suntech, Coban, Teltonika etc.): precisa do servidor gratuito Traccar numa VPS fazendo a ponte (passo a passo na aba **Instalação** do painel do dono). O Traccar repassa as posições para `/gps` com `forward.type = json`.
3. **Página /celular** do próprio site: só com a tela aberta. Tem botão de simular um veículo andando, bom para demonstrar.

## Técnico
- Netlify Functions (`netlify/functions`) + Netlify Blobs (loja `rastreio`). Sem banco externo.
- `gps.mts` aceita OsmAnd (GET/POST), JSON do Traccar Client novo, JSON de encaminhamento do servidor Traccar e o JSON da página /celular.
- `limpeza.mts` roda todo dia às 03:23 (Brasília) e apaga trajetos e alertas com mais de `RETENCAO_DIAS` (padrão 90), sessões e links vencidos.
- Senhas dos clientes com hash scrypt; 8 erros de senha bloqueiam 15 minutos.
