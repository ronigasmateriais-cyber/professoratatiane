# Guardiã no iPhone: o que o site faz e o que só um aplicativo faz

## O que a versão web (v4) já faz
- Botão SOS (segurar 2 segundos) e acionamento por **sacudir** o celular (com contagem de 5 s para cancelar).
- Manda a **localização ao vivo** (GPS com a precisão em metros) para a base e para a viatura.
- Manda a **foto e o nome do agressor** (e a foto da vítima, se ligada).
- **Grava o microfone** em trechos de 10 segundos e envia; a base e a viatura ouvem em ordem.
- Mantém a tela acesa durante o alerta e guarda tudo no celular se a internet cair, reenviando depois.
- Tudo isso funciona **enquanto o Guardiã estiver aberto na tela e o iPhone desbloqueado**.

## O que um site no iPhone NÃO consegue (limite da Apple)
- Gravar o microfone com a tela bloqueada ou com o app fechado.
- Perceber o chacoalhar com a tela apagada.
- Mandar o GPS com a tela bloqueada.
- Ligar a tela sozinho.

## O que só um aplicativo nativo de iPhone (App Store / TestFlight) consegue
- **GPS em segundo plano**, com a permissão "Sempre": continua mandando a localização com a tela bloqueada.
- **Continuar gravando o áudio com a tela bloqueada**, desde que a gravação tenha começado com o app aberto.
- **Notificação de alerta crítico** na base e na viatura, que toca **mesmo no modo silencioso**. Isso exige uma autorização especial que a Apple precisa aprovar.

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
