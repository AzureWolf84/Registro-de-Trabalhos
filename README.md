# Registro de Trabalhos

Registro diário de trabalhos: atividades, evidências, selagem do dia, e-mail e relatórios.

- Sem servidor, sem etapa de build e sem carregar nada de outros endereços. PDF.js 4.10.38 (Apache 2.0) fica em `js/vendor` e só abre no primeiro PDF. `js/core.js` tem as regras e os dados; `js/ui.js`, as telas; `css/app.css`, o visual.
- `sw.js` guarda uma cópia para uso sem internet. Nova versão: mudar `CACHE` em `sw.js` e `VERSAO_APP` em `js/core.js`.
- Fontes Barlow e Barlow Condensed, licença OFL em `fontes/LICENSE.txt`.
- Os dados ficam no navegador (IndexedDB) e, se autorizada, em uma pasta de backup escolhida pelo usuário.
- Nenhum e-mail ou dado de trabalho entra no código: destinatários são definidos em Configurações.
- Histórico de versões em `CHANGELOG.md`.
