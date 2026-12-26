import { useEffect, useMemo, useState } from 'react';
import type { CsvChoice, CsvPreview } from '@/features/csv/services/parseCsv';
import { startCsvPreview, type PreviewRequest } from '@/features/csv/services/startCsvPreview';

interface Answered {
  request: PreviewRequest;
  preview: CsvPreview;
}

export function useCsvPreview(file: File | null, { encoding, delimiter }: CsvChoice) {
  const [answered, setAnswered] = useState<Answered | null>(null);
  const request = useMemo(
    () => file && { file, choice: { encoding, delimiter } },
    [file, encoding, delimiter],
  );

  useEffect(() => {
    if (!request) return;
    return startCsvPreview(request, (preview) => setAnswered({ request, preview }));
  }, [request]);

  const reading = request !== null && answered?.request !== request;
  const sameFile = answered !== null && answered.request.file === file;
  return { reading, preview: sameFile ? answered.preview : null };
}
