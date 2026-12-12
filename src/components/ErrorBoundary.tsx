import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred in the studio.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Studio ErrorBoundary caught error:', error, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070B0E] text-[#F1F5F6] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0D1418] border border-[#24353F] rounded-lg p-6 space-y-4">
            <h1 className="font-display text-2xl font-bold text-[#F1F5F6]">
              Studio Recovery Needed
            </h1>
            <p className="text-sm text-[#A2B3BC] leading-relaxed">
              Something interrupted the workspace. Your saved drafts remain safe—try recovering
              this view first without losing your session.
            </p>
            <div className="p-3 bg-[#090F13] border border-[#1E2E37] rounded text-xs font-mono text-[#FCA5A5] break-words max-h-40 overflow-y-auto">
              {this.state.message}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-4 py-2 text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer transition-colors"
              >
                Retry Workspace
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-medium text-[#D4D4D8] bg-[#13181E] hover:bg-[#1A242C] border border-[#24353F] rounded-md cursor-pointer transition-colors"
              >
                Reload Studio
              </button>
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
 * and provides an instant "Retry Section" action without reloading the page.
 */
export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'This section encountered an unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(
      `SectionErrorBoundary (${this.props.sectionName}) caught error:`,
      error,
      info.componentStack
    );
  }

  componentDidUpdate(prevProps: SectionErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  handleRetrySection = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="section-error-fallback"
          className="max-w-lg mx-auto my-10 px-4"
        >
          <div className="rounded-xl border border-white/[0.1] bg-[#111419] p-6 space-y-3.5 shadow-xl">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                {this.props.sectionName} hit a temporary snag
              </h2>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                Your session, drafts, and other workspace tabs are completely unaffected.
              </p>
            </div>
            {this.state.message && (
              <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-white/[0.08] text-[11px] font-mono text-rose-300 break-words max-h-28 overflow-y-auto">
                {this.state.message}
              </div>
            )}
            <button
              type="button"
              onClick={this.handleRetrySection}
              className="inline-flex items-center justify-center min-h-[38px] px-4 rounded-lg bg-[#F59E0B] hover:bg-amber-400 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
            >
              Retry Section
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
