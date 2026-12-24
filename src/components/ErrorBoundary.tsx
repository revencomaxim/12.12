import React from 'react';
import { attemptGuardedChunkReload, isChunkLoadError } from '../utils/chunkLoadRecovery';
import { translateFromActiveLanguage } from '../i18n/LanguageContext';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || translateFromActiveLanguage('workspace:errorBoundary.unexpectedStudioError'),
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Studio ErrorBoundary caught error:', error, info.componentStack);
    if (isChunkLoadError(error)) {
      attemptGuardedChunkReload('root-error-boundary');
    }
  }

  handleRetry = () => {
    if (this.state.isChunkError) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: '', isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070B0E] text-[#F1F5F6] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0D1418] border border-[#24353F] rounded-lg p-6 space-y-4">
            <h1 className="font-display text-2xl font-bold text-[#F1F5F6]">{translateFromActiveLanguage('workspace:errorBoundary.studioRecoveryNeeded')}</h1>
            <p className="text-sm text-[#A2B3BC] leading-relaxed">
              {this.state.isChunkError
                ? translateFromActiveLanguage('workspace:errorBoundary.chunkErrorDesc')
                : translateFromActiveLanguage('workspace:errorBoundary.genericErrorDesc')}
            </p>
            <div className="p-3 bg-[#090F13] border border-[#1E2E37] rounded text-xs font-mono text-[#FCA5A5] break-words max-h-40 overflow-y-auto">
              {this.state.message}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-4 py-2 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer transition-colors"
              >
                {this.state.isChunkError ? translateFromActiveLanguage('workspace:errorBoundary.reloadApp') : translateFromActiveLanguage('workspace:errorBoundary.retryWorkspace')}
              </button>
              {!this.state.isChunkError && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 text-sm font-medium text-[#D4D4D8] bg-[#13181E] hover:bg-[#1A242C] border border-[#24353F] rounded-md cursor-pointer transition-colors"
                >{translateFromActiveLanguage('workspace:errorBoundary.reloadStudio')}</button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

interface SectionErrorBoundaryProps {
  sectionName: string;
  resetKey?: string;
  children: React.ReactNode;
}

/**
 * Non-reloading section-level ErrorBoundary for workspace views.
 * Isolates rendering or third-party media payload errors inside a single section
 * and provides an instant "Retry Section" action without reloading the page
 * (or "Reload App" when a stale deploy chunk fails to load).
 */
export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || translateFromActiveLanguage('workspace:errorBoundary.unexpectedSectionError'),
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(
      `SectionErrorBoundary (${this.props.sectionName}) caught error:`,
      error,
      info.componentStack
    );
    if (isChunkLoadError(error)) {
      attemptGuardedChunkReload('error-boundary');
    }
  }

  componentDidUpdate(prevProps: SectionErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '', isChunkError: false });
    }
  }

  handleRetrySection = () => {
    if (this.state.isChunkError) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: '', isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="section-error-fallback"
          className="max-w-lg mx-auto my-10 px-4"
        >
          <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-6 space-y-3.5 shadow-xl">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#f7f8f8]">
                {this.props.sectionName}{translateFromActiveLanguage('workspace:errorBoundary.hitATemporarySnag')}</h2>
              <p className="text-xs text-[#8a8f98] leading-relaxed">
                {this.state.isChunkError
                  ? translateFromActiveLanguage('workspace:errorBoundary.sectionChunkErrorDesc')
                  : translateFromActiveLanguage('workspace:errorBoundary.sectionSafeDesc')}
              </p>
            </div>
            {this.state.message && (
              <div className="p-2.5 rounded-lg bg-[#08090a] border border-white/[0.09] text-[11px] font-mono text-rose-300 break-words max-h-28 overflow-y-auto">
                {this.state.message}
              </div>
            )}
            <button
              type="button"
              data-testid="section-error-action-btn"
              onClick={this.handleRetrySection}
              className="inline-flex items-center justify-center min-h-[44px] md:min-h-[38px] px-4 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors"
            >
              {this.state.isChunkError ? translateFromActiveLanguage('workspace:errorBoundary.reloadApp') : translateFromActiveLanguage('workspace:errorBoundary.retrySection')}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
