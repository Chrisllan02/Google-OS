# Google OS — Aplicativo Desktop (com Google Meet oficial embutido)

No navegador comum, o Google bloqueia embutir o `meet.google.com` dentro de outro site (`X-Frame-Options`).
Rodando o Google OS como aplicativo de computador (via Electron), o app abre a chamada oficial do Google Meet **dentro da própria janela do Google OS**, com câmera, microfone, compartilhamento de tela e login Google persistido.

## Como rodar no seu computador (Mac, Windows ou Linux)

1. Na pasta raiz do projeto, gere a versão compilada da web:
   ```bash
   npm install
   npm run build
   ```
2. Entre na pasta `desktop`, instale o Electron e abra o aplicativo:
   ```bash
   cd desktop
   npm install
   npm start
   ```

## Modo desenvolvimento (conectado ao servidor local)

Com o servidor web rodando na porta `3000` (`npm run dev` na raiz):
```bash
cd desktop
npm run dev
```
