import { expect, it, vi } from 'vitest';
import type { OmDeckModel } from './deckModel';
import { embedPortableOmMedia } from './omPortableMedia';
import { image } from './omPrims';

const svg='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200"/></svg>';
const png='data:image/png;base64,iVBORw0KGgo=';
const model:OmDeckModel={ audience:'lp',audienceLabel:'LP',fileStem:'plans',gaps:[],slides:[
  { kind:'design',title:'Garage level B1',prims:[image(1,2,7,3,{src:svg},'contain'),image(1,1,4,3,{src:png})] },
  { kind:'design',title:'Garage level P1',prims:[image(2,2,7,3,{src:svg},'contain'),image(1,1,4,3,{src:'/test.webp'})] },
] };

it('embeds once per size, preserves layout and leaves the vector preview untouched',async()=>{
  const raster = vi.fn(async p=>({ ...p, src:png }));
  const rendered=await embedPortableOmMedia(model,raster);
  expect(raster).toHaveBeenCalledTimes(2);
  expect(rendered.slides[1]?.prims?.[0]).toMatchObject({src:png,x:2,y:2,w:7,h:3,fit:'contain',natW:400,natH:200});
  expect(model.slides[0]?.prims?.[0]).toMatchObject({src:svg});
});

it('does not silently save a blank image box',async()=>{
  await expect(embedPortableOmMedia(model,async()=>{throw new Error('Decode failed')})).rejects.toThrow('Garage level B1');
});
