import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, LayoutGrid } from 'lucide-react';

/**
 * Catches an unexpected error in a screen and shows a way out instead of a blank page. After a new version of
 * the site is published, a screen's file may no longer exist in an open tab: the page then reloads itself once.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
    if (/dynamically imported module|Importing a module script failed|Loading chunk/i.test(error.message)) {
      try { if (!sessionStorage.getItem('cm-reloaded')) { sessionStorage.setItem('cm-reloaded', '1'); location.reload(); } } catch { /* storage unavailable */ }
    }
  }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    const ar = document.documentElement.lang === 'ar';
    return (
      <main className="flex h-full items-center justify-center bg-canvas p-6">
        <div className="card max-w-md p-6 text-center" role="alert">
          <h1 className="text-[18px] font-bold">{ar ? 'حدث خطأ غير متوقع' : 'Something went wrong'}</h1>
          <p className="mt-2 text-[13.5px] text-muted">{ar ? 'مشاريعك محفوظة في المتصفح. أعد تحميل الصفحة أو عد إلى مشاريعك.' : 'Your projects are saved in the browser. Reload the page or go back to your projects.'}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button className="btn btn-primary" onClick={() => location.reload()}><RotateCcw size={15} />{ar ? 'إعادة التحميل' : 'Reload'}</button>
            <a className="btn" href="#/dashboard" onClick={() => this.setState({ error: null })}><LayoutGrid size={15} />{ar ? 'مشاريعي' : 'My projects'}</a>
          </div>
          <details className="mt-4 text-start text-[12px] text-muted"><summary className="cursor-pointer">{ar ? 'التفاصيل' : 'Details'}</summary><pre className="mono mt-2 overflow-auto whitespace-pre-wrap">{e.message}</pre></details>
        </div>
      </main>
    );
  }
}
