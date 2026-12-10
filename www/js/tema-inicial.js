// Aplica o tema salvo antes de desenhar a tela (evita piscar claro/escuro ao abrir).
try {
  var t = localStorage.getItem('minhasnotas:tema');
  if (t === 'claro' || t === 'escuro') document.documentElement.dataset.tema = t;
} catch (e) { /* sem storage */ }
