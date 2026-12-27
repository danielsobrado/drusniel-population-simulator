/** Something the caller asked for cannot be done. `code` is stable, `message` is for people. */
export class SimulatorError extends Error {
  public constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'SimulatorError';
  }
}

/** The books do not balance: a fault of the simulation, never of the caller. */
export class ConsistencyError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ConsistencyError';
  }
}
