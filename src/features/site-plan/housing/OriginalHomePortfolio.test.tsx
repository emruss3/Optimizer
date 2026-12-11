import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OriginalHomePortfolio from './OriginalHomePortfolio';

afterEach(cleanup);
describe('original home portfolio', () => {
  it('shows edited reference thumbnails and links each reference, source and separate 3D render', () => {
    render(<OriginalHomePortfolio query="" />);
    const cards=screen.getAllByTestId(/^original-home-/);
    expect(cards).toHaveLength(10);
    for (const card of cards) {
      const id=card.getAttribute('data-testid')!.replace('original-home-','');
      if (id === 'gh01') {
        expect(card.querySelector('img')).toHaveAttribute('src',expect.stringContaining('/Warwick-generated.jpg'));
        expect(card.querySelector('a[aria-label^="View 3D render"]')).toHaveAttribute('href',expect.stringContaining('/Warwick-generated.jpg'));
      } else {
        expect(card.querySelector('img')).toHaveAttribute('src',expect.stringContaining(`/edited-reference/thumb/${id}.webp`));
        expect(card.querySelector('a[aria-label^="Open edited reference"]')).toHaveAttribute('href', expect.stringContaining(`/edited-reference/full/${id}.webp`));
        expect(card.querySelector('a[aria-label^="View 3D render"]')).toHaveAttribute('href', expect.stringContaining(`/4k/${id}.webp`));
      }
      expect(card.querySelector('a[aria-label^="Original source"]')).toHaveAttribute('href', expect.stringMatching(/^https:\/\//));
      expect(card.querySelector('img')).toHaveAttribute('loading','lazy');
    }
  });
  it('distinguishes published builder plans, exact listing drawings, and unverified sheets', () => {
    render(<OriginalHomePortfolio query="" />);
    expect(screen.getByRole('link',{name:'Builder plans for a different lot'})).toHaveAttribute('href',expect.stringContaining('Briley-KF.pdf'));
    expect(screen.getAllByRole('link',{name:'Main level plan'})).toHaveLength(5);
    expect(screen.getAllByRole('link',{name:'Upper level plan'})).toHaveLength(4);
    expect(screen.getAllByText('Source floor plan not verified')).toHaveLength(3);
    expect(screen.getByRole('link',{name:'Front elevation drawing'})).toHaveAttribute('href',expect.stringContaining('2289297_2.jpg'));
    expect(screen.getByText('4502B Belmont Park Terrace · Unit B')).toBeInTheDocument();
  });
  it('shows the exact Conar main level without presenting its upstairs interpretation as a source drawing', () => {
    render(<OriginalHomePortfolio query="Conar" />);
    expect(screen.getByRole('link',{name:'Main level plan'})).toHaveAttribute('href',expect.stringContaining('2289297_1.jpg'));
    expect(screen.queryByRole('link',{name:'Upper level plan'})).not.toBeInTheDocument();
    expect(screen.getByText(/The exact upper level was not recovered/)).toBeInTheDocument();
  });
  it('links both address-specific Warwick plans to the exact listing gallery', () => {
    render(<OriginalHomePortfolio query="Warwick" />);
    for (const name of ['Main level plan','Upper level plan']) {
      expect(screen.getByRole('link',{name})).toHaveAttribute('href',expect.stringContaining('/RTC3642336/'));
    }
    expect(screen.getByText(/This property’s listing includes both floor-plan drawings/)).toBeInTheDocument();
    expect(screen.queryByText('Source floor plan not verified')).not.toBeInTheDocument();
  });
  it('shows Warwick’s placed revision separately from the two property sheets', () => {
    const { container } = render(<OriginalHomePortfolio query="Warwick" />);
    const dialog = container.querySelector('dialog')!;
    dialog.showModal = vi.fn(() => dialog.setAttribute('open',''));
    fireEvent.click(screen.getByRole('button',{name:'Review placed model for Warwick Tudor'}));
    expect(screen.getByRole('img',{name:/street front elevation of the live placement mesh/i}))
      .toHaveAttribute('src',expect.stringContaining('/elevations/gh01-v8-front.webp'));
    expect(screen.getByRole('region',{name:'Warwick verified placement floor plans'})).toBeInTheDocument();
    expect(screen.getByText(/side-return entry open inward to the front court/)).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Property drawing · Main level'})).toHaveAttribute('href',expect.stringContaining('/RTC3642336/'));
  });
  it.each([
    ['Warwick', 'Warwick Tudor', 'gh01', 'Warwick-generated.jpg', 'Warwick-model.ifc', 'gh01-v7'],
    ['Gladeview', 'Gladeview Colonial', 'mj02', 'Gladeview-render.jpg', 'Gladeview.ifc', 'mj02-v4'],
  ])('opens one verified generator revision for %s with the correct placement status', (query,name,slug,renderFile,ifc,legacy) => {
    const {container} = render(<OriginalHomePortfolio query={query} />);
    const dialog=container.querySelector('dialog')!;
    dialog.showModal=vi.fn(() => dialog.setAttribute('open',''));
    fireEvent.click(screen.getByRole('button',{name:`View generator outputs for ${name}`}));
    const src=screen.getByRole('img',{name:`${name} façade from the source generator`}).getAttribute('src')!;
    expect(src).toMatch(new RegExp(`/generator-reviews/${slug}/(?:archive|source)-[a-f0-9]+-[a-f0-9]+/${renderFile}$`));
    const prefix=src.slice(0,src.lastIndexOf('/')+1);
    expect(screen.getByRole('link',{name:'Download BIM (IFC)'})).toHaveAttribute('href',prefix+ifc);
    expect(screen.getByRole('link',{name:'Download 3D model (GLB)'}).getAttribute('href')).toMatch(new RegExp(`^${prefix}.*\\.glb$`));
    for(const floor of ['main','upper']) {
      expect(screen.getByRole('img',{name:`${name} ${floor} floor plan from the source generator`}).getAttribute('src')).toContain(prefix);
    }
    const status = slug === 'gh01' ? /planner uses this verified building/ : new RegExp(`lot placement still uses ${legacy}`);
    expect(screen.getByText(status)).toBeInTheDocument();
  });
  it('replaces the Hazel different-lot variant with both Hardeman listing drawings', () => {
    render(<OriginalHomePortfolio query="Hardeman" />);
    expect(screen.getByRole('link',{name:'Main level plan'})).toHaveAttribute('href',expect.stringContaining('3545968_52_1.jpg'));
    expect(screen.getByRole('link',{name:'Upper level plan'})).toHaveAttribute('href',expect.stringContaining('3545968_53_1.jpg'));
    expect(screen.queryByRole('link',{name:'Builder plans for a different lot'})).not.toBeInTheDocument();
  });
  it('reviews live-mesh elevations without implying the listing drawings match', () => {
    const { container } = render(<OriginalHomePortfolio query="Hardeman" />);
    const dialog = container.querySelector('dialog')!;
    dialog.showModal = vi.fn(() => dialog.setAttribute('open',''));
    fireEvent.click(screen.getByRole('button',{name:'Review placed model for Hardeman Revival'}));
    expect(screen.getByRole('img',{name:/street front elevation of the live placement mesh/i}))
      .toHaveAttribute('src',expect.stringContaining('/elevations/fr02-v5-front.webp'));
    fireEvent.click(screen.getByRole('button',{name:'Rear'}));
    expect(screen.getByRole('img',{name:/rear elevation of the live placement mesh/i}))
      .toHaveAttribute('src',expect.stringContaining('/elevations/fr02-v5-back.webp'));
    expect(screen.getByText(/Inspiration drawings are not the planner’s floor plan/)).toBeInTheDocument();
    expect(screen.getByRole('region',{name:'Measured plan areas'})).toBeInTheDocument();
    expect(screen.getAllByText(/conditioned SF · wall dimensions/)).toHaveLength(2);
    expect(screen.getByText(/the placed revision now also has three spaces/i)).toBeInTheDocument();
  });
  it('opens two schematic levels and identifies the modeled Conar entries', () => {
    const {container}=render(<OriginalHomePortfolio query="Conar" />);
    const dialog=container.querySelector('dialog')!;
    dialog.showModal=vi.fn(()=>dialog.setAttribute('open',''));
    dialog.close=vi.fn(()=>dialog.removeAttribute('open'));
    fireEvent.click(screen.getByRole('button',{name:'Floor plans for Conar Corner House'}));
    expect(dialog).toHaveAttribute('open');
    expect(screen.getByRole('img',{name:/Main level, schematic/})).toBeInTheDocument();
    expect(screen.getByRole('img',{name:/Upper level, schematic/})).toBeInTheDocument();
    expect(screen.getByText(/oak entry, mudroom door/)).toBeInTheDocument();
    expect(screen.getByText(/Not for construction or lot placement/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    expect(dialog).not.toHaveAttribute('open');
  });
});
