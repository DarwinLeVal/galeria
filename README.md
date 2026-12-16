# Faixas

Galeria de fotos com a linha do tempo em faixas paralelas: uma faixa fica em foco e as outras viram trilhos à direita.

| Gesto | Ação |
|---|---|
| Deslizar para os lados | Troca a faixa em foco (os trilhos giram) |
| Tocar numa faixa no topo | Vai direto para ela |
| Tocar numa foto | Abre a foto (deslize para os lados para passar, para baixo para fechar, dois toques ou pinça para zoom) |
| Segurar uma foto | Começa a selecionar, para criar uma faixa própria ou adicionar a uma |
| Botão ＋ no topo | Cria uma faixa: escolhendo as fotos ou com todas as fotos de um período |
| Tocar num trilho | Vai para aquela faixa |

**Faixas automáticas**: Pessoas, Câmera, Conversas, Promoções, Outros prints, Recebidas e Outras.
A separação usa a IA do próprio celular (ML Kit, sem internet): rostos nas fotos e texto nos prints.
Muitos celulares também colocam o nome do app no nome do print (`Screenshot_..._WhatsApp.jpg`), o que já resolve sem IA.

**Faixas próprias** (álbuns): começam no dia da primeira foto e terminam no da última, como os registros de uma reforma.
Uma foto pode estar em várias faixas ao mesmo tempo.

**Ramos** (faixas dentro de faixas): uma faixa pode sair de outra, como "Cozinha" saindo de "Reforma da casa"
ou "Minha filha" saindo de "Pessoas". O ramo aparece como um trilho que se separa da faixa com uma curva e
volta para ela no fim. Ramos podem ter ramos. Colocar uma foto num ramo também coloca na faixa de onde ele sai.

## Gerar o APK

O GitHub compila sozinho a cada envio (aba **Actions**, uns 5 minutos) e publica o APK em **Releases**,
que é de onde o próprio app confere e baixa as atualizações.

A chave que assina o APK não fica no código (o repositório é público): ela vai em base64 no segredo
`SIGNING_KEY` (Settings → Secrets and variables → Actions). Todas as versões saem com a mesma assinatura
e instalam uma por cima da outra. Guarde uma cópia da chave: sem ela, uma versão nova não instala por cima.

## Ver a interface no PC

Abra `app/index.html` no navegador: sem o Android, ele mostra fotos de mentira só para conferir o visual.

## Próximos passos

- Conectar ao Immich do NAS (fotos do servidor nas mesmas faixas)
- Vídeos
