export const sheetRoom = (sheetId: string) => `sheet:${sheetId}`;

export const membersRoom = (sheetId: string) => `sheet:${sheetId}:members`;

export const memberRoom = (sheetId: string, userId: string) => `sheet:${sheetId}:member:${userId}`;

export const guestsRoom = (sheetId: string) => `sheet:${sheetId}:guests`;
