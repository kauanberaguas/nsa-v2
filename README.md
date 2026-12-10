# Boletim de Bolso

App para **Android** e **Windows** que pega suas **menções, faltas e horário do NSA** (nsaetec.com.br), guarda tudo no seu aparelho e faz as contas que o NSA não faz.

> Projeto não oficial, feito por aluno, sem vínculo com o Centro Paula Souza ou com o NSA.

## Baixar

| Aparelho | Arquivo |
|---|---|
| 📱 Android | [BoletimDeBolso-Android.apk](https://github.com/kauanberaguas/nsa-v2/releases/latest/download/BoletimDeBolso-Android.apk) |
| 💻 Windows | [BoletimDeBolso-Windows.exe](https://github.com/kauanberaguas/nsa-v2/releases/latest/download/BoletimDeBolso-Windows.exe) |
| 🧩 Extensão (Chrome, Opera, Edge) | [BoletimDeBolso-Extensao.zip](https://github.com/kauanberaguas/nsa-v2/releases/latest/download/BoletimDeBolso-Extensao.zip) |

Todas as versões ficam na página de [Releases](https://github.com/kauanberaguas/nsa-v2/releases).

## O que ele faz

- **Quanto falta para passar.** Usa I=1, R=2, B=3, MB=4 e média = soma dos 4 bimestres ÷ 4. Para cada matéria mostra se você já passou, qual menção precisa no próximo bimestre e o resultado com cada menção possível.
- **Quantas vezes ainda dá para faltar em cada dia da semana**, cruzando o horário com o limite de faltas (25%) de cada matéria, e qual matéria é o limite.
- **Média geral:** média de todas as matérias em cada bimestre e no ano, série por série, para comparar um ano com o outro.
- **Diário de classe:** para cada matéria, todas as aulas lançadas (data, conteúdo, professor, aulas e faltas), com a última aula e a última falta. Fica salvo no aparelho e abre mesmo com o NSA fora do ar.
- **Simulador:** "e se eu faltar 1 quarta e 2 sextas?"
- **Todas as séries**, inclusive a próxima (matérias, carga horária e limite de faltas antes de começar).
- **Funciona com o NSA fora do ar:** mostra os últimos dados salvos.
- **Notificações** quando sai menção nova, aparece falta nova ou a sessão expira.

A média mínima, a regra de faltas e o tema (escuro ou claro) podem ser ajustados na aba **Ajustes**.

## Seus dados e sua senha

- O app **não faz login sozinho**. Você entra no próprio site do NSA, como sempre (código da Etec, RM, senha e a verificação de segurança).
- **A senha nunca é salva** e não passa pelo app nem pela extensão.
- As notas ficam **só no seu aparelho**. Não existe servidor do app: cada pessoa usa o próprio login.

## Como instalar

### 📱 Android

1. Baixe o `BoletimDeBolso-Android.apk` pelo celular e abra.
2. Se pedir, permita **instalar apps desta fonte**.
3. Abra o app, toque em **Entrar no NSA** e faça o login. Quando você entrar, a janela fecha e o app baixa tudo.
4. O app atualiza sempre que você abre ou volta para ele.

> Se ao instalar por cima aparecer "app não instalado" (acontece uma vez, ao passar de uma versão anterior), desinstale a versão antiga e instale de novo. Os dados voltam no próximo login.

### 💻 Windows

1. Baixe e abra o `BoletimDeBolso-Windows.exe`.
2. Se aparecer **"O Windows protegeu o computador"**, clique em **Mais informações → Executar assim mesmo** (o app não tem assinatura paga).
3. Abra o app e clique em **Entrar no NSA**.
4. O app fica na bandeja do sistema (perto do relógio) e atualiza sozinho a cada hora.

> No Windows, a verificação de segurança do NSA às vezes falha dentro da janela do app. Se acontecer, use a extensão abaixo.

### 🧩 Extensão do navegador (para usar com o app do Windows)

Com a extensão, você faz login no NSA pelo seu navegador de sempre e ela manda os dados para o app do Windows.

1. Baixe o `BoletimDeBolso-Extensao.zip` e extraia (botão direito → **Extrair tudo**).
2. Abra a página de extensões do navegador:
   - Chrome: `chrome://extensions`
   - Opera / Opera GX: `opera://extensions`
   - Edge: `edge://extensions`
3. Ligue o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta `BoletimDeBolso-Extensao` que você extraiu. Não apague essa pasta depois.
5. Deixe o app **Boletim de Bolso** aberto no Windows.
6. Entre no NSA pelo navegador. Em alguns segundos os dados aparecem no app, com o aviso "Via extensão".

Enquanto a aba do NSA estiver aberta, a extensão reenvia os dados a cada hora. Clique no ícone da extensão para ver o status ou usar **Enviar agora**.

> Opera GX: se a VPN do navegador estiver ligada, a verificação do NSA pode falhar. Desligue para entrar.

## Segurança e privacidade

- **Só fala com o NSA.** O app e a extensão só acessam `nsaetec.com.br`. Qualquer outro endereço é bloqueado no próprio código.
- **Sem senha guardada.** O login é feito na página do NSA; o app só usa a sessão aberta, como o navegador faria.
- **Nada sai do aparelho.** Não existe servidor do app, propaganda, rastreamento ou coleta de dados. A extensão só envia dados para o app no mesmo computador (`127.0.0.1`).
- **Permissões mínimas.** No Android: internet e notificações. Sem câmera, microfone, contatos, localização ou arquivos, e sem backup dos dados do app.
- **Página protegida.** A interface bloqueia scripts que não sejam do próprio app, então nenhum texto vindo do NSA consegue executar código.
- **Código aberto.** Tudo o que o app faz está neste repositório, e os instaladores são gerados pelo GitHub Actions a partir dele (dá para conferir no histórico de builds).

## Problemas comuns

| Problema | O que fazer |
|---|---|
| "Sessão expirada" | O NSA encerra a sessão depois de um tempo. Entre de novo. |
| Extensão mostra "App no computador: fechado" | Abra o Boletim de Bolso no Windows (ele pode estar só na bandeja). |
| Extensão mostra "falta entrar" | Faça o login no NSA pelo navegador. |
| Alguma tela vazia ou com dados estranhos | O NSA pode ter mudado. Abra uma [issue](https://github.com/kauanberaguas/nsa-v2/issues) contando o que aconteceu. |
| Seu curso usa notas em número, não menções | Por enquanto o app foi feito para cursos com menções (I, R, B, MB). |

---

## Para quem quer mexer no código

Tecnologias: HTML, CSS e JavaScript puro na interface (`www/`), **Electron** no Windows (`electron/`), **Capacitor** no Android e uma extensão **Manifest V3** (`extensao/`).

```
www/js/parser.js       lê as tabelas das páginas do NSA (boletim, faltas, diário, horário)
www/js/calc.js         cálculo de média, faltas e simulador
www/js/nsa-client.js   busca as páginas com a sessão aberta (troca de série e diário de cada matéria)
www/js/app.js          telas do app
electron/main.js       app do Windows (login, bandeja, porta local 47811 da extensão)
extensao/              extensão do navegador (usa parser.js e nsa-client.js do www/)
```

### Rodar no PC

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
npm install
npm start               # abre o app do Windows em modo desenvolvimento
npm run build:win       # gera o instalador em dist/ (no Windows)
```

Para testar a extensão sem o build, copie `www/js/parser.js` e `www/js/nsa-client.js` para `extensao/lib/` e carregue a pasta `extensao` em **Carregar sem compactação**.

Android (precisa do Android Studio):

```bash
npx cap add android     # só na primeira vez
npx cap sync android
npx cap open android
```

### Gerar uma versão nova

O GitHub Actions (`.github/workflows/build.yml`) compila tudo sozinho.

1. Mande as alterações para a branch `main`.
2. Em **Releases → Draft a new release**, crie uma tag nova (por exemplo `v1.2.0`) e publique, deixando a descrição em branco.
3. Em uns 10 minutos o `.apk`, o `.exe`, o `.zip` da extensão e as instruções de instalação aparecem na release.

## Licença

[MIT](LICENSE)
