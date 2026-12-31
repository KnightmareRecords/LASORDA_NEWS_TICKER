'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

// Folded contents keep their width (unlike display: none): the sliders measure themselves when the page loads
// and would otherwise lose their handles. Invisible also takes them out of the tab order.
const FOLDED = 'invisible h-0 overflow-hidden';

/**
 * A big collapsible section of the control panel. Folding only hides the contents: they stay loaded, so
 * unsaved changes survive. Whether it is open is remembered in this browser.
 */
export function PanelSection({ id, title, icon, summary, actions, defaultOpen = false, children }: { id: string; title: string; icon: ReactNode; summary?: ReactNode; actions?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const storageKey = `panel-open-${id}`;
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) setOpen(saved === 'yes');
    } catch {
      // storage blocked: keep the default
    }
  }, [storageKey]);
  function toggle() {
    setOpen(!open);
    try {
      window.localStorage.setItem(storageKey, open ? 'no' : 'yes');
    } catch {
      // not remembered, still works
    }
  }

  return (
    <section className="mb-5 rounded-2xl border border-white/10 bg-[#0c1019]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
        <h2 className="min-w-0 flex-1 basis-56 text-lg font-bold uppercase tracking-wide sm:text-xl">
          <button type="button" aria-expanded={open} aria-controls={`panel-${id}`} onClick={toggle} className="flex w-full items-center gap-3 rounded-lg py-1 text-left uppercase outline-none focus-visible:ring-2 focus-visible:ring-[#ffb000]">
            <ChevronDown className={`size-5 shrink-0 text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} />
            <span className="shrink-0 text-[#ffb000]">{icon}</span>
            {title}
          </button>
        </h2>
        {summary}
        {actions}
      </div>
      <div id={`panel-${id}`} className={open ? undefined : FOLDED}>
        <div className="border-t border-white/10 p-4 sm:p-6">{children}</div>
      </div>
    </section>
  );
}

/** Tabs inside a section. Every tab stays loaded, so switching never loses typed text. */
export function PanelTabs({ label, tabs }: { label: string; tabs: { id: string; title: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const list = useRef<HTMLDivElement>(null);

  // Arrow keys move between tabs, as in any tab list.
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (tabs.findIndex((tab) => tab.id === active) + step + tabs.length) % tabs.length;
    setActive(tabs[next].id);
    list.current?.querySelectorAll('button')[next].focus();
  }

  return (
    <>
      <div ref={list} role="tablist" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown} className="mb-5 flex flex-wrap gap-1.5 text-sm font-semibold outline-none">
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" id={`tab-${tab.id}`} aria-selected={tab.id === active} aria-controls={`tabpanel-${tab.id}`} tabIndex={tab.id === active ? 0 : -1} onClick={() => setActive(tab.id)} className={`rounded-lg border px-3.5 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[#ffb000] ${tab.id === active ? 'border-[#ffb000]/60 bg-[#ffb000]/15 text-[#ffc13b]' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'}`}>
            {tab.title}
          </button>
        ))}
      </div>
      {tabs.map((tab) => <div key={tab.id} role="tabpanel" id={`tabpanel-${tab.id}`} aria-labelledby={`tab-${tab.id}`} className={tab.id === active ? undefined : FOLDED}>{tab.content}</div>)}
    </>
  );
}
