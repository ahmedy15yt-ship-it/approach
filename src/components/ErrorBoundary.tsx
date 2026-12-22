import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'حدث خطأ غير متوقع داخل التطبيق.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Nahj Runtime Error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0D0D10] text-[#F4EFE6] flex items-center justify-center p-6 font-['Cairo',sans-serif]"
        >
          <div className="max-w-md w-full rounded-3xl bg-[#19191F] border border-[#D4AF37]/30 p-7 text-center shadow-2xl">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-500/15 border border-[#D4AF37]/40 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-[#F3DFA2]" />
            </div>
            <h1 className="text-xl font-black text-[#F3DFA2] mb-2">
              حدث عطل مفاجئ في العرض
            </h1>
            <p className="text-sm text-[#CFC7B5] leading-relaxed mb-6">
              لا تقلق، بياناتك ومهامك محفوظة بأمان. اضغط لإعادة المحاولة أو تحديث الصفحة.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-bold transition-colors cursor-pointer"
              >
                المحاولة مجدداً
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="px-5 py-2.5 rounded-xl btn-luxury-gold text-[#09090B] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>تحديث التطبيق</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
