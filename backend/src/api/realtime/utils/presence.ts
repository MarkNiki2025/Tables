import { PRESENCE_COLOR_COUNT, type Participant, type Selection } from '@gridly/shared/contracts';

interface Person {
  id: string;
  userId: string;
  name: string;
}

interface PresentPerson extends Participant {
  userId: string;
}

const COLORS = Array.from({ length: PRESENCE_COLOR_COUNT }, (_, color) => color);

export class Presence {
  private readonly sheets = new Map<string, Map<string, PresentPerson>>();

  enter(sheetId: string, person: Person): void {
    const people = this.sheets.get(sheetId) ?? new Map<string, PresentPerson>();
    const color = chooseColor([...people.values()], person.userId);
    people.set(person.id, { ...person, color, selection: null });
    this.sheets.set(sheetId, people);
  }

  select(sheetId: string, participantId: string, selection: Selection | null): boolean {
    const person = this.sheets.get(sheetId)?.get(participantId);
    if (!person) return false;
    person.selection = selection;
    return true;
  }

  leave(sheetId: string, participantId: string): boolean {
    const people = this.sheets.get(sheetId);
    if (!people?.delete(participantId)) return false;
    if (people.size === 0) this.sheets.delete(sheetId);
    return true;
  }

  close(sheetId: string): void {
    this.sheets.delete(sheetId);
  }

  list(sheetId: string): Participant[] {
    const people = this.sheets.get(sheetId)?.values() ?? [];
    return [...people].map(({ id, name, color, selection }) => ({ id, name, color, selection }));
  }
}

function chooseColor(people: PresentPerson[], userId: string): number {
  const own = people.find((person) => person.userId === userId);
  if (own) return own.color;

  const colorByUser = new Map(people.map((person) => [person.userId, person.color]));
  const uses = COLORS.map(
    (color) => [...colorByUser.values()].filter((used) => used === color).length,
  );
  return uses.indexOf(Math.min(...uses));
}
