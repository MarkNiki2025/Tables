import { z } from 'zod';
import { errorResponseSchema } from './errors.js';
import { cellPositionSchema } from './cell.js';
import type { LoggedOperation } from './operation.js';
import { secretTokenSchema } from './sharing.js';
import { sheetRoleSchema } from './sheet.js';

export const REALTIME_PATH = '/api/socket.io';
export const PRESENCE_COLOR_COUNT = 8;

export const handshakeSchema = z.union([
  z.strictObject({ token: z.string() }),
  z.strictObject({ shareToken: secretTokenSchema }),
]);

export const roleChangeSchema = z.strictObject({ role: sheetRoleSchema });

export const joinRequestSchema = z.strictObject({ sheetId: z.uuid() });

export const joinAnswerSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    version: z.int().nonnegative(),
    participantId: z.uuid(),
  }),
  z.strictObject({ ok: z.literal(false), error: errorResponseSchema }),
]);

export const selectionSchema = z
  .strictObject({ from: cellPositionSchema, to: cellPositionSchema })
  .refine(({ from, to }) => from.row <= to.row && from.column <= to.column);

export const selectionUpdateSchema = selectionSchema.nullable();

export const participantSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  color: z.int().nonnegative().lt(PRESENCE_COLOR_COUNT),
  selection: selectionUpdateSchema,
});

export const presenceSchema = z.array(participantSchema);

export const sheetClosedSchema = z.strictObject({ code: z.literal('NOT_FOUND') });

export type Handshake = z.infer<typeof handshakeSchema>;
export type RoleChange = z.infer<typeof roleChangeSchema>;
export type JoinRequest = z.infer<typeof joinRequestSchema>;
export type JoinAnswer = z.infer<typeof joinAnswerSchema>;
export type Selection = z.infer<typeof selectionSchema>;
export type Participant = z.infer<typeof participantSchema>;
export type SheetClosed = z.infer<typeof sheetClosedSchema>;

export interface ClientToServerEvents {
  join: (request: JoinRequest, answer: (result: JoinAnswer) => void) => void;
  selection: (selection: Selection | null) => void;
}

export interface ServerToClientEvents {
  operation: (operation: LoggedOperation) => void;
  presence: (participants: Participant[]) => void;
  closed: (reason: SheetClosed) => void;
  role: (change: RoleChange) => void;
}
