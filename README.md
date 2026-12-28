# Registro de Trabalhos

Registro diário de trabalhos: atividades, evidências, selagem do dia, e-mail e relatórios.

- App em `index.html`, sem servidor, sem etapa de build e sem dependências. `sw.js` guarda uma cópia para uso sem internet.
- Os dados ficam no navegador (IndexedDB) e, se autorizada, em uma pasta de backup escolhida pelo usuário.
- Nenhum e-mail ou dado de trabalho entra no código: destinatários são definidos em Configurações.
- Histórico de versões em `CHANGELOG.md`.
