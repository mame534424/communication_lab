import { useEffect, useState } from 'react';
import { AMModulationLab } from './labs/AMModulationLab';
import { DashboardView, type ActiveRoute } from './labs/DashboardView';
import { DsbScLab } from './labs/DsbScLab';
import { ExperimentComparisonLab } from './labs/ExperimentComparisonLab';
import { FmLab } from './labs/FmLab';
import { PmLab } from './labs/PmLab';
import { SignalGeneratorLab } from './labs/SignalGeneratorLab';
import { SsbScLab } from './labs/SsbScLab';
import { TheoryAndHelpView } from './labs/TheoryAndHelpView';

const NAV_ITEMS: { id: ActiveRoute; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'signals', label: 'Signals & Transforms' },
  { id: 'am', label: 'AM Modulation' },
  { id: 'dsb', label: 'DSB-SC' },
  { id: 'ssb', label: 'SSB-SC' },
  { id: 'pm', label: 'PM' },
  { id: 'fm', label: 'FM' },
  { id: 'comparison', label: 'Compare Lab' },
  { id: 'theory', label: 'Theory & Tests' },
];

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('dashboard');
  const isSplitLab = route !== 'dashboard' && route !== 'theory';

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header
        className={
          isSplitLab
            ? 'shrink-0 border-b border-slate-200 bg-white'
            : 'sticky top-0 z-30 shrink-0 border-b border-slate-200 bg-white/95 backdrop-blur-xs'
        }
      >
        <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-4 px-5 py-2.5">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setRoute('dashboard')}
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-blue-700 transition-colors"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            End-to-End Communication Systems Simulator
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav
            aria-label="Primary simulator navigation"
            className="flex items-center gap-1.5 overflow-x-auto py-0.5 text-xs sm:text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setRoute(item.id)}
                  className={`rounded-md px-2.5 py-1.5 whitespace-nowrap shrink-0 border transition-all ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white font-semibold shadow-xs'
                      : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="hidden lg:flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setRoute(route === 'theory' ? 'signals' : 'theory')}
              className={`rounded-md border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                route === 'theory'
                  ? 'border-blue-600 bg-blue-50 text-blue-800 hover:bg-blue-100'
                  : 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {route === 'theory' ? 'Signals Lab' : 'Theory & Tests'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Simulator Stage */}
      <main
        className={
          isSplitLab
            ? 'mx-auto flex w-full max-w-[1480px] flex-1 flex-col px-4 py-3 sm:px-6'
            : 'mx-auto w-full max-w-[1440px] flex-1 px-6 py-6'
        }
      >
        {route === 'dashboard' && <DashboardView onNavigate={setRoute} />}
        {route === 'signals' && <SignalGeneratorLab />}
        {route === 'am' && <AMModulationLab />}
        {route === 'dsb' && <DsbScLab />}
        {route === 'ssb' && <SsbScLab />}
        {route === 'pm' && <PmLab />}
        {route === 'fm' && <FmLab />}
        {route === 'comparison' && <ExperimentComparisonLab />}
        {route === 'theory' && <TheoryAndHelpView />}
      </main>

      {/* Quiet Footer */}
      <footer
        className={`shrink-0 border-t border-slate-200 bg-white ${
          isSplitLab ? 'lg:hidden' : ''
        }`}
      >
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-6 py-3.5 text-xs text-slate-500">
          <span>
            End-to-End Communication Systems Simulator · Browser DSP Engine
          </span>
          <span>
            Browser DSP Engine · Signals &amp; Transforms, AM Superheterodyne, DSB-SC, SSB-SC, PM &amp; FM
          </span>
        </div>
      </footer>
    </div>
  );
}
