/** Asks how far a wall or a street is, of only those that can be near. Hundreds of thousands of places ask. */
import { toLot, type Lot, type TownLayout } from './layout';
import { toStreet, type Street } from './streets';

/** Beyond this many metres all that counts is that it is far. */
const FAR = 7;
const CELL = 8;

interface Cell {
  readonly lots: readonly Lot[];
  readonly streets: readonly Pick<Street, 'points'>[];
}

export class Nearby {
  private readonly cells = new Map<number, Cell>();
  /** Who asks goes from place to place, mostly within one cell. */
  private last: Cell | null = null;
  private lastKey = NaN;
  private readonly pieces: readonly Pick<Street, 'points'>[];

  public constructor(private readonly layout: TownLayout) {
    this.pieces = layout.streets.flatMap(({ points }) => points.slice(1).map((point, i) => ({ points: [points[i], point] })));
  }

  private at(x: number, z: number): Cell {
    const [column, row] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const key = (column + 4096) * 8192 + row + 4096;
    if (key === this.lastKey) return this.last!;
    const known = this.cells.get(key) ?? this.look(column, row);
    this.cells.set(key, known);
    [this.last, this.lastKey] = [known, key];
    return known;
  }

  private look(column: number, row: number): Cell {
    const [cx, cz, within] = [(column + 0.5) * CELL, (row + 0.5) * CELL, FAR + CELL * Math.SQRT1_2];
    return { lots: this.layout.lots.filter((lot) => toLot(lot, cx, cz) <= within), streets: this.pieces.filter((piece) => toStreet([piece], cx, cz) <= within) };
  }

  /** Metres to the nearest wall; exact up to 7, more than that beyond. */
  public wall(x: number, z: number): number {
    let best = Infinity;
    for (const lot of this.at(x, z).lots) best = Math.min(best, toLot(lot, x, z));
    return best;
  }

  /** Metres to the nearest street or the plaza; negative on them. */
  public street(x: number, z: number): number {
    return toStreet(this.at(x, z).streets, x, z);
  }
}
