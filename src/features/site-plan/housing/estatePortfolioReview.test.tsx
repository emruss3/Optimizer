import type {} from '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OriginalHomePortfolio from './OriginalHomePortfolio';

afterEach(cleanup);
describe('estate portfolio revisions', () => {
  it.each([['Harpeth','Harpeth Manor','br02','4'],['Paddock','Paddock Courtyard Villa','ga01','4']])(
    'shows %s original diagram separate from the reference plans and reviews the placed elevations', (query, name, slug, revision) => {
      const {container}=render(<OriginalHomePortfolio query={query} />);
      const dialog=container.querySelector('dialog')!;
      dialog.showModal=vi.fn(()=>dialog.setAttribute('open',''));
      dialog.close=vi.fn(()=>dialog.removeAttribute('open'));
      fireEvent.click(screen.getByRole('button',{name:'Floor plans for '+name}));
      expect(dialog).toHaveAttribute('open');
      expect(screen.getByRole('img',{name:/Main level, schematic/})).toHaveTextContent('Detached two-car garage');
      expect(screen.getByRole('img',{name:/Main level, schematic/})).toHaveTextContent('Maneuvering court');
      expect(screen.getByRole('img',{name:/Upper level, schematic/})).not.toHaveTextContent('Detached two-car garage');
      expect(screen.getByText(/original concepts, not verified architectural drawings/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button',{name:'Close'}));
      fireEvent.click(screen.getByRole('button',{name:'Review placed model for '+name}));
      fireEvent.click(screen.getByRole('button',{name:'Rear'}));
      expect(screen.getByRole('img',{name:/rear elevation of the live placement mesh/i}))
        .toHaveAttribute('src',expect.stringContaining('/elevations/'+slug+'-v'+revision+'-back.webp'));
    },
  );
});
