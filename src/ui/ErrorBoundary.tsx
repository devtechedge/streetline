'use client';

import React from 'react';
import { RotateCcw, AlertTriangle } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering error' };
  }

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 bg-[#0c0e12] text-[#f4f6f8] flex items-center justify-center p-6">
          <div className="hud-panel max-w-md w-full p-6 text-center">
            <AlertTriangle className="w-10 h-10 text-[#f5d000] mx-auto mb-3" />
            <h1 className="font-display text-2xl uppercase tracking-tight mb-2">Graphics Interrupted</h1>
            <p className="text-sm text-slate-300 mb-5">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="skew-accent inline-flex items-center gap-2 bg-[#f5d000] text-[#0c0e12] font-display px-6 py-2.5 text-sm uppercase cursor-pointer"
            >
              <span className="unskew-text inline-flex items-center gap-2">
                <RotateCcw className="w-4 h-4" />
                Reload Game
              </span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
