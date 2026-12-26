export class ClientLeftError extends Error {
  constructor() {
    super('The client closed the connection');
  }
}
