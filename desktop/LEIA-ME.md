# Inventário TI como programa (.exe)

O `InventarioTI.exe` abre o site numa janela própria. Ele lê o site da pasta **"Inventario TI - publicado"** do OneDrive, que cada computador mantém sincronizada, e serve em `http://127.0.0.1:5501` (endereço liberado no login Microsoft e no Firebase). Não depende do GitHub.

## Publicar uma versão nova

Depois de mudar e testar o site (Live Server), rode na pasta do projeto:

```
node desktop/publicar.mjs
```

Ele copia só os arquivos do site (lista em `desktop/arquivos-site.json`, nunca o `.env`) para a pasta do OneDrive. Em segundos o OneDrive leva para os outros computadores, e quem estiver com o programa aberto vê o aviso **"Nova versão do Inventário disponível · Recarregar"**. Quem abrir depois já abre na versão nova. O título da janela mostra a data da versão.

O que você muda no projeto só chega aos outros quando roda o publicar.

## Instalar em outro computador (ex.: Matheus)

1. Compartilhe com a pessoa a pasta "Inventario TI - publicado" do seu OneDrive (no OneDrive, botão direito → Compartilhar). Basta permissão de leitura.
2. A pessoa abre o OneDrive no navegador → **Compartilhados** → na pasta, **Adicionar atalho a Meus arquivos**. A pasta passa a sincronizar no computador dela.
3. Mande o `InventarioTI.exe` uma vez. Ele acha a pasta sozinho. Se não achar (o título diz "cópia interna"), use o menu **Site → Escolher pasta do site no OneDrive…** (aperte Alt se o menu estiver escondido).
4. Dica: no Explorador, botão direito na pasta → **Sempre manter neste dispositivo**, para funcionar mesmo sem internet.

Se a pasta não existir no computador, o programa abre a cópia do site que vai dentro do .exe (do dia em que o .exe foi gerado).

## Gerar o .exe

Rode na pasta do projeto:

```
node desktop/build.mjs
```

O programa novo sai em `dist\InventarioTI.exe`. Na primeira vez o comando baixa o Electron (uns 150 MB) numa pasta fora do OneDrive (`%USERPROFILE%\.inventario-ti-build`); depois fica rápido.

Se o comando falhar com "Cannot create symbolic link" (winCodeSign), o Windows não deixou criar atalhos de arquivos do Mac que vêm no pacote. Extraia o pacote ignorando esses erros e rode de novo:

```
C="$LOCALAPPDATA/electron-builder/Cache/winCodeSign"; "$HOME/.inventario-ti-build/node_modules/7zip-bin/win/x64/7za.exe" x -y "$(ls $C/*.7z | head -1)" "-o$C/winCodeSign-2.6.0"
```
(no Git Bash; o aviso de erro no fim é esperado)

## Usar

- É um .exe portátil: não precisa instalar. Pode copiar para a área de trabalho ou para outro computador.
- O Windows pode mostrar "O Windows protegeu o computador" na primeira vez, porque o programa não tem assinatura digital. Clique em **Mais informações → Executar assim mesmo**.
- Não abra o app com o Live Server do VS Code ligado: os dois usam a porta 5501.
- Links do Teams e de e-mail abrem fora do app, no Teams e no Outlook.
- Menu **Exibir** (aperte Alt se estiver escondido): recarregar, zoom e ferramentas do desenvolvedor.

## Arquivos

- `desktop/main.js`: a janela e o servidor local (só serve os arquivos do site, nunca o `.env`).
- `desktop/publicar.mjs`: publica o site na pasta do OneDrive.
- `desktop/arquivos-site.json`: nome da pasta de publicação e lista dos arquivos do site.
- `desktop/build.mjs`: monta o .exe.
- `desktop/icon.png`: ícone do programa.
- `package.json`: versão e lista de arquivos que vão dentro do .exe. Se criar um arquivo novo no site, adicione aqui e em `desktop/arquivos-site.json`, e gere um .exe novo.

## Avisos de chamado novo (desde a 1.3.0)

Com o programa aberto (mesmo minimizado), o painel confere os chamados a cada minuto. Quando chega chamado novo ou um usuário responde, aparece o pop-up do Windows, toca um som e o ícone pisca na barra de tarefas. Clicar no pop-up abre o chamado.
O Windows só mostra o pop-up para programas com atalho no menu Iniciar: o programa cria sozinho o atalho "Inventário TI" ao abrir. Se o pop-up não aparecer, confira em Configurações > Sistema > Notificações se "Inventário TI" está ligado e se o modo Não incomodar está desligado.
