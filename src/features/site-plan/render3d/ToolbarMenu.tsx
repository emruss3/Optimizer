// A drop-down on the 3D view's toolbar: the camera views, or the scene settings.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * A button that opens a small panel under it, in the pattern of the Export menu: it closes on Escape, on a click
 * outside it, and (for a menu) after a pick. `kind="menu"` is a list of actions reached with the arrow keys;
 * `kind="panel"` holds settings that stay open while they are changed.
 */
export const ToolbarMenu: React.FC<{
  label: React.ReactNode;
  kind: 'menu' | 'panel';
  testid: string;
  title?: string;
  /** The panel's contents. A menu's items are buttons with role="menuitem". `close` closes it. */
  children: (close: () => void) => React.ReactNode;
}> = ({ label, kind, testid, title, children }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = (refocus = true) => { setOpen(false); if (refocus) button.current?.focus(); };
  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];

  useEffect(() => {
    if (!open) return;
    // pointerdown, not mousedown: the 3D canvas cancels the pointer's default, which stops the mouse events
    const away = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    if (kind === 'menu') requestAnimationFrame(() => items()[0]?.focus());
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open, kind]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (kind !== 'menu') return;
    const list = items();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { e.preventDefault(); list[(i + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" data-testid={testid} title={title} aria-haspopup={kind === 'menu' ? 'menu' : 'dialog'} aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (kind === 'menu' && e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
        className={`inline-flex items-center gap-0.5 whitespace-nowrap px-1.5 py-0.5 rounded text-gray-700 hover:bg-gray-100 ${open ? 'bg-gray-100' : ''}`}>
        {label}
        <ChevronDown aria-hidden="true" className="w-3 h-3 text-gray-400" />
      </button>
      {open && (
        <div ref={panel} role={kind === 'menu' ? 'menu' : 'dialog'} aria-label={typeof label === 'string' ? label : undefined}
          {...(kind === 'panel' ? { 'data-escape-self': '' } : {})} onKeyDown={onMenuKey}
          className="absolute left-0 top-full mt-1 z-40 flex min-w-[11rem] flex-col bg-white border border-gray-200 rounded-lg shadow-xl py-1 text-[11px] text-gray-700">
          {children(() => close())}
        </div>
      )}
    </div>
  );
};

/** One action in a toolbar menu. The menu closes after it, unless `keepOpen` (a step that is pressed again). */
export const MenuItem: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { close: () => void; keepOpen?: boolean; 'data-testid'?: string }> = ({ close, keepOpen, onClick, className, children, ...rest }) => (
  <button type="button" role="menuitem" {...rest}
    onClick={e => { onClick?.(e); if (!keepOpen) close(); }}
    className={className ?? 'block w-full text-left whitespace-nowrap px-3 py-1 hover:bg-gray-50 focus:bg-gray-100 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed'}>
    {children}
  </button>
);
