# Histórico de versões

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
