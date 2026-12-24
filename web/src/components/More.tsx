import type { ReactNode } from 'react';

/**
 * A line of small print that opens when asked. Panels keep one short fact in view and push the
 * reasoning, the rule and the numbers behind it — the screen stays readable, the explanation stays
 * one click away.
 */
export function More({ title = 'Подробнее', children }: { title?: string; children: ReactNode }) {
  return (
    <details className="more">
      <summary>{title}</summary>
      {children}
    </details>
  );
}
