// Aplica o tema antes de a tela aparecer. Sem escolha guardada, segue o aparelho.
(() => {
  let t = null;
  try { t = localStorage.getItem('registro-trabalhos.tema'); if (localStorage.getItem('registro-trabalhos.menu') === 'curto') document.documentElement.classList.add('curto'); } catch { /* sem armazenamento */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();
