# Guardiã no iPhone: o que o site faz e o que só um aplicativo faz

## O que a versão web (v4) já faz
- Botão SOS (segurar 2 segundos) e acionamento por **sacudir** o celular (com contagem de 5 s para cancelar).
- Manda a **localização ao vivo** (GPS com a precisão em metros) para a base e para a viatura.
- Manda a **foto e o nome do agressor** (e a foto da vítima, se ligada).
- **Grava o microfone** em trechos de 10 segundos e envia; a base e a viatura ouvem em ordem.
- Mantém a tela acesa durante o alerta e guarda tudo no celular se a internet cair, reenviando depois.
- Tudo isso funciona **enquanto o Guardiã estiver aberto na tela e o iPhone desbloqueado**.

## Notificações com o app fechado (novo)
A base e a viatura recebem notificação de novo SOS e das mudanças importantes, e a vítima recebe o andamento ("viatura a caminho", "a viatura chegou", "atendimento encerrado"). Para isso, cada celular precisa tocar uma vez em **🔔 Ativar notificações**.

- **Android (Chrome):** a notificação chega **com o app fechado e a tela apagada**, igual a um aplicativo comum. Ela vibra, fica na tela até a pessoa tocar e, ao ser tocada, abre direto o alerta certo.
- **iPhone (iOS 16.4 ou mais novo, com o app na Tela de Início):** também chega com o app fechado e a tela apagada. No Safari comum, sem instalar, **não chega**: é preciso tocar em Compartilhar → **Adicionar à Tela de Início**, abrir pelo ícone e ativar por lá. O som segue o **modo silencioso** do iPhone: se ele estiver no silencioso, a notificação aparece mas não toca. O alerta crítico, que toca mesmo no silencioso, só existe no aplicativo nativo, com autorização especial da Apple.
- **Celular desligado de verdade:** a notificação não chega na hora; ela aparece quando o celular for ligado de novo (se for ligado em até 12 horas).

### Botão "Em serviço / De folga"
No topo da tela da viatura e da base há um botão grande:
- **🟢 EM SERVIÇO — recebendo ocorrências**: o celular recebe as notificações e a viatura manda a posição.
- **⚪ DE FOLGA — sem notificações**: o celular não recebe nada, a viatura para de mandar a posição e a base não consegue escolher essa viatura.

Basta tocar no botão para trocar. A base vê, na lista "Em serviço agora", quem está trabalhando e se as notificações estão ativas em cada celular.

## O que um site no iPhone NÃO consegue (limite da Apple)
- Gravar o microfone com a tela bloqueada ou com o app fechado.
- Perceber o chacoalhar com a tela apagada.
- Mandar o GPS com a tela bloqueada.
- Ligar a tela sozinho.

## O que só um aplicativo nativo de iPhone (App Store / TestFlight) consegue
- **GPS em segundo plano**, com a permissão "Sempre": continua mandando a localização com a tela bloqueada.
- **Continuar gravando o áudio com a tela bloqueada**, desde que a gravação tenha começado com o app aberto.
- **Notificação de alerta crítico** na base e na viatura, que toca **mesmo no modo silencioso** (a notificação comum o site já faz; o que falta é tocar no silencioso). Isso exige uma autorização especial que a Apple precisa aprovar.

## O que nem o aplicativo nativo consegue
- Funcionar com o celular **desligado**.
- **Ligar a tela sozinho**.
- Perceber o chacoalhar com o app **fechado de verdade** (encerrado pela usuária).

## A alternativa que já existe em todo iPhone
**SOS de Emergência**: apertar o botão lateral **5 vezes** seguidas (ou segurar o botão lateral junto com um botão de volume). O iPhone liga para a emergência e avisa os contatos de emergência com a localização. Vale ensinar isso para todas as atendidas.

## O que precisa para fazer o aplicativo nativo
1. Uma conta **Apple Developer** (US$ 99 por ano), no nome da prefeitura ou do Roni.
2. A gente monta o app com **Expo / React Native**, aproveitando **este mesmo servidor** (o mesmo back-end da v4). Nada do que foi feito agora se perde.
3. Testes pelo **TestFlight** (instala nos iPhones de teste sem passar pela loja) e, depois, publicação na App Store.
