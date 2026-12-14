# VectorIA

App de Windows (Electron) que transforma imagem em SVG. A vetorização roda no seu computador.

## O que faz

- Vetoriza com o motor [VTracer](https://github.com/visioncortex/vtracer) em WebAssembly
- Amplia imagens pequenas antes de vetorizar, com Real-ESRGAN
- Remove o fundo, com BiRefNet
- Redesenha imagens ruins pelo Codex CLI, com a sua conta (opcional; nesse caso a imagem é enviada à OpenAI)

## Como rodar

Precisa de Windows, Node.js e Python 3.12.

Crie o ambiente da IA na raiz do projeto, com o nome `ia-python`:

```powershell
python -m venv ia-python
```

```powershell
.\ia-python\Scripts\pip install -r requirements.txt
```

Depois, dentro da pasta `app`:

```powershell
npm install
npm start
```

Para gerar o executável em `dist/`, rode `npm run exe` na pasta `app`.

Sem o `ia-python`, a vetorização funciona, mas ampliar e remover o fundo não. O modelo de remover fundo é baixado no primeiro uso.

## Versão de um arquivo só

`python fonte/montar.py` gera `VectorIA.html`, que abre direto no navegador, sem as funções de IA.

## Estrutura

- `fonte/`: página, motor de vetorização e o script que junta tudo
- `app/`: janela do Electron e a IA local em Python

## Licença

[MIT](LICENSE). O pacote WebAssembly do VTracer tem licença própria em `fonte/LICENSE-vtracer-wasm.txt`.
