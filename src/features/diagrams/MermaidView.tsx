import { useEffect, useRef, useState } from 'react';

let seq = 0;
/** Renders Mermaid (sequence, ER, state) diagrams locally — mermaid is bundled and lazy-loaded, works offline. */
export function MermaidView({ code, dark }: { code: string; dark: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      const mermaid = (await import('mermaid')).default;
      mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'strict', fontFamily: 'IBM Plex Sans Arabic, sans-serif' });
      try {
        const { svg } = await mermaid.render('mm' + ++seq, code);
        if (alive && ref.current) { ref.current.innerHTML = svg; setErr(''); }
      } catch (e) { if (alive) setErr(String((e as Error).message || e)); }
    })();
    return () => { alive = false; };
  }, [code, dark]);
  return (
    <div className="h-full overflow-auto p-4" dir="ltr">
      {err && <pre className="mb-2 whitespace-pre-wrap text-[12px] text-danger">{err}</pre>}
      <div ref={ref} className="mermaid-host [&_svg]:mx-auto [&_svg]:max-w-full" data-mermaid-src={code} />
    </div>
  );
}
