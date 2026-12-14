// Roda em segundo plano: analisa a imagem, limpa as cores e chama o VTracer.
// No arquivo final, o código de vtracer.js vem colado antes deste.

const lum = (d, i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
const dist2 = (r, g, b, c) => {
  const dr = r - c[0], dg = g - c[1], db = b - c[2];
  return 2 * dr * dr + 4 * dg * dg + 3 * db * db;
};
const LIMITE_COR = 9 * 26 * 26; // distância em que duas cores contam como a mesma

function maisProxima(r, g, b, paleta) {
  let m = 0, md = Infinity;
  for (let k = 0; k < paleta.length; k++) {
    const d = dist2(r, g, b, paleta[k]);
    if (d < md) { md = d; m = k; }
  }
  return [m, md];
}

// 1 = miolo de uma área lisa, 2 = traço fino (crista), 0 = borda misturada, 3 = transparente
function classificar({ data: d, width: w, height: h }) {
  const tipo = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4;
    if (d[i + 3] < 128) { tipo[p] = 3; continue; }
    const viz = [x ? i - 4 : i, x < w - 1 ? i + 4 : i, y ? i - w * 4 : i, y < h - 1 ? i + w * 4 : i];
    let maior = 0;
    for (const j of viz) for (let c = 0; c < 4; c++) maior = Math.max(maior, Math.abs(d[i + c] - d[j + c]));
    if (maior <= 14) { tipo[p] = 1; continue; }
    const l = lum(d, i);
    const crista = (a, b) => {
      const da = l - lum(d, a), db = l - lum(d, b);
      return a !== i && b !== i && da * db > 0 && Math.min(Math.abs(da), Math.abs(db)) > 14;
    };
    const e2 = x > 1 ? i - 8 : i, d2 = x < w - 2 ? i + 8 : i, c2 = y > 1 ? i - w * 8 : i, b2 = y < h - 2 ? i + w * 8 : i;
    if (crista(viz[0], viz[1]) || crista(viz[2], viz[3]) || crista(viz[0], d2) || crista(e2, viz[1]) || crista(viz[2], b2) || crista(c2, viz[3])) tipo[p] = 2;
  }
  return tipo;
}

function montarPaleta({ data: d }, tipo) {
  const n = new Float64Array(32768), s = new Float64Array(32768 * 3);
  let lisos = 0, opacos = 0;
  for (let p = 0; p < tipo.length; p++) {
    if (tipo[p] === 3) continue;
    opacos++;
    if (!tipo[p]) continue;
    if (tipo[p] === 1) lisos++;
    const i = p * 4, b = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3;
    n[b]++; s[b * 3] += d[i]; s[b * 3 + 1] += d[i + 1]; s[b * 3 + 2] += d[i + 2];
  }
  const ordem = [];
  for (let b = 0; b < 32768; b++) if (n[b]) ordem.push(b);
  ordem.sort((a, b) => n[b] - n[a]);
  const minimo = Math.max(10, opacos * 0.0003);
  const paleta = [];
  let total = 0, desvio = 0;
  for (const b of ordem) {
    const c = [s[b * 3] / n[b], s[b * 3 + 1] / n[b], s[b * 3 + 2] / n[b]];
    const [k, dd] = paleta.length ? maisProxima(...c, paleta) : [0, Infinity];
    if (dd > LIMITE_COR && n[b] >= minimo && paleta.length < 30) paleta.push([...c, n[b]]);
    else if (paleta.length) paleta[k][3] += n[b];
  }
  const soma = paleta.map(() => [0, 0, 0, 0]);
  for (let p = 0; p < tipo.length; p++) if (tipo[p] === 1) {
    const i = p * 4, [k, dd] = maisProxima(d[i], d[i + 1], d[i + 2], paleta);
    if (dd < LIMITE_COR / 3) { const t = soma[k]; t[0] += d[i]; t[1] += d[i + 1]; t[2] += d[i + 2]; t[3]++; }
  }
  soma.forEach((t, k) => { if (t[3] > 20) for (let c = 0; c < 3; c++) paleta[k][c] = t[c] / t[3]; });
  for (let p = 0; p < tipo.length; p++) if (tipo[p] === 1) {
    const i = p * 4;
    desvio += Math.sqrt(maisProxima(d[i], d[i + 1], d[i + 2], paleta)[1] / 9);
    total++;
  }
  return { paleta, fracaoLisa: opacos ? lisos / opacos : 0, desvio: total ? desvio / total : 99, opacos };
}

function dilatar(masc, w, h, voltas) {
  for (; voltas--;) {
    const nova = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) m |= masc[yy * w + xx];
      nova[y * w + x] = m;
    }
    masc = nova;
  }
  return masc;
}

// Um traço fino nunca chega à cor cheia: é mistura do fundo com a cor real.
// Procura a cor da paleta que, misturada com um fundo vizinho, explica o pixel.
// Prefere cores que já apareceram encostadas (colados) ou na região (regiao).
// Devolve -1 quando o pixel é só a transição entre duas áreas lisas vizinhas.
function corDoTraco(r, g, b, colados, regiao, paleta) {
  let melhor = -1, md = Infinity;
  const transicao = (colados & (colados - 1)) !== 0; // encostado em duas ou mais cores
  for (let f = 0; f < paleta.length; f++) if (colados >>> f & 1) for (let k = 0; k < paleta.length; k++) {
    if (k === f || transicao && !(regiao >>> k & 1)) continue;
    const A = paleta[f], B = paleta[k];
    const v = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const t = Math.min(1, ((r - A[0]) * v[0] + (g - A[1]) * v[1] + (b - A[2]) * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2));
    if (t < 0.3) continue;
    let d = dist2(r, g, b, [A[0] + v[0] * t, A[1] + v[1] * t, A[2] + v[2] * t]);
    if (colados >>> k & 1) d *= 0.3;
    else d = (d + 900 * (1 - t)) * (regiao >>> k & 1 ? 1 : regiao & (regiao - 1) ? 40 : 5);
    if (d < md) { md = d; melhor = k; if (colados >>> k & 1 && t < 0.5) melhor = -1; }
  }
  return colados ? melhor : maisProxima(r, g, b, paleta)[0];
}

// Decide a cor de cada pixel confiável e já grava essa cor na imagem original,
// o que tira o ruído do JPG e devolve a força dos traços finos.
function firmarCores({ data: o, width: w, height: h }, tipo, paleta) {
  const certo = new Uint32Array(w * h), gravar = (p, k) => {
    certo[p] = 1 << k;
    for (let c = 0; c < 3; c++) o[p * 4 + c] = Math.round(paleta[k][c]);
  };
  const lisas = [];
  for (let p = 0; p < certo.length; p++) if (tipo[p] === 1) {
    const i = p * 4, [k, d] = maisProxima(o[i], o[i + 1], o[i + 2], paleta);
    if (d < LIMITE_COR) { certo[p] = 1 << k; lisas.push(p, k); }
  }
  const colados = dilatar(certo, w, h, 2), regiao = dilatar(colados, w, h, 12);
  for (let p = 0; p < certo.length; p++) if (tipo[p] === 2) {
    const i = p * 4, k = corDoTraco(o[i], o[i + 1], o[i + 2], colados[p], regiao[p], paleta);
    if (k >= 0) gravar(p, k);
  }
  for (let j = 0; j < lisas.length; j += 2) gravar(lisas[j], lisas[j + 1]);
  return { masc: dilatar(certo, w, h, 3), regiao };
}

function borrar(m, w, h, r) { // média móvel em duas passadas, nos dois eixos
  const t = new Float32Array(m.length), n = 2 * r + 1;
  const eixo = (o, d, linhas, comp, pl, pc) => {
    for (let l = 0; l < linhas; l++) {
      const i0 = l * pl, em = c => o[i0 + Math.min(comp - 1, Math.max(0, c)) * pc];
      let s = 0;
      for (let c = -r; c <= r; c++) s += em(c);
      for (let c = 0; c < comp; c++) { d[i0 + c * pc] = s / n; s += em(c + r + 1) - em(c - r); }
    }
  };
  for (let k = 0; k < 2; k++) { eixo(m, t, h, w, w, 1); eixo(t, m, w, h, 1, w); }
}

// Dá a cada pixel ampliado o número de uma cor (255 = transparente).
// Nas bordas só valem cores que existem ali perto, e o contorno é alisado.
function rotular({ masc, regiao }, w, h, grande, paleta, escala, ampliada) {
  const { width: W, height: H, data: g } = grande, n = paleta.length;
  const rot = new Uint8Array(W * H), usado = new Uint32Array(n);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const q = Y * W + X, i = q * 4;
    if (g[i + 3] < 128) { rot[q] = 255; continue; }
    const b = Math.min(h - 1, Y * h / H | 0) * w + Math.min(w - 1, X * w / W | 0), m = masc[b] || 0xffffffff;
    let melhor = 0, md = Infinity;
    for (let k = 0; k < n; k++) if (m >>> k & 1) {
      const dd = dist2(g[i], g[i + 1], g[i + 2], paleta[k]);
      if (dd < md) { md = dd; melhor = k; }
    }
    // traço que a IA recuperou e a original mal mostrava: aceita cor da região
    if (ampliada && md > LIMITE_COR) {
      const limite = md * 0.3;
      for (let k = 0; k < n; k++) if (regiao[b] >>> k & 1) {
        const dd = dist2(g[i], g[i + 1], g[i + 2], paleta[k]);
        if (dd < limite && dd < md) { md = dd; melhor = k; }
      }
    }
    rot[q] = melhor; usado[melhor]++;
  }
  const r = Math.round(escala / 2);
  if (!r) return rot;
  const maior = new Float32Array(W * H), liso = new Uint8Array(W * H).fill(255), m = new Float32Array(W * H);
  for (let k = 0; k < n; k++) if (usado[k]) {
    for (let q = 0; q < m.length; q++) m[q] = rot[q] === k ? 1 : 0;
    borrar(m, W, H, r);
    for (let q = 0; q < m.length; q++) if (m[q] > maior[q]) { maior[q] = m[q]; liso[q] = k; }
  }
  for (let q = 0; q < m.length; q++) if (rot[q] === 255) liso[q] = 255;
  return liso;
}

const ANGULOS = { cornerThreshold: Math.PI / 3, lengthThreshold: 4, maxIterations: 10, spliceThreshold: Math.PI / 4 };
// Neste motor os ângulos são em radianos, filterSpeckle é área em pixels e
// colorPrecision é a perda de bits (0 = cor exata).
const tracar = (px, w, h, cfg) => to_svg(px, w, h, { binary: false, mode: "spline", hierarchical: "stacked", colorPrecision: 0, layerDifference: 0, pathPrecision: 1, ...ANGULOS, ...cfg });
const caminhos = svg => svg.match(/<path[^>]*>/g) || [];

// O corte de curva a 12 graus (em vez de 45) evita que círculos grandes amassem.
// Contorno de uma máscara: lista de <path> sem cor própria.
function tracarMascara(dentro, w, h, sujeira) {
  const px = new Uint8Array(w * h * 4).fill(255);
  for (let q = 0; q < w * h; q++) if (dentro(q)) px[q * 4] = px[q * 4 + 1] = px[q * 4 + 2] = 0;
  return caminhos(tracar(px, w, h, { binary: true, filterSpeckle: sujeira, spliceThreshold: Math.PI / 15 })).map(c => c.replace(/ fill="[^"]*"/, ""));
}

// Uma camada por cor, da maior área para a menor. Cada camada avança um pouco
// por baixo das seguintes, para não sobrar fresta entre duas cores.
function camadas(rot, paleta, w, h, escala) {
  const area = new Float64Array(256);
  for (const k of rot) area[k]++;
  const ordem = paleta.map((_, k) => k).filter(k => area[k]).sort((a, b) => area[b] - area[a]);
  const pos = new Uint8Array(256); ordem.forEach((k, i) => pos[k] = i);
  const sujeira = Math.max(4, Math.round((escala * 1.5) ** 2));
  return ordem.map(k => {
    let m = new Uint8Array(w * h);
    for (let q = 0; q < m.length; q++) m[q] = rot[q] === k ? 1 : 0;
    for (let volta = 0; volta < 2; volta++) {
      const n = m.slice();
      for (let q = 0; q < m.length; q++) if (!m[q] && rot[q] !== 255 && pos[rot[q]] > pos[k]) {
        const x = q % w;
        if (x && m[q - 1] || x < w - 1 && m[q + 1] || m[q - w] || m[q + w]) n[q] = 1;
      }
      m = n;
    }
    const c = tracarMascara(q => m[q], w, h, sujeira);
    const cor = "#" + paleta[k].slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
    return c.length ? `<g fill="${cor}">\n${c.join("\n")}\n</g>` : "";
  }).filter(Boolean).join("\n");
}

// Estende a cor da borda para dentro da área transparente, que depois é recortada.
function preencherTransparente({ data: d, width: w, height: h }) {
  const dono = new Int32Array(w * h).fill(-1), fila = new Int32Array(w * h);
  let fim = 0;
  for (let p = 0; p < dono.length; p++) if (d[p * 4 + 3] >= 200) { dono[p] = p; fila[fim++] = p; }
  for (let i = 0; i < fim; i++) {
    const p = fila[i], x = p % w;
    for (const v of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w])
      if (v >= 0 && v < dono.length && dono[v] < 0) { dono[v] = dono[p]; fila[fim++] = v; }
  }
  for (let p = 0; p < dono.length; p++) {
    const o = dono[p] * 4;
    if (o >= 0 && o !== p * 4) { d[p * 4] = d[o]; d[p * 4 + 1] = d[o + 1]; d[p * 4 + 2] = d[o + 2]; }
    d[p * 4 + 3] = 255;
  }
}

// Reduz a foto a n tons bem escolhidos (corte mediano + k-médias). Sem isso o
// motor emenda degradês suaves em uma mancha só e a imagem perde volume.
function reduzirCores({ data: d }, n) {
  const N = new Float64Array(32768), S = new Float64Array(32768 * 3);
  const caixa = i => (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3;
  for (let i = 0; i < d.length; i += 4) { const b = caixa(i); N[b]++; for (let c = 0; c < 3; c++) S[b * 3 + c] += d[i + c]; }
  const pts = [];
  // raiz quadrada: detalhes pequenos (olhos, boca) também ganham tons próprios
  for (let b = 0; b < 32768; b++) if (N[b]) pts.push([S[b * 3] / N[b], S[b * 3 + 1] / N[b], S[b * 3 + 2] / N[b], Math.sqrt(N[b]), b]);
  const peso = [2, 4, 3];
  const medir = g => {
    let melhor = [0, -1];
    for (let c = 0; c < 3; c++) {
      let w = 0, m = 0, q = 0;
      for (const p of g) { w += p[3]; m += p[3] * p[c]; q += p[3] * p[c] * p[c]; }
      const v = (q - m * m / w) * peso[c];
      if (v > melhor[1]) melhor = [c, v, m / w];
    }
    return { g, c: melhor[0], v: g.length > 1 ? melhor[1] : -1, m: melhor[2] };
  };
  const grupos = [medir(pts)];
  while (grupos.length < n) {
    let j = 0;
    grupos.forEach((x, k) => { if (x.v > grupos[j].v) j = k; });
    const x = grupos[j];
    if (x.v <= 1) break;
    const a = x.g.filter(p => p[x.c] <= x.m), b = x.g.filter(p => p[x.c] > x.m);
    if (!a.length || !b.length) { x.v = -1; continue; }
    grupos.splice(j, 1, medir(a), medir(b));
  }
  const media = g => { const t = [0, 0, 0, 0]; for (const p of g) { for (let c = 0; c < 3; c++) t[c] += p[c] * p[3]; t[3] += p[3]; } return t.slice(0, 3).map(v => v / t[3]); };
  let pal = grupos.map(x => media(x.g));
  const mapa = new Uint8Array(32768);
  for (let volta = 0; volta < 5; volta++) {
    const g = pal.map(() => []);
    for (const p of pts) { const k = maisProxima(p[0], p[1], p[2], pal)[0]; mapa[p[4]] = k; g[k].push(p); }
    if (volta < 4) pal = pal.map((c, k) => g[k].length ? media(g[k]) : c);
  }
  pal = pal.map(c => c.map(Math.round));
  for (let i = 0; i < d.length; i += 4) { const c = pal[mapa[caixa(i)]]; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
}

function pixels(bitmap, w, h) {
  const c = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  c.imageSmoothingQuality = "high";
  c.drawImage(bitmap, 0, 0, w, h);
  return c.getImageData(0, 0, w, h);
}

// Apaga a cor que domina a margem: tudo o que está ligado à borda e também os
// vãos pequenos e fechados, como o miolo das letras.
function tirarFundo(rot, w, h) {
  const conta = new Uint32Array(256), borda = [];
  for (let x = 0; x < w; x++) borda.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) borda.push(y * w, y * w + w - 1);
  for (const p of borda) conta[rot[p]]++;
  conta[255] = 0;
  const fundo = conta.indexOf(Math.max(...conta));
  if (!conta[fundo]) return;
  const visto = new Uint8Array(w * h), fila = new Int32Array(w * h), naBorda = new Set(borda), pequeno = w * h * 0.003;
  for (let s = 0; s < rot.length; s++) if (rot[s] === fundo && !visto[s]) {
    let fim = 1, toca = false;
    fila[0] = s; visto[s] = 1;
    for (let i = 0; i < fim; i++) {
      const p = fila[i], x = p % w;
      if (naBorda.has(p)) toca = true;
      for (const v of [x ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w])
        if (v >= 0 && v < rot.length && !visto[v] && rot[v] === fundo) { visto[v] = 1; fila[fim++] = v; }
    }
    if (toca || fim < pequeno) for (let i = 0; i < fim; i++) rot[fila[i]] = 255;
  }
}

function ehChapada(a) { return a.paleta.length > 0 && a.fracaoLisa > 0.4 && a.desvio < 5; }
function analisar(bitmap) {
  const red = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const orig = pixels(bitmap, Math.max(1, Math.round(bitmap.width * red)), Math.max(1, Math.round(bitmap.height * red)));
  return montarPaleta(orig, classificar(orig));
}

// original: versão antes da ampliação por IA; é dela que saem as cores e o tipo.
function vetorizar({ bitmap, original, forcarChapada, semFundo, largura, altura }) {
  const W0 = bitmap.width, H0 = bitmap.height, lado = Math.max(W0, H0);
  const red = Math.min(1, 1600 / lado);
  const tam = e => [Math.max(1, Math.round(W0 * e)), Math.max(1, Math.round(H0 * e))];
  const orig = pixels(bitmap, ...tam(red));
  const tipo = classificar(orig);
  const a = original ? analisar(original) : montarPaleta(orig, tipo);
  if (!a.opacos) throw new Error("A imagem está toda transparente.");
  const chapada = forcarChapada || ehChapada(a);

  const escala = chapada ? Math.min(4, 2400 / lado) : Math.min(2, 1600 / lado);
  let masc, base, fonte = bitmap;
  if (chapada) {
    // Com ampliação por IA, a original diz quais cores existem em cada ponto e
    // a ampliada dá a forma. Assim o contorno escuro que a IA inventa não entra.
    base = original ? pixels(original, original.width, original.height) : orig;
    masc = firmarCores(base, original ? classificar(base) : tipo, a.paleta);
    if (red === 1 && !original) {
      fonte = new OffscreenCanvas(W0, H0);
      fonte.getContext("2d").putImageData(orig, 0, 0);
    }
  }
  const img = pixels(fonte, ...tam(escala)), w = img.width, h = img.height;
  let corpo;
  if (chapada) {
    const rot = rotular(masc, base.width, base.height, img, a.paleta, escala, !!original);
    if (semFundo) tirarFundo(rot, w, h);
    corpo = camadas(rot, a.paleta, w, h, escala);
    if (!corpo) throw new Error("Não sobrou nada depois de remover o fundo.");
  }
  else {
    const opaco = new Uint8Array(w * h);
    let furos = 0;
    for (let q = 0; q < opaco.length; q++) img.data[q * 4 + 3] >= 128 ? opaco[q] = 1 : furos++;
    if (furos) preencherTransparente(img);
    reduzirCores(img, 72);
    corpo = caminhos(tracar(new Uint8Array(img.data.buffer), w, h, { filterSpeckle: 14 })).join("\n");
    if (furos) corpo = `<clipPath id="recorte">\n${tracarMascara(q => opaco[q], w, h, 12).join("\n")}\n</clipPath>\n<g clip-path="url(#recorte)">\n${corpo}\n</g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largura || W0}" height="${altura || H0}" viewBox="0 0 ${w} ${h}">\n${corpo}\n</svg>\n`;
  const formas = (svg.match(/<path/g) || []).length;
  const cores = new Set(svg.match(/fill="[^"]+"/g)).size;
  return { svg, formas, cores, chapada, medidas: { lisa: a.fracaoLisa, desvio: a.desvio, paleta: a.paleta.length } };
}

onmessage = async ({ data }) => {
  try {
    if (data.wasm) return void initSync({ module: data.wasm });
    postMessage(data.so === "analisar" ? { chapada: ehChapada(analisar(data.bitmap)) } : vetorizar(data));
  } catch (e) { postMessage({ erro: String(e && e.message || e) }); }
};
