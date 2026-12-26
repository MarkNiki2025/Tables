import type { CellMark } from '@/sheet/grid/selection';

function edgeClasses(edges: string): string[] {
  return [
    edges.includes('t') ? 'border-t-2' : '',
    edges.includes('r') ? 'border-r-2' : '',
    edges.includes('b') ? 'border-b-2' : '',
    edges.includes('l') ? 'border-l-2' : '',
  ];
}

export function CellSelection({ mark, cutEdges }: { mark: CellMark; cutEdges: string }) {
  const [kind, edges = ''] = mark.split(' ');
  return (
    <>
      {mark !== '' && (
        <span
          aria-hidden="true"
          className={[
            'pointer-events-none absolute inset-0 border-selection',
            kind === 'selected' ? 'bg-selection/10' : '',
            ...edgeClasses(edges),
          ].join(' ')}
        />
      )}
      {cutEdges !== '' && (
        <span
          aria-hidden="true"
          data-cut
          className={[
            'pointer-events-none absolute inset-0.5 border-dashed border-selection',
            ...edgeClasses(cutEdges),
          ].join(' ')}
        />
      )}
    </>
  );
}
