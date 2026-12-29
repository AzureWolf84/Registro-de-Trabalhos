# Histórico de versões

## 2.1.4
- Registro de atividade: informe início e término; o app calcula a duração e a mostra antes de registrar.
- Término antes do início é recusado, salvo virada de meia-noite com até 12 horas.
- Registros antigos que só têm a duração continuam como estavam.

## 2.1.3
- Tela E-mail: "Não vou enviar e-mail deste dia" tira um dia fechado das pendências sem marcá-lo como enviado; dá para voltar atrás. No Calendário, o mesmo para todos de uma vez.
- Ausência prevista que já passou não conta mais como dia por fechar.
- Marcar feriado ou atestado não trava mais quando há ausência anterior ainda não fechada.
- Tela Hoje avisa o e-mail que falta e abre o dia certo; no Calendário as listas de pendências ficam no alto.
- Cada tela nova abre no topo.

## 2.1.2 (2026-12-28)
- Texto digitado enquanto a tela Hoje era montada, como logo ao abrir o app, podia sumir. Agora texto, cursor e foco são preservados.
- Sem pasta de backup, a tela não é mais desenhada duas vezes na abertura.

## 2.1.1 (2026-12-28)
Auditoria completa do app. Correções:
- Aparelhos: alteração feita em um registro recém-recebido podia não voltar ao aparelho de origem, ou aparecer como conflito sem ser.
- Excluir a atividade criada por uma baixa devolve a pendência à lista, também quando ela tinha sido concluída no Tarefas-App.
- Relatório e dossiê continuam contando a pendência resolvida que depois foi apagada no Tarefas-App.
- Ausência anulada por correção não conta mais como ausência no relatório.
- E-mails antigos: e-mail com data impossível no assunto é avisado; dois dias com a mesma data no assunto são separados pela data de envio; resposta de terceiros não toma o lugar do registro; frase iniciada por "o" não vira subitem; textos em ANSI e Unicode são lidos.
- Tarefa com prazo impossível no backup é recusada sozinha, sem impedir a importação das outras.
- Planilha válida mesmo com texto muito longo. Campo do arquivo de backup com nome para leitor de tela.

## 2.1.0 (2026-12-28)
- E-mails antigos e entregas relevantes passam entre os aparelhos ligados. A sincronização continua desligada de fábrica.
- Mesmo dia importado de arquivos diferentes: fica o envio mais recente nos dois aparelhos.
- Apagar o histórico importado vale só para o aparelho onde foi apagado.
- As entregas relevantes também vão para a pasta de backup, e apagar o histórico limpa a cópia da pasta.

## 2.0.0 (2026-12-28)
- Relatório por semana, mês, semestre, ano ou período livre, em uma tela só, no lugar de Painel e Relatório mensal.
- Saídas em PDF, Excel com gráficos nativos, slides (.pptx) e CSV. Tudo é gerado no próprio aparelho.
- Entregas relevantes escolhidas por você, com sugestões. A marca não altera dias fechados.
- Evolução por dia, semana ou mês, tempo informado por categoria e pendências resolvidas no prazo.
- Relatório pessoal separado, com batidas, motivo real das ausências e atividades fora do horário.
- E-mails antigos (.msg, .eml ou texto) como histórico de consulta, sem se misturar aos registros. Uma conversa inteira em um arquivo é separada por dia.

## 1.13.0 (2026-12-28)
- PIN ao abrir e depois de um tempo sem uso, com código de recuperação e espera após cinco erros.
- Senha do backup: textos da pasta e arquivos saem cifrados (AES-256). Backup leve a cada fechamento e completo por semana.
- Uso em mais de um aparelho, desligado de fábrica: um é o principal e fecha os dias; os outros registram.
- Troca pela conta do Azure Den, se ligada lá e aqui, ou por arquivo cifrado. Fotos e arquivos ficam no aparelho de origem.
- Alteração nos dois aparelhos mostra as duas versões. Registro que chega depois do fechamento espera sua decisão.
- Aviso quando houver registros com mais de cinco anos. O app não apaga nada.

## 1.12.0 (2026-12-28)
- Ligação com o Tarefas-App no mesmo navegador, só para as categorias escolhidas. Em navegadores diferentes, por arquivo.
- Criar, editar e mover pendências aqui. Na baixa, o app pergunta se conclui também no Tarefas-App.
- Pendências em lista por prazo ou em quadro, com filtros. Atividade não concluída vira pendência ao fechar o dia.
- No e-mail, escolha das pendências a cada envio. As concluídas no Tarefas-App não entram mais.
- Aviso de pendências vencidas e do dia, e resumo para o Azure Den quando ele tem permissão.

## 1.11.0 (2026-12-28)
- E-mail com resumo de uma linha e sem códigos técnicos, que ficam só no dossiê.
- A cada envio: formato (tabela, tabela por categoria ou lista), tarefas, miniaturas e quais arquivos vão em anexo.
- Baixar e-mail pronto (.eml), com destinatários, assunto, corpo, miniaturas e anexos. O app guarda o que gerou no envio.
- Dois dossiês: o da SSP e o pessoal, com batidas de ponto, atividades fora do horário e motivo real das ausências.
- Batidas lidas do Registro de Ponto no mesmo navegador, ou do arquivo de backup dele. Ficam só neste aparelho.

## 1.10.0 (2026-12-28)
- Fechamento pode ser desfeito por 10 minutos, antes de marcar o envio. O log guarda o fechamento e a reabertura.
- Dias esquecidos são fechados em ordem, num só passo, com justificativa para dias de trabalho sem registro.
- Férias e outras ausências por período, inclusive futuras; ausência parcial em dia com atividades; dez motivos.
- Motivos de saúde aparecem no e-mail e no dossiê só como ausência justificada.
- Feriados nacionais, do estado de São Paulo e de Santos no calendário, como sugestão.
- Jornada por dia da semana, com data de início, e ajuste para um dia só. Lembrete 15 minutos antes da saída.
- Retificação exige motivo. Cada edição guarda a versão anterior completa.

## 1.9.0 (2026-12-28)
- Evidência guardada no arquivo original, sem recompressão, com miniatura, legenda obrigatória e data da câmera.
- Fotos, PDF, Word, Excel, CSV, e-mails (.msg, .eml) e vídeos, sem limite de tamanho e com aviso.
- Anexar antes de registrar, arrastar, colar com Ctrl+V e câmera do tablet; visualizador com download do original.
- Dossiê com miniatura na atividade e anexo fotográfico: cada página de PDF vira imagem.
- Remover uma evidência apaga também a cópia na pasta de backup.

## 1.8.0 (2026-12-28)
- Hora em que fez e duração em cada atividade. O e-mail mostra a hora da execução e a do registro.
- Local, pessoas, prioridade e observação interna, que nunca sai no e-mail nem no dossiê; vários documentos por atividade.
- Atalho com Desfazer, sugestões ao digitar, lista das mais usadas e rotinas que só entram quando confirmadas.
- Copiar para revisar no Copilot, ditado opcional por aparelho e atalhos de teclado (tecla ?).

## 1.7.0 (2026-12-28)
- Visual novo em azul e laranja, com tema claro e escuro, e seis telas no lugar de onze.
- Tela Hoje com o pátio do dia: cada atividade aparece no horário, sobre a jornada. Quatro indicadores e linha do tempo.
- Calendário do mês com a situação de cada dia e faixa dos últimos sete dias.
- "Selar" passou a se chamar "Fechar o dia"; a conferência explica em palavras o que mudou.
- Barra inferior no tablet e no celular; menu que recolhe no computador.

## 1.6.0 (2026-12-28)
- Sem imagens nem marca de empresa: o arquivo caiu de 660 KB para cerca de 150 KB.
- Nome do remetente em Configurações, fora do código.
- Jornada aceita minutos, como 08x17:30.
- Instalável como aplicativo e funciona sem internet.

## 1.5.0 (2026-12-28)
- Pasta de backup de outro registro, ou mais nova, não é mais sobrescrita.
- Gravações em fila única: fim de IDs repetidos e de eventos perdidos no log, inclusive com duas abas.
- Dias de ausência, anulações e o retrato do e-mail passam a ir para a pasta e para o backup JSON.
- O e-mail de um dia selado não muda mais quando as pendências mudam.
- Selos novos cobrem ausência e e-mail; a verificação completa confere o conteúdo das evidências e eventos apagados no fim do log.
- Rascunho e edição preservados ao trocar de tela; virada do dia com a aba aberta.
- Selar pela tela E-mail pede confirmação; diálogos próprios no lugar dos nativos.
- Importação e restauração conferem os dados antes de gravar e não travam por eventos de log locais.
- Conferência de um ano de selos: de 1.230 ms para 33 ms no teste.
