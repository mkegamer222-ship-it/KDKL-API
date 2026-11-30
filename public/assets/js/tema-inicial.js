/* Aplicado no <head> para evitar piscada de tema. */
(() => {
  try {
    const salvo = localStorage.getItem('kdkl-tema');
    const prefereClaro = window.matchMedia('(prefers-color-scheme: light)').matches;
    if (salvo === 'claro' || (!salvo && prefereClaro)) {
      document.documentElement.dataset.tema = 'claro';
    }
  } catch {
    /* modo privado */
  }
})();
