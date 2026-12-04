import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OriginalHomePortfolio from './OriginalHomePortfolio';

afterEach(cleanup);
describe('original home portfolio', () => {
  it('links all ten homes to full 4K assets while showing separate thumbnails', () => {
    render(<OriginalHomePortfolio query="" />);
    const cards=screen.getAllByTestId(/^original-home-/);
    expect(cards).toHaveLength(10);
    for (const card of cards) {
      const id=card.getAttribute('data-testid')!.replace('original-home-','');
      expect(card.querySelector('img')).toHaveAttribute('src',expect.stringMatching(new RegExp(`/middle-tennessee/${id}\\.webp$`)));
      expect(card.querySelector('a')).toHaveAttribute('href', expect.stringContaining(`/4k/${id}.webp`));
      expect(card.querySelector('img')).toHaveAttribute('loading','lazy');
    }
  });
  it('opens two schematic levels and identifies the unresolved Conar entry', () => {
    const {container}=render(<OriginalHomePortfolio query="Conar" />);
    const dialog=container.querySelector('dialog')!;
    dialog.showModal=vi.fn(()=>dialog.setAttribute('open',''));
    dialog.close=vi.fn(()=>dialog.removeAttribute('open'));
    fireEvent.click(screen.getByRole('button',{name:'Floor plans for Conar Corner House'}));
    expect(dialog).toHaveAttribute('open');
    expect(screen.getByRole('img',{name:/Main level, schematic/})).toBeInTheDocument();
    expect(screen.getByRole('img',{name:/Upper level, schematic/})).toBeInTheDocument();
    expect(screen.getByText(/still needs to become a door/)).toBeInTheDocument();
    expect(screen.getByText(/Not for construction or lot placement/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    expect(dialog).not.toHaveAttribute('open');
  });
});
