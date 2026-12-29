'use client';

import React, { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

export type UiTheme = 'dark' | 'light';

const THEME_STORAGE_KEY = 'streetline_ui_theme';
const listeners = new Set<() => void>();

function readClientTheme(): UiTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function getServerTheme(): UiTheme {
  return 'dark';
}

function subscribeTheme(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      applyTheme(e.newValue === 'light' ? 'light' : 'dark');
      onStoreChange();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(onStoreChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function applyTheme(theme: UiTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#dce3ec' : '#0c0e12');
  }
}

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const theme = useSyncExternalStore(subscribeTheme, readClientTheme, getServerTheme);

  const toggle = () => {
    const next: UiTheme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
    listeners.forEach((fn) => fn());
  };

  const isLight = theme === 'light';

  return (
    <button
      type="button"
      data-testid="theme-toggle"
      onClick={toggle}
      aria-label={isLight ? 'Switch panels to dark theme' : 'Switch panels to light theme'}
      aria-pressed={isLight}
      title={isLight ? 'Dark panels' : 'Light panels (titanium silver)'}
      className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[11px] font-display uppercase border cursor-pointer transition-colors shrink-0 ${
        isLight
          ? 'bg-[#e8edf4]/95 text-[#0f172a] border-[#0f172a]/25 hover:bg-white'
          : 'bg-[#0c0f14]/88 text-slate-100 border-white/20 hover:bg-[#1c2330]'
      } ${className}`}
    >
      {isLight ? <Moon className="w-3.5 h-3.5 text-[#334155]" /> : <Sun className="w-3.5 h-3.5 text-[#f5d000]" />}
      <span className="hidden sm:inline">{isLight ? 'Dark' : 'Light'}</span>
    </button>
  );
}
