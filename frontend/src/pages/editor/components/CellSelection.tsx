import type { CellMark } from '@/sheet/selection';

export function CellSelection({ mark }: { mark: CellMark }) {
  if (mark === '') return null;
  const [kind, edges = ''] = mark.split(' ');
  const classes = [
    'pointer-events-none absolute inset-0 border-selection',
    kind === 'selected' ? 'bg-selection/10' : '',
    edges.includes('t') ? 'border-t-2' : '',
    edges.includes('r') ? 'border-r-2' : '',
    edges.includes('b') ? 'border-b-2' : '',
    edges.includes('l') ? 'border-l-2' : '',
  ];
  return <span aria-hidden="true" className={classes.join(' ')} />;
}
