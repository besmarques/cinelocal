# cinelocal

Aplicação desktop em React e Electron para pesquisar filmes, séries e anime.

## Abrir uma distribuição portátil

1. No Windows x64, abre **cinelocal.exe**. No macOS, abre **cinelocal.app**. A aplicação para Mac é universal e funciona em Intel e Apple Silicon.
2. Na página de API da tua conta TMDB, copia a chave de API v3. Na app, cola-a em **Configuração** e clica em **Guardar chave**.
3. A app valida a chave antes de a guardar no perfil local do utilizador. As instalações que já usam um ficheiro .env continuam a reconhecê-lo.

Cada aplicação inclui o runtime do Electron. A versão macOS tem assinatura local ad hoc. Para distribuir a aplicação a outros utilizadores do macOS sem bloqueios do Gatekeeper, é necessária assinatura Developer ID e notarização da Apple.

A app precisa de Internet. A página inicial mostra até dez filmes e dez séries em alta esta semana no TMDB e até dez animes em alta no AniList. Os catálogos mantêm a ordem de tendências ao aplicar filtros. A reprodução depende da disponibilidade no VidNest. O leitor abre numa janela própria e a credencial do TMDB é usada apenas pelo processo principal.

## Desenvolver e empacotar

Com Node.js 24 e acesso ao npm e ao GitHub, na raiz do projeto:

```sh
npm ci
npm test
npm start
npm run package
```

Corre `npm run package` no sistema correspondente:

| Sistema de compilação | Aplicação gerada |
| --- | --- |
| Windows | `release/cinelocal.exe` |
| macOS | `release/cinelocal-darwin-universal/cinelocal.app` |

O empacotamento Windows obtém a versão do electron-builder fixada no script. O empacotamento macOS junta as versões Intel e Apple Silicon. O workflow **Aplicações portáteis** verifica ambos os builds no GitHub Actions e disponibiliza o executável Windows diretamente. A assinatura de distribuição macOS e as credenciais TMDB ficam fora dos pacotes.

Este produto utiliza a API do TMDB e não é endossado nem certificado pelo TMDB.
