export const CELL_ERRORS = ['#DIV/0!', '#REF!', '#NAME?', '#VALUE!', '#CYCLE!'] as const;

export type CellError = (typeof CELL_ERRORS)[number];

export type FormulaProblem =
  | { code: 'FORMULA_TOO_LONG' }
  | { code: 'FORMULA_TOO_DEEP' }
  | { code: 'FORMULA_SYNTAX'; position: number };

export class FormulaProblemError extends Error {
  constructor(readonly problem: FormulaProblem) {
    super(problem.code);
  }
}

export function syntaxProblem(position: number): FormulaProblemError {
  return new FormulaProblemError({ code: 'FORMULA_SYNTAX', position });
}
