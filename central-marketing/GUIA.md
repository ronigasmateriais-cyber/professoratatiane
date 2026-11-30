# Central de Marketing

Painel de agência para cuidar do marketing de várias marcas num lugar só.

## O que faz
- **Marcas**: cadastro de cada cliente (ramo, cidade, cor, logo, tom de voz, redes, WhatsApp).
- **Posts**: legenda com modelos prontos, hashtags, imagens/carrossel/vídeo, prévia, contador de caracteres por rede.
- **Calendário**: mês inteiro; clique no dia para criar post, arraste para mudar a data.
- **Aprovação do cliente**: link secreto sem senha (`/c/<marca>/<código>`); o cliente aprova ou pede alteração com comentário. Botão para mandar o link no WhatsApp.
- **Publicar agora**: copia a legenda e entrega as imagens (no celular abre o "compartilhar" direto para o Instagram/Facebook); depois marca como publicado.
- **Palavras-chave**: posição no Google com histórico, variação e gráfico.
- **Anúncios**: campanhas Google/Meta/TikTok; anota gasto, cliques e conversões do dia; calcula CPC, custo por conversão e ROAS.
- **Relatório mensal**: pronto para imprimir/PDF e resumo para mandar no WhatsApp.
- **Cópia de segurança** em Marcas.

## Configuração (Netlify)
- Pasta base: `central-marketing`
- Variável secreta `ADMIN_CHAVE` = senha do painel.
- Dados ficam no Netlify Blobs (loja `central`).

## Limite
A publicação automática direto nas redes precisa das chaves oficiais da Meta/Google/TikTok (aprovação de app). Por isso o botão "Publicar agora" prepara tudo e a pessoa só cola e publica.
