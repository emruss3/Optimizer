import type { OmDeckModel } from './deckModel';
import { omImageSrc, type OmImagePrim } from './omPrims';

export type PortableRasterizer = (source: OmImagePrim) => Promise<OmImagePrim>;
const portable = /^data:image\/(?:png|jpeg|jpg|gif);base64,/i;

async function browserRasterize(p: OmImagePrim): Promise<OmImagePrim> {
  const picture = new Image();
  const src = omImageSrc(p.src);
  // Preserved within the deck rather than linked back to a map server or catalogue.
  if (!/^(data|blob):/i.test(src)) picture.crossOrigin = 'anonymous';
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Image timed out')), 8_000);
      picture.onload = () => { clearTimeout(timeout); resolve(); };
      picture.onerror = () => { clearTimeout(timeout); reject(new Error('Image could not be read')); };
      picture.src = src;
    });
    const w = p.natW || picture.naturalWidth;
    const h = p.natH || picture.naturalHeight;
    if (!(w > 0 && h > 0)) throw new Error('Image has no dimensions');
    const canvas = document.createElement('canvas');
    const scale = Math.min(2400 / Math.max(w, h), Math.max(p.w * 210 / w, p.h * 210 / h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image canvas not available');
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return { ...p, src: canvas.toDataURL('image/png'), natW: w, natH: h };
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    picture.src = '';
  }
}

/** PowerPoint and web previews do not agree on the PPTX SVG fallback or WebP.
 * Embed a full-size PNG for those images, keeping the original vectors in the browser preview.
 */
export async function embedApartmentFloorView(model: OmDeckModel, rasterize?: PortableRasterizer): Promise<OmDeckModel> {
  const convert = rasterize ?? (typeof CanvasRenderingContext2D === 'undefined' ? null : browserRasterize);
  if (!convert) return model; // The pure Node exporter can still consume SVG and native picture data.
  const cache = new Map<string, OmImagePrim>();
  const slides: OmDeckModel['slides'] = [];
  for (const slide of model.slides) {
    if (slide.title !== 'Apartment floor views' || !slide.prims?.some(p=>p.t==='img' && !portable.test(p.src))) { slides.push(slide); continue; }
    const prims = [];
    for (const p of slide.prims) {
      if (p.t!=='img' || portable.test(p.src)) { prims.push(p); continue; }
      const key = `${Math.ceil(p.w)}×${Math.ceil(p.h)}:${p.src}`;
      try {
        let replacement = cache.get(key);
        if (!replacement) {
          replacement = await convert(p);
          cache.set(key, replacement);
        }
        prims.push({ ...p, src: replacement.src, ...(replacement.natW ? { natW: replacement.natW } : {}), ...(replacement.natH ? { natH: replacement.natH } : {}) });
      } catch {
        throw new Error(`The image on “${slide.title}” could not be embedded. Refresh Documents and retry the download.`);
      }
    }
    slides.push({ ...slide, prims });
  }
  return { ...model, slides };
}
