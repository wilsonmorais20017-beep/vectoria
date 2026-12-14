"""IA local do Vetorizador.  uso: ia.py ampliar|fundo entrada saida pasta_do_vulkan"""
import os, sys
modo, entrada, saida, vulkan = sys.argv[1:5]
from PIL import Image, ImageFilter, ImageOps
import numpy as np

im = ImageOps.exif_transpose(Image.open(entrada)).convert("RGBA")

if modo == "ampliar":
    os.add_dll_directory(vulkan)  # o Electron traz o vulkan-1.dll que falta neste Windows
    from realesrgan_ncnn_py import Realesrgan
    alfa = im.getchannel("A")
    rgb = im.convert("RGB")
    if alfa.getextrema()[0] < 255:
        # leva a cor da borda para a área transparente, senão a IA cria um contorno escuro
        a = np.asarray(alfa, np.float32)[..., None] / 255
        cor = np.asarray(rgb, np.float32)
        cheio, peso = cor * a, a.copy()
        for r in (2, 6, 20, 60):
            def borrar(x): return np.asarray(Image.fromarray(np.uint8(np.clip(x, 0, 255))).filter(ImageFilter.GaussianBlur(r)), np.float32)
            c, p = borrar(cor * a), borrar(a[..., 0] * 255)[..., None] / 255
            falta = (peso < .5) & (p > .02)
            cheio = np.where(falta, c / np.maximum(p, .02), cheio); peso = np.where(falta, 1, peso)
        fundo = (cor * a).sum((0, 1)) / max(1, a.sum())
        rgb = Image.fromarray(np.uint8(np.clip(np.where(a > .5, cor, np.where(peso > .5, cheio, fundo)), 0, 255)))
    try:
        out = Realesrgan(gpuid=0, model=3).process_pil(rgb)
    except Exception:
        out = Realesrgan(gpuid=-1, model=3).process_pil(rgb)
    out.putalpha(alfa.resize(out.size, Image.LANCZOS))
elif modo == "fundo":
    from rembg import remove, new_session
    out = remove(im.convert("RGB"), session=new_session("birefnet-general", providers=["CPUExecutionProvider"])).convert("RGBA")
    out.putalpha(Image.fromarray(np.minimum(np.asarray(out.getchannel("A")), np.asarray(im.getchannel("A")))))
else:
    sys.exit("modo desconhecido")
out.save(saida)
