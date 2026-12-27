import { REFERENCE_BORDERS } from '@features/sheet/utils/referenceColor';

export function ReferenceFrames({ marks }: { marks: string }) {
  if (marks === '') return null;
  return marks.split(' ').map((mark, index) => {
    const [color, edges = ''] = mark.split(':');
    return (
      <span
        key={index}
        aria-hidden="true"
        data-reference={color}
        className={[
          'pointer-events-none absolute inset-0',
          REFERENCE_BORDERS[Number(color)],
          edges.includes('t') ? 'border-t-2' : '',
          edges.includes('r') ? 'border-r-2' : '',
          edges.includes('b') ? 'border-b-2' : '',
          edges.includes('l') ? 'border-l-2' : '',
        ].join(' ')}
      />
    );
  });
}
