import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import { buildDrawingScene } from '../scene/buildScene';
import { createGroundFrame, type Pt } from '../scene/frame';
import UnitStudyView from './UnitStudyView';

const frame=createGroundFrame(-9679825,4334090);
// 58 ft deep: two 26 ft banks hold the 1-bed template (25 ft) but not the 3-bed (28.5 ft), so one module is unavailable
const ring=([[0,0],[250,0],[250,58],[0,58],[0,0]] as Pt[]).map(p=>frame.fromFeet(p));
const rectangle: Element={
  id:'apts', type:'building', name:'Multifamily study',
  geometry:{type:'Polygon',coordinates:[ring]},
  properties:{floors:4, units:70, unitMix:[{type:'1br',count:44,avgSqft:750},{type:'3br',count:26,avgSqft:1000}]},
  metadata:{createdAt:'',updatedAt:'',source:'ai-generated'},
};
const scene=buildDrawingScene({parcelId:'fixture',schemeId:'test',elements:[rectangle]})!;

beforeEach(()=>{
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(this:HTMLDialogElement){this.open=true;}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(this:HTMLDialogElement){this.open=false;}});
});
afterEach(()=>{
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
});

it('opens on a usable template and explains unavailable unit modules',()=>{
  const close=vi.fn();
  render(<UnitStudyView buildings={scene.buildings} selectedId="apts" onClose={close}/>);
  const dialog=within(screen.getByRole('dialog',{name:'Unit test fit'}));
  expect(dialog.getByRole('img',{name:'Typical apartment floor plate'})).toBeTruthy();
  expect(dialog.getByRole('img',{name:'Dimensioned room plan'})).toBeTruthy();
  expect(dialog.queryByTestId('unit-entry-route')).toBeNull();
  expect(dialog.getByText('Bedroom',{exact:true})).toBeTruthy();
  const list=dialog.getByRole('combobox',{name:'Unit module'}) as HTMLSelectElement;
  const unsupported=[...list.options].find(o=>o.textContent?.includes('3 Bed'));
  expect(unsupported).toBeTruthy();
  fireEvent.change(list,{target:{value:unsupported!.value}});
  expect(dialog.getByText('This footprint is too narrow or shallow for the template.')).toBeTruthy();
  expect(dialog.queryByRole('img',{name:'Dimensioned room plan'})).toBeNull();
  fireEvent.click(dialog.getByRole('button',{name:'Back to site'}));
  expect(close).toHaveBeenCalledOnce();
});
