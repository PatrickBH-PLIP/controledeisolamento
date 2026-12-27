// Copia os arquivos estáticos. Não lê variáveis do Supabase nem acessa a rede.
const fs = require('fs');
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('src', 'dist', { recursive: true });
console.log('Build concluído em dist/');
