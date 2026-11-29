# Meu Gás — guia de uso

Aplicativo de pedido e entrega de gás: o cliente pede pelo WhatsApp e acompanha a moto no mapa, o motoboy recebe as entregas no celular e o dono controla tudo pelo painel.

Os endereços (troque `SEU-SITE` pelo endereço do seu site):

| Quem | Endereço |
|---|---|
| Cliente | `https://SEU-SITE/` |
| Dono (painel) | `https://SEU-SITE/painel/` (pede a senha do dono) |
| Motoboy | link gerado no painel, em **Link dos motoboys** ou em **Motos agora** |
| Este guia | `https://SEU-SITE/guia/` |

## 1. Primeiro acesso do dono

1. Abra `/painel/` e digite a **senha do dono**. Ela fica guardada só naquele aparelho. Para sair, use **Sair do painel neste aparelho**.
2. Abra **Configurações da empresa e das motos** e preencha:
   - **Nome da empresa**: aparece para os clientes. O padrão é "Meu Gás".
   - **WhatsApp de pedidos**: é para onde o botão "Pedir meu gás agora" manda o cliente. Enquanto ele estiver vazio, o botão mostra um aviso.
   - **Preço do gás de 13 kg** e **Horário de atendimento**: aparecem na tela do cliente.
   - **Cidade** (opcional): ajuda a achar os endereços no mapa. Se ficar vazia, nenhuma cidade aparece.
   - **Endereço da loja**: toque em **Achar no mapa** ou, estando na loja, em **Estou na loja agora**. É o centro dos mapas e o ponto de partida das motos. Sem loja marcada, o mapa começa na localização de cada aparelho.
   - **Motos**: já vem com Moto 1 a Moto 4. Você pode mudar os nomes, tirar motos ou tocar em **+ Adicionar moto** quantas vezes quiser.
3. Toque em **Salvar configurações**.

## 2. Motoboys

1. No painel, abra **Link dos motoboys** e toque em **Mandar no WhatsApp**. Também dá para mandar o link de uma moto específica em **Motos agora**: ele já abre com aquela moto escolhida.
2. O motoboy abre o link **no celular**, escolhe a moto dele e permite a **localização**.
3. Para virar um app na tela inicial:
   - **Android (Chrome)**: menu ⋮ e depois **Adicionar à tela inicial**.
   - **iPhone (Safari)**: **Compartilhar** e depois **Adicionar à Tela de Início**.
4. Durante as entregas, a tela do app deve ficar **aberta e ligada**. É assim que o cliente vê a moto andando.
5. Para cada entrega, o motoboy toca em:
   1. **Aceitar entrega**;
   2. **Saí para entrega**;
   3. **Entrega concluída** (duas vezes, para confirmar). A compra é registrada sozinha no cadastro do cliente.
6. Ele também pode **Passar para outra moto** ou **Cancelar entrega**.
7. Um motoboy saiu da empresa? No painel, toque em **Trocar o link dos motoboys** e mande o link novo para quem continua. O link antigo para de funcionar.

## 3. Clientes

1. O cliente abre o endereço do site, faz o cadastro (nome, WhatsApp e endereço) e toca em **Pedir meu gás agora**. Abre o WhatsApp da empresa com a mensagem pronta.
2. Ele pode colocar o site na tela do celular pelo botão **Colocar na tela do meu celular**.
3. Quando o pedido chega:
   1. o dono lança em **Nova entrega** (WhatsApp, nome, endereço e moto);
   2. toca em **Achar o endereço no mapa** e confere o ponto (se preciso, toca no mapa na casa certa);
   3. toca em **Criar entrega**;
   4. toca em **Mandar no WhatsApp** para enviar ao cliente o link de acompanhamento.
4. Pelo link, o cliente vê:
   - qual moto leva o gás;
   - quantas entregas faltam antes da dele;
   - a moto andando no mapa, a distância e o tempo estimado.
5. Se o cliente entrar no site com o WhatsApp dele, aparece também o botão **Acompanhar meu gás no mapa**.

## 4. Dia a dia no painel

- **Motos agora**: mostra o mapa com todas as motos, as entregas em aberto de cada uma e quantas cada moto entregou hoje. Ali você passa uma entrega para outra moto, marca como entregue ou cancela.
- **Registrar compra**: para vendas no balcão. As entregas concluídas pelo motoboy já contam sozinhas.
- **Clientes recentes**: tem o botão **Nova entrega**, que já preenche os dados do cliente.
- **Apagar dados**: apaga clientes e entregas, se quiser, até as configurações. É preciso digitar APAGAR e não dá para desfazer.

## 5. Dicas

- O GPS do motoboy é enviado no máximo a cada ~5 segundos, e só quando a moto anda. Isso economiza internet e o plano do servidor.
- O motoboy fica sem sinal? O app volta a mandar a posição sozinho quando a internet volta.
- Guarde a senha do dono em lugar seguro. Para trocá-la, peça a quem cuida do site (ela fica guardada na Netlify, na variável `ADMIN_CHAVE`).
