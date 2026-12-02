import {AlertTriangle, RefreshCw} from 'lucide-react';
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: '', isQuota: false};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedMsg = error.message || 'Terjadi kesalahan pada aplikasi.';
    let isQuota = parsedMsg.toLowerCase().includes('quota exceeded');

    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed?.error) {
        isQuota = parsed.error.toLowerCase().includes('quota exceeded');
        parsedMsg = parsed.error;
      }
    } catch {
      // Raw string error
    }

    return {
      hasError: true,
      message: parsedMsg,
      isQuota,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Wildtech SIG ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-slate-900">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2.5 text-red-700">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="text-base font-bold">
                {this.state.isQuota
                  ? 'Batas Kuota Harian Database Tercapai'
                  : 'Gangguan Koneksi Database'}
              </h1>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              {this.state.isQuota
                ? 'Kuota baca/tulis gratis harian Firestore telah penuh dan akan direset otomatis besok.'
                : 'Terjadi kendala saat mengakses data cloud. Data survei lokal Anda tetap aman di perangkat.'}
            </p>
            <p className="mt-2 rounded-lg bg-slate-100 p-2.5 font-mono-data text-[11px] break-words text-slate-700">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-900 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
