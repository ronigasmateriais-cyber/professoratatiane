// ===== CONFIGURAÇÃO DO GUARDIÃ (v5) =====
// Dá para mudar estes textos e números aqui mesmo, sem mexer no resto do sistema.

// Órgão responsável pelos dados (aparece no termo de consentimento e na política de privacidade)
var ORGAO_RESPONSAVEL = "Prefeitura Municipal de Serrana – Guarda Municipal";

// Onde a vítima pede informação ou a exclusão dos dados (além do botão "Apagar meus dados")
var CONTATO_PRIVACIDADE = "na sede da Guarda Municipal de Serrana ou pelo telefone 153";

// Versão do termo de consentimento. Se mudar o texto do termo, mude também a versão.
var TERMO_VERSAO = "1.0 de 29/11/2026";

// Dias que o áudio e o trajeto de uma ocorrência encerrada ficam guardados (só informativo:
// o apagamento real usa a variável RETENCAO_DIAS do Netlify, que também é 90 por padrão)
var DIAS_GUARDA_AUDIO = 90;

// Mostrar a foto da vítima no cadastro e nas telas da base e da viatura?
//   true  = mostra o campo e a foto
//   false = esconde (a foto não é pedida nem exibida)
var MOSTRAR_FOTO_VITIMA = true;

// Intervalo de atualização da base e da viatura (milissegundos)
var INTERVALO_ATUALIZACAO = 2000;

// Segundos sem conseguir avisar a base até a vítima ver a tela "NÃO CONSEGUI AVISAR A BASE"
var TEMPO_FALHA_SOS_S = 8;

// Segundos sem resposta do servidor até a base/viatura ver a faixa "SEM CONEXÃO"
var LIMITE_SEM_CONEXAO_S = 10;
