---
name: boletos-conferencia-armazem-roni
description: Use sempre que o Roni falar de boletos, contas a pagar, multa, juros, mora, instrução do boleto, valor pago, "mês a mês", ou da aba Conferência / faixa "nota(s) para conferir" do sistema Armazém do Roni (claude.ai/artifact/Co9F1dJ5oFm6U1zCtuAV4m). Também quando ele mandar foto ou PDF de boleto, pedir para corrigir boletos já pagos, ou reclamar que juros/multa não batem com o banco.
---

# Boletos e Conferência — Armazém do Roni

O Roni quer que o sistema siga **ao pé da letra** a instrução escrita em cada boleto (cada fornecedor/banco tem a sua) e que a Conferência nunca "volte" sozinha. Ele não quer cadastrar nada na mão: Claude faz.

Sistema: artifact `https://claude.ai/artifact/Co9F1dJ5oFm6U1zCtuAV4m` (ler com Artifact `read`, dados com ArtifactData na coleção `store`). Mudança de código segue a skill `sistema-e-apps-com-opus-roni` (Opus) e é testada numa cópia com os dados reais (Playwright com `window.claude.use("db")` simulado, entrando com `sessionStorage rl_op = op_roni`) antes de publicar.

## 1. Boletos: regra de cálculo (já implementada)

Cada boleto guarda `regra` = `{ multaTipo: "pct"|"valor", multa, jurosTipo: "mes"|"dia"|"valorDia", juros, carencia, jurosApos, texto, em }`. Sem `regra` no boleto, vale a regra do fornecedor (`window.__regraForn`, pelo nome normalizado). Sem nenhuma, o sistema mostra **ESTIMADO** (2% + 1% a.m.) e o aviso "⚠ Falta a instrução deste boleto".

Como o banco calcula (e o sistema também):
- Venceu em sábado/domingo/feriado → paga sem acréscimo no 1º dia útil.
- Dias de atraso contam da data escrita no boleto.
- `carencia`: até N dias não cobra nada.
- Multa: % do valor (ou R$ fixo), uma vez.
- Mora: começa em `vencimento + jurosApos` (nunca antes do 1º dia útil). O valor por dia é arredondado em centavos e multiplicado pelos dias (é o "R$ X,XX AO DIA" impresso no boleto).
- Instrução em R$ ("MULTA DE ..... 17,08", "MORA DE R$ ..... 2,82 AO DIA") vira % do valor daquele boleto, para valer nos outros boletos do fornecedor. "APOS dd/mm COBRAR MORA" vira `jurosApos` (dias depois do vencimento).

## 2. Onde buscar a instrução (fazer sozinho, nessa ordem)

1. Gmail: PDFs de boleto (`has:attachment filename:pdf <fornecedor>`, "boletos a vencer", "2ª via"). Ler com `pdftotext -layout`, bloco "Instruções".
2. Fotos de boleto que o Roni mandar na conversa.
3. Comprovantes de pagamento (Stone "Seu pagamento foi finalizado", ou outros bancos) dão o valor REAL pago. Servem para conferir a regra e corrigir `valorPago`.
4. Só se nada existir: pedir ao Roni em uma frase uma foto da parte "Instruções" de um boleto de cada fornecedor que faltar.

**Sempre validar** a regra contra pagamentos reais já registrados antes de aplicar. Se não bater, a data registrada pode ser a do lançamento e não a do banco (ex.: pagamento no sábado que só saiu na segunda). Avise isso em vez de mudar a regra.

## 3. Aplicar e corrigir para trás

- Gravar `regra` em todos os boletos do fornecedor (pagos e em aberto). Via tela: 📝 Instrução → "Usar para todos" + "Corrigir também os já pagos". Ou direto no `store/boletos` com ArtifactData (ler a versão, `set` com `if_version`, trocar `rev` por um texto novo).
- Boleto pago corrigido: guardar `valorPagoAntes`, novo `valorPago` e `jurosPelaInstrucao: <data>`. Se `doCaixa`, corrigir o movimento em `caixaMov` com o mesmo `boletoId`.
- **Não mexer** em `valorPago` que veio de comprovante/valor digitado que já bate com a regra. Os gerados pela correção automática antiga têm `jurosCorrigido: true` e podem ser recalculados.

Regras já confirmadas:
| Fornecedor | Banco | Instrução | Fonte |
|---|---|---|---|
| Riberbão Atacado | Itaú | multa 2% após o vencimento; mora 0,33% ao dia a partir do 2º dia (`jurosApos: 1`) | 2ª via 200375C no e-mail; bateu com 5 pagamentos reais |

Acrescente nesta tabela cada fornecedor novo que for confirmado. Ainda faltam (dez/2026): Leal Dutra, Churrasqueiras WJ, Pet2Pet, A F Ribeiro, Plasmar, Poliplast, Repacar, Hidrotec, Alves Atacadão, fornecedor arame/eletrodo.

## 4. Telas de boletos

Botões: Todos os boletos · Resumo por dia · Por fornecedor · Por data · **📆 Mês a mês**. O "Mês a mês" agrupa pelo mês do vencimento e mostra total, em aberto, pagos, vencidos e juros pagos. O mês atual já vem aberto. Manter todas essas visões em qualquer mudança.

## 5. Conferência (faixa "nota(s) para conferir")

Causa antiga: a marca de conferido ficava só no cadastro do produto (`conf`/`pendConf`), e outra tela salvando produtos por cima apagava a marca. Correção: o registro separado `store/confFeitas`, `value[chaveNota][produtoId] = "<data base36>"` (ou "-<data>" se desmarcado; vale o mais novo). Ele só soma e é lido a cada 30 s. `confJaConferido` consulta esse registro primeiro.
- Se a faixa voltar: rodar a mesma conta de `confNotasPendentes` nos dados reais, ver quais notas/itens aparecem e marcá-los em `store/confFeitas`. Nunca zerar produtos.
- Qualquer tela nova de conferir tem que chamar `confRegMarcar(...)`.

## Como responder ao Roni

Curto, em português simples, "Roni" com I. Dizer o que mudou, o que foi conferido com dado real, o que ainda falta e o mínimo que ele precisa fazer (normalmente: F5 nas telas abertas). Mandar o link do sistema.
