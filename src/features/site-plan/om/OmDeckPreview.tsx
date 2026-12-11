/**
 * HTML facsimile of the Callington OM PPTX — same scheme, type, and layouts as buildOmDeck.
 * Used for the Documents card thumbnail and the full “Preview report” modal / print-to-PDF.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OmAudience } from './audiences';
import { buildOmDeckModel, type OmDeckInput, type OmDeckModel, type OmSlide } from './deckModel';
import { PrimSlideView } from './OmPrimSlide';
import {
  OM_FONT_HREF,
  OM_W,
  OM_H,
  omCssVars,
} from './omTheme';

function ensureOmFonts() {
  if (typeof document === 'undefined') return;
  if (document.querySelector(`link[data-om-fonts="1"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = OM_FONT_HREF;
  link.setAttribute('data-om-fonts', '1');
  document.head.appendChild(link);
}

function splitTitle(title: string, line2?: string): { top: string; bottom?: string } {
  if (line2) return { top: title.toUpperCase(), bottom: line2.toUpperCase() };
  if (title.includes(' & ')) {
    const parts = title.split(' & ');
    return { top: parts[0].toUpperCase(), bottom: `& ${parts.slice(1).join(' & ')}`.toUpperCase() };
  }
  return { top: title.toUpperCase() };
}

function Headline({ title, line2, size = 42 }: { title: string; line2?: string; size?: number }) {
  const { top, bottom } = splitTitle(title, line2);
  return (
    <div className="om-headline" style={{ marginBottom: size * 0.15 }}>
      <div style={{
        fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: size,
        color: bottom ? 'var(--om-accent)' : 'var(--om-ink)', lineHeight: 1.05, letterSpacing: '-0.02em',
      }}>{top}</div>
      {bottom && (
        <div style={{
          fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: size,
          color: 'var(--om-ink)', lineHeight: 1.05, letterSpacing: '-0.02em',
        }}>{bottom}</div>
      )}
    </div>
  );
}

function KvTable({ head, body }: { head: string[]; body: string[][] }) {
  return (
    <table className="om-kv" style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'var(--om-body)', fontSize: 14 }}>
      <thead>
        <tr>
          {head.map(h => (
            <th key={h} style={{
              background: 'var(--om-table-head)', color: 'var(--om-white)', textAlign: 'left',
              padding: '8px 10px', fontWeight: 700,
            }}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((row, ri) => (
          <tr key={ri}>
            {row.map((cell, ci) => (
              <td key={ci} style={{
                padding: '7px 10px', color: 'var(--om-ink)',
                background: ri % 2 === 0 ? 'var(--om-cream)' : 'var(--om-wash)',
                borderBottom: '0.5px solid #CBCAC6',
                textAlign: ci === row.length - 1 && head.length === 2 ? 'right' : 'left',
                fontWeight: ci === 0 ? 600 : 400,
              }}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Footer({ model, page, total, note }: { model: OmDeckModel; page: number; total: number; note?: string }) {
  return (
    <div style={{ position: 'absolute', left: '3.3%', right: '3.3%', bottom: '2.2%' }}>
      {note && <div style={{ fontFamily: 'var(--om-body)', fontSize: 12, color: 'var(--om-ink)', marginBottom: 4 }}>{note}</div>}
      <div style={{ fontFamily: 'var(--om-body)', fontSize: 10, color: 'var(--om-taupe)' }}>
        {model.audienceLabel}  ·  Parcel Proforma  ·  Confidential  ·  Preliminary  ·  {page} / {total}
      </div>
    </div>
  );
}

function SlideShell({
  children, cream = true, className = '',
}: { children: React.ReactNode; cream?: boolean; className?: string }) {
  return (
    <div
      className={`om-slide ${className}`}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: `${OM_W} / ${OM_H}`,
        background: cream ? 'var(--om-cream)' : 'var(--om-ink)',
        overflow: 'hidden',
        color: cream ? 'var(--om-ink)' : 'var(--om-white)',
        fontFamily: 'var(--om-body)',
      }}
    >
      {children}
    </div>
  );
}

function TitleSlideView({
  model, s, page, total, still,
}: { model: OmDeckModel; s: OmSlide; page: number; total: number; still?: string | null }) {
  const photo = !!still;
  const ink = photo ? 'var(--om-white)' : 'var(--om-ink)';
  const soft = photo ? 'var(--om-title-sub)' : 'var(--om-taupe)';
  return (
    <SlideShell cream={!photo}>
      {still && (
        <>
          <img
            src={still}
            alt=""
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <div style={{
            position: 'absolute', inset: 0,
            background: 'rgba(82, 73, 39, 0.55)',
          }} />
        </>
      )}
      <div style={{
        position: 'absolute', left: '30%', top: '21%', width: 3, height: '48%',
        background: 'var(--om-gold)',
      }} />
      <div style={{ position: 'absolute', left: '33%', right: '5%', top: '21%' }}>
        <div style={{ fontSize: 15, color: soft, marginBottom: 10 }}>
          {s.bullets?.[0] || model.audienceLabel}
        </div>
        <div style={{
          fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 56,
          lineHeight: 1.0, letterSpacing: '-0.03em', color: ink,
        }}>{s.title}</div>
        {s.titleLine2 && (
          <div style={{
            fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 56,
            lineHeight: 1.0, letterSpacing: '-0.03em', color: ink,
          }}>{s.titleLine2}</div>
        )}
        {s.subtitle && <div style={{ marginTop: 18, fontSize: 15, color: soft }}>{s.subtitle}</div>}
        {s.narrative && (
          <div style={{ marginTop: 14, fontSize: 15, color: soft, maxWidth: '90%' }}>{s.narrative}</div>
        )}
      </div>
      <div style={{
        position: 'absolute', left: '33%', bottom: '3.5%', fontSize: 12, color: 'var(--om-taupe)',
      }}>
        Presented by Parcel Proforma  ·  Confidential  ·  {page} / {total}
      </div>
    </SlideShell>
  );
}

function OverviewSlideView({
  model, s, page, total, planSvg,
}: { model: OmDeckModel; s: OmSlide; page: number; total: number; planSvg?: string | null }) {
  const sources = s.tables?.find(t => /source/i.test(t.head[0])) ?? s.tables?.[0];
  const uses = s.tables?.find(t => /use/i.test(t.head[0])) ?? s.tables?.[1] ?? s.tables?.[0];
  return (
    <SlideShell>
      {/* Two-column flex so the dark rail never collides with the narrative body. */}
      <div style={{
        position: 'absolute', inset: '2.5% 1.2% 6% 3.3%',
        display: 'grid', gridTemplateColumns: '1fr 28%', gap: 14,
        minHeight: 0,
      }}>
        <div style={{ overflow: 'hidden', minWidth: 0 }}>
          <Headline title={s.title} size={36} />
          {s.narrative && (
            <p style={{
              fontSize: 13, lineHeight: 1.35, margin: '0 0 10px', maxWidth: '100%',
              display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden',
            }}>{s.narrative}</p>
          )}
          {sources && uses && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{
                  fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 14,
                  color: 'var(--om-accent)', marginBottom: 4,
                }}>SOURCES</div>
                <KvTable head={sources.head} body={sources.body.slice(0, 5)} />
              </div>
              <div>
                <div style={{
                  fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 14,
                  color: 'var(--om-accent)', marginBottom: 4,
                }}>USES</div>
                <KvTable head={uses.head} body={uses.body.slice(0, 5)} />
              </div>
            </div>
          )}
          {s.steps && s.steps.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{
                fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 14,
                color: 'var(--om-accent)', marginBottom: 6,
              }}>BUSINESS PLAN</div>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, s.steps.length)}, 1fr)`, gap: 8 }}>
                {s.steps.map(step => (
                  <div key={step.n}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{step.n}   {step.title}</div>
                    <div style={{ fontSize: 11, marginTop: 2 }}>{step.when}</div>
                    <div style={{
                      fontSize: 11, marginTop: 3, color: 'var(--om-ink)',
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                    }}>{step.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div style={{
          background: 'var(--om-rail)', color: 'var(--om-white)', padding: '10% 8%',
          boxSizing: 'border-box', overflow: 'hidden',
        }}>
          {(s.rails ?? []).map(rail => (
            <div key={rail.title} style={{ marginBottom: 14 }}>
              <div style={{
                fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 15,
                marginBottom: 6, textTransform: 'uppercase',
              }}>{rail.title}</div>
              {rail.rows.map(([k, v]) => (
                <div key={k} style={{
                  display: 'flex', justifyContent: 'space-between', gap: 8,
                  fontSize: 11, marginBottom: 5, color: 'var(--om-muted)',
                }}>
                  <span>{k}</span>
                  <span style={{
                    color: 'var(--om-white)',
                    fontWeight: /IRR|multiple/i.test(k) ? 700 : 400,
                  }}>{v}</span>
                </div>
              ))}
            </div>
          ))}
          {planSvg && (
            <div
              style={{ marginTop: 6, background: 'var(--om-cream)', borderRadius: 2, overflow: 'hidden', maxHeight: 72 }}
              dangerouslySetInnerHTML={{
                __html: planSvg.startsWith('data:')
                  ? `<img src="${planSvg}" alt="" style="width:100%;display:block" />`
                  : planSvg,
              }}
            />
          )}
        </div>
      </div>
      <Footer model={model} page={page} total={total} note={s.note} />
    </SlideShell>
  );
}

function ReturnsSlideView({
  model, s, page, total,
}: { model: OmDeckModel; s: OmSlide; page: number; total: number }) {
  const callouts = s.callouts ?? [];
  return (
    <SlideShell>
      <div style={{ position: 'absolute', inset: '4% 3.3% 8% 3.3%' }}>
        <Headline title={s.title} line2={s.titleLine2 ?? '& exit'} size={32} />
        {s.subtitle && <div style={{ fontSize: 13, marginBottom: 12 }}>{s.subtitle}</div>}
        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, callouts.length)}, 1fr)`,
          gap: 10,
          marginBottom: 16,
        }}>
          {callouts.map((c, i) => {
            const onInk = i === 0 || i === 1 || i === 4 || i === 5;
            return (
              <div key={c.label} style={{
                background: onInk ? 'var(--om-ink)' : 'transparent',
                padding: '14px 12px',
                minHeight: 72,
              }}>
                <div style={{
                  fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 28,
                  color: onInk ? 'var(--om-white)' : 'var(--om-ink)', lineHeight: 1.1,
                }}>{c.value}</div>
                <div style={{
                  fontSize: 11, marginTop: 6,
                  color: onInk ? 'var(--om-muted)' : 'var(--om-taupe)',
                }}>{c.label}</div>
              </div>
            );
          })}
        </div>
        {s.tables?.[0] && (
          <>
            <div style={{
              fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 13,
              color: 'var(--om-accent)', marginBottom: 6,
            }}>EXIT CAP RATE SENSITIVITY</div>
            <KvTable head={s.tables[0].head} body={s.tables[0].body} />
          </>
        )}
      </div>
      <Footer model={model} page={page} total={total} note={s.note} />
    </SlideShell>
  );
}

function GenericSlideView({
  model, s, page, total, planSvg, still,
}: {
  model: OmDeckModel; s: OmSlide; page: number; total: number;
  planSvg?: string | null; still?: string | null;
}) {
  const isGap = s.kind === 'module_gap';
  return (
    <SlideShell>
      <div style={{ position: 'absolute', inset: '3.5% 3.3% 8% 3.3%', overflow: 'hidden' }}>
        {s.kind === 'section_break' ? (
          <div style={{ display: 'flex', gap: 14, alignItems: 'stretch', marginTop: '18%' }}>
            <div style={{ width: 4, background: 'var(--om-gold)', flexShrink: 0 }} />
            <div>
              <Headline title={s.title} line2={s.titleLine2} size={36} />
              {s.narrative && <p style={{ fontSize: 14, color: 'var(--om-taupe)' }}>{s.narrative}</p>}
            </div>
          </div>
        ) : (
          <>
            <Headline title={s.title} line2={s.titleLine2} size={s.kind === 'risks' ? 36 : 34} />
            {s.subtitle && (
              <div style={{ fontSize: 13, color: 'var(--om-taupe)', fontStyle: 'italic', marginBottom: 8 }}>{s.subtitle}</div>
            )}
            {isGap && (
              <div style={{
                background: 'var(--om-wash)', padding: '10px 12px', marginBottom: 10,
                fontSize: 11, fontWeight: 700,
              }}>
                MODULE NOT YET WIRED TO THIS REVISION — SHOWN SO THE PACKAGE STAYS INSTITUTIONALLY COMPLETE
              </div>
            )}
            {s.narrative && (
              <p style={{ fontSize: 14, fontWeight: 600, margin: '0 0 10px', lineHeight: 1.35 }}>{s.narrative}</p>
            )}
            {s.callouts && s.callouts.length > 0 && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${Math.min(3, s.callouts.length)}, 1fr)`,
                gap: 10, marginBottom: 12,
              }}>
                {s.callouts.map(c => (
                  <div key={c.label} style={{
                    background: 'var(--om-white)', borderLeft: '4px solid var(--om-accent)',
                    padding: '10px 12px',
                  }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--om-taupe)', textTransform: 'uppercase' }}>{c.label}</div>
                    <div style={{
                      fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 20, marginTop: 4,
                    }}>{c.value}</div>
                  </div>
                ))}
              </div>
            )}
            {s.riskTable && (
              <KvTable
                head={['Risk', 'Underwriting assumption', 'Mitigation / outstanding diligence']}
                body={s.riskTable}
              />
            )}
            {s.tables?.map((t, i) => (
              <div key={i} style={{ marginBottom: 12 }}>
                <KvTable head={t.head} body={t.body} />
              </div>
            ))}
            {s.rows && !s.tables?.length && !s.riskTable && (
              <KvTable head={['Item', 'Value']} body={s.rows} />
            )}
            {s.bullets && s.bullets.length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 14, lineHeight: 1.45 }}>
                {s.bullets.map(b => <li key={b}>{b}</li>)}
              </ul>
            )}
            {s.steps && s.steps.length > 0 && s.kind === 'investment_terms' && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${s.steps.length}, 1fr)`,
                gap: 8, marginTop: 8,
              }}>
                {s.steps.map(step => (
                  <div key={step.n} style={{
                    background: 'var(--om-white)', borderTop: '4px solid var(--om-accent)', padding: 10,
                  }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{step.n}   {step.title}</div>
                    <div style={{ color: 'var(--om-accent)', fontWeight: 700, fontSize: 12, marginTop: 6 }}>{step.when}</div>
                    <div style={{ color: 'var(--om-taupe)', fontSize: 12, marginTop: 6 }}>{step.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {(s.includePlan && planSvg) || (s.includeStill && still) ? (
        <img
          src={s.includeStill && still ? still : (planSvg?.startsWith('data:') ? planSvg : undefined)}
          alt=""
          style={{ position: 'absolute', right: '3.5%', bottom: '10%', width: '22%', maxHeight: '22%', objectFit: 'contain' }}
        />
      ) : null}
      <Footer model={model} page={page} total={total} note={s.note} />
    </SlideShell>
  );
}

export function OmSlideView({
  model, slide, index, total, planSvg, stillDataUrl,
}: {
  model: OmDeckModel;
  slide: OmSlide;
  index: number;
  total: number;
  planSvg?: string | null;
  stillDataUrl?: string | null;
}) {
  const page = index + 1;
  if (slide.prims) return <PrimSlideView slide={slide} />;
  if (slide.kind === 'title') {
    return <TitleSlideView model={model} s={slide} page={page} total={total} still={stillDataUrl} />;
  }
  if (slide.kind === 'overview' && (slide.rails?.length || slide.steps?.length)) {
    return <OverviewSlideView model={model} s={slide} page={page} total={total} planSvg={planSvg} />;
  }
  if (slide.kind === 'returns') {
    return <ReturnsSlideView model={model} s={slide} page={page} total={total} />;
  }
  if (slide.kind === 'pricing_band') {
    const caps = slide.bullets ?? [];
    const showArrows = caps.length > 0 && caps.every(c => /^a unit/i.test(c.trim()));
    const shown = (slide.callouts ?? []).slice(0, showArrows ? 3 : 4);
    return (
      <SlideShell>
        <div style={{ position: 'absolute', inset: '4% 3.3% 8% 3.3%' }}>
          <Headline title={slide.title} line2={slide.titleLine2} size={32} />
          {slide.narrative && <p style={{ fontSize: 14, marginBottom: 18, lineHeight: 1.35 }}>{slide.narrative}</p>}
          <div style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${Math.max(1, shown.length)}, 1fr)`,
            gap: showArrows ? 28 : 16,
          }}>
            {shown.map((c, i) => (
              <div key={c.label} style={{ position: 'relative' }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{c.label}</div>
                <div style={{
                  fontFamily: 'var(--om-display)', fontWeight: 700,
                  fontSize: shown.length >= 4 ? 34 : 42, margin: '8px 0',
                }}>{c.value}</div>
                <div style={{ fontSize: 12 }}>{caps[i]}</div>
                {showArrows && i < shown.length - 1 && (
                  <div style={{
                    position: 'absolute', right: -22, top: 36,
                    color: 'var(--om-accent)', fontSize: 22, fontWeight: 700,
                  }}>→</div>
                )}
              </div>
            ))}
          </div>
          {slide.tables?.[0] && (
            <div style={{ marginTop: 16 }}>
              <KvTable head={slide.tables[0].head} body={slide.tables[0].body} />
            </div>
          )}
        </div>
        <Footer model={model} page={page} total={total} note={slide.note} />
      </SlideShell>
    );
  }
  if (slide.kind === 'floor_plans' || slide.kind === 'elevations') {
    const plates = (slide.plates ?? []).slice(0, 6);
    const cols = plates.length <= 2 ? Math.max(1, plates.length) : plates.length <= 4 ? 2 : 3;
    return (
      <SlideShell>
        <div style={{ position: 'absolute', inset: '3.5% 3.3% 8% 3.3%' }}>
          <Headline title={slide.title} line2={slide.titleLine2} size={32} />
          {slide.narrative && <p style={{ fontSize: 13, marginBottom: 10, lineHeight: 1.35 }}>{slide.narrative}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10 }}>
            {plates.map(p => {
              const src = p.image
                || (p.svg
                  ? (p.svg.startsWith('data:')
                    ? p.svg
                    : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.svg)}`)
                  : null);
              return (
                <div key={p.label}>
                  <div style={{ height: 110, background: 'var(--om-wash)', overflow: 'hidden' }}>
                    {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : null}
                  </div>
                  <div style={{ fontSize: 10, textAlign: 'center', marginTop: 4 }}>{p.label}</div>
                </div>
              );
            })}
          </div>
        </div>
        <Footer model={model} page={page} total={total} note={slide.note} />
      </SlideShell>
    );
  }
  if (slide.kind === 'kpi_band' || slide.kind === 'hero_media') {
    const preferStill = slide.includeStill !== false && !!stillDataUrl;
    const preferPlan = !!planSvg && (
      slide.includePlan === true
      || (!preferStill && slide.includeStill !== false)
    ) && !preferStill;
    const planData = planSvg
      ? (planSvg.startsWith('data:')
        ? planSvg
        : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(planSvg)}`)
      : null;
    const heroSrc = preferStill
      ? stillDataUrl
      : preferPlan
        ? planData
        : stillDataUrl || planData;
    const sideFacts = slide.kind === 'hero_media' && !!slide.rows?.length;
    return (
      <SlideShell>
        <div style={{ position: 'absolute', inset: '3.5% 3.3% 8% 3.3%' }}>
          <Headline title={slide.title} line2={slide.titleLine2} size={34} />
          {slide.narrative && <p style={{ fontSize: 14, marginBottom: 10, lineHeight: 1.35 }}>{slide.narrative}</p>}
          <div style={{
            display: sideFacts ? 'grid' : 'block',
            gridTemplateColumns: sideFacts ? '1.7fr 1fr' : undefined,
            gap: sideFacts ? 14 : undefined,
          }}>
            <div style={{
              height: slide.kind === 'hero_media' ? (sideFacts ? 200 : 210) : 150,
              marginBottom: sideFacts ? 0 : 12, overflow: 'hidden', background: 'var(--om-wash)',
            }}>
              {heroSrc ? (
                <img
                  src={heroSrc}
                  alt=""
                  style={{
                    width: '100%', height: '100%',
                    objectFit: preferPlan || slide.includePlan === true ? 'contain' : 'cover',
                  }}
                />
              ) : null}
            </div>
            {sideFacts && (
              <div>
                {slide.rows!.map(([k, v], i) => (
                  <div key={k} style={{
                    padding: '8px 0',
                    borderBottom: i < slide.rows!.length - 1 ? '1px solid var(--om-rule, #CBCAC6)' : undefined,
                  }}>
                    <div style={{ fontSize: 11, color: 'var(--om-taupe)' }}>{k}</div>
                    <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{v}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {slide.callouts && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${slide.callouts.length}, 1fr)`,
              gap: 8, marginTop: 10,
            }}>
              {slide.callouts.map(c => (
                <div key={c.label}>
                  <div style={{ fontFamily: 'var(--om-display)', fontWeight: 700, fontSize: 22 }}>{c.value}</div>
                  <div style={{ fontSize: 11, marginTop: 4 }}>{c.label}</div>
                </div>
              ))}
            </div>
          )}
          {!sideFacts && slide.rows && (
            <div style={{ marginTop: 8 }}>
              {slide.rows.map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: 'var(--om-taupe)' }}>{k}</span><span style={{ fontWeight: 700 }}>{v}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <Footer model={model} page={page} total={total} note={slide.note} />
      </SlideShell>
    );
  }
  return (
    <GenericSlideView
      model={model} s={slide} page={page} total={total}
      planSvg={planSvg} still={stillDataUrl}
    />
  );
}

/** Compact card thumbnail — scaled title slide (full overview lives in Preview). */
export const OmDeckThumb: React.FC<{
  model: OmDeckModel;
  planSvg?: string | null;
  stillDataUrl?: string | null;
}> = ({ model, planSvg, stillDataUrl }) => {
  useEffect(() => { ensureOmFonts(); }, []);
  const title = model.slides.find(s => s.kind === 'title') ?? model.slides[0];
  const total = model.slides.length;
  const scale = 0.42;
  return (
    <div
      data-testid="documents-om-preview"
      className="om-deck-thumb"
      style={{
        ...omCssVars,
        border: '1px solid #D9D4C7',
        borderRadius: 8,
        overflow: 'hidden',
        background: 'var(--om-cream)',
        boxShadow: '0 1px 2px rgba(82,73,39,0.08)',
      } as React.CSSProperties}
    >
      {title && (
        <div style={{
          position: 'relative',
          width: '100%',
          aspectRatio: `${OM_W} / ${OM_H}`,
          overflow: 'hidden',
        }}>
          <div style={{
            width: `${100 / scale}%`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}>
            <OmSlideView
              model={model} slide={title} index={0} total={total}
              planSvg={planSvg} stillDataUrl={stillDataUrl}
            />
          </div>
        </div>
      )}
      <div style={{
        padding: '8px 12px', fontSize: 11, color: 'var(--om-taupe)',
        fontFamily: 'var(--om-body)', background: 'var(--om-cream)',
        borderTop: '1px solid var(--om-rule)',
      }}>
        {model.slides.length} slides · {model.audienceLabel} · matches download
      </div>
    </div>
  );
};

/** Full-screen preview / print-to-PDF of every slide in Callington formatting. */
export const OmDeckPreviewModal: React.FC<{
  model: OmDeckModel;
  planSvg?: string | null;
  stillDataUrl?: string | null;
  onClose: () => void;
}> = ({ model, planSvg, stillDataUrl, onClose }) => {
  useEffect(() => { ensureOmFonts(); }, []);
  const [idx, setIdx] = useState(0);
  const total = model.slides.length;
  const slide = model.slides[idx];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIdx(i => Math.min(total - 1, i + 1));
      if (e.key === 'ArrowLeft') setIdx(i => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, total]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="om-deck-preview-modal fixed inset-0 z-50 flex flex-col"
      data-testid="documents-om-preview-modal"
      data-escape-self
      style={{ ...omCssVars, background: '#1a1810' } as React.CSSProperties}
    >
      <style>{`
        @media print {
          html, body { margin: 0 !important; width: auto !important; height: auto !important; overflow: visible !important; }
          body > :not(.om-deck-preview-modal) { display: none !important; }
          .om-deck-preview-modal {
            position: static !important;
            display: block !important;
            overflow: visible !important;
            background: white !important;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }
          .om-no-print { display: none !important; }
          .om-print-stack { display: block !important; }
          .om-print-page {
            width: 13.333in;
            height: 7.5in;
            overflow: hidden;
            break-inside: avoid;
          }
          .om-print-page:not(:last-child) { break-after: page; }
          @page { size: 13.333in 7.5in; margin: 0; }
        }
      `}</style>

      <div className="om-no-print flex items-center gap-3 px-4 py-2 text-white" style={{ background: '#524927' }}>
        <span className="text-sm font-medium" style={{ fontFamily: 'var(--om-body)' }}>
          {model.audienceLabel} — preview matches PPTX / print PDF
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto rounded px-3 py-1 text-sm"
          style={{ background: '#AF8D6E', color: '#FFFDF8' }}
          data-testid="documents-om-preview-print"
        >
          Print / Save as PDF
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-3 py-1 text-sm"
          style={{ background: '#443D23', color: '#FFFDF8' }}
          data-testid="documents-om-preview-close"
        >
          Close
        </button>
      </div>

      <div className="om-no-print flex flex-1 flex-col items-center justify-center gap-3 overflow-auto p-4">
        <div style={{ width: 'min(1100px, 96vw)' }}>
          {slide && (
            <OmSlideView
              model={model} slide={slide} index={idx} total={total}
              planSvg={planSvg} stillDataUrl={stillDataUrl}
            />
          )}
        </div>
        <div className="flex items-center gap-3 text-sm text-[#EDE9DE]" style={{ fontFamily: 'var(--om-body)' }}>
          <button
            type="button"
            disabled={idx <= 0}
            onClick={() => setIdx(i => i - 1)}
            className="rounded border border-[#7D765B] px-3 py-1 disabled:opacity-40"
            data-testid="documents-om-preview-prev"
          >
            Previous
          </button>
          <span data-testid="documents-om-preview-page">{idx + 1} / {total}</span>
          <button
            type="button"
            disabled={idx >= total - 1}
            onClick={() => setIdx(i => i + 1)}
            className="rounded border border-[#7D765B] px-3 py-1 disabled:opacity-40"
            data-testid="documents-om-preview-next"
          >
            Next
          </button>
        </div>
      </div>

      {/* Print stack: all slides, hidden on screen */}
      <div className="om-print-stack" style={{ display: 'none' }}>
        {model.slides.map((s, i) => (
          <div className="om-print-page" key={`${s.kind}-${i}`}>
            <OmSlideView model={model} slide={s} index={i} total={total}
              planSvg={planSvg} stillDataUrl={stillDataUrl} />
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
};

/** Build the same deck model the PPTX download uses (no pptxgen). */
export function useOmPreviewModel(
  buildInput: ((audience: OmAudience) => OmDeckInput) | null | undefined,
  audience: OmAudience,
): OmDeckModel | null {
  return useMemo(() => {
    if (!buildInput) return null;
    try {
      return buildOmDeckModel(buildInput(audience));
    } catch {
      return null;
    }
  }, [buildInput, audience]);
}
