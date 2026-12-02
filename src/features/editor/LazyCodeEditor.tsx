import { lazy, Suspense, type ComponentProps } from 'react';
import type { CodeEditor as Editor } from './CodeEditor';

const Impl = lazy(() => import('./CodeEditor').then((m) => ({ default: m.CodeEditor })));

/** The code editor, downloaded after the page is shown; until then the code is displayed as plain text. */
export function LazyCodeEditor(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense fallback={<pre className="mono h-full overflow-auto whitespace-pre p-3 ps-12 text-[13px] leading-[1.55] text-text ltr">{props.value}</pre>}>
      <Impl {...props} />
    </Suspense>
  );
}
