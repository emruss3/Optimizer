import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import UnitCutaway from './UnitCutaway';
import { fitThreeBedroom } from './threeBedroomStudy';

it('names the spaces, rotates the shell, and never draws furniture or fixtures',()=>{
  const fit=fitThreeBedroom(51.8,30.9)!;
  const { rerender }=render(<UnitCutaway fit={fit}/>);
  const img=screen.getByRole('img',{name:'Labeled architectural room cutaway'});
  expect(within(img).getByText('Primary bedroom')).toBeTruthy();
  expect(within(img).getByText('Laundry')).toBeTruthy();
  expect(within(img).getAllByText('Closet')).toHaveLength(2);
  const geometry=()=>Array.from(img.querySelectorAll('polygon')).map(p=>p.getAttribute('points'));
  const first=geometry();
  rerender(<UnitCutaway fit={{...fit,furniture:[]}}/>);
  expect(geometry()).toEqual(first);
  fireEvent.click(screen.getByRole('button',{name:'Rotate view'}));
  expect(geometry()).not.toEqual(first);
});
