import { SimulatorError } from '../errors';
import { sha256Hex } from '../numeric/hash';
import type { MapIdentity, Settings } from './types';

/** An Azgaar "Full JSON" export; only the fields that `validate` checks are relied on. */
export type AzgaarDocument = Settings;

export interface AzgaarSource {
  readonly identity: MapIdentity;
  readonly document: AzgaarDocument;
}

function invalid(message: string): never {
  throw new SimulatorError('invalid_source', `Azgaar source invalid: ${message}`);
}

const positive = (value: unknown): boolean => typeof value === 'number' && value > 0;

function validate(document: AzgaarDocument): void {
  if (typeof document !== 'object' || document === null) invalid('document is not an object');
  const { info = {}, settings = {}, pack } = document;
  if (!positive(info.width) || !positive(info.height)) invalid('info.width/height must be positive');
  for (const key of ['populationRate', 'urbanization']) {
    if (!(Number(settings[key]) > 0)) invalid(`settings.${key} must be positive`);
  }
  if (typeof pack !== 'object' || pack === null) invalid('pack must be an object');
  for (const key of ['cells', 'burgs', 'states', 'provinces', 'cultures']) {
    if (!Array.isArray(pack[key]) || pack[key].length === 0) invalid(`pack.${key} must be a non-empty array`);
  }
  for (const key of ['routes', 'goods', 'markets']) {
    if (pack[key] != null && !Array.isArray(pack[key])) invalid(`pack.${key} must be an array`);
  }
  pack.cells.forEach((cell: Settings, index: number) => {
    if (cell?.i !== index) invalid(`pack.cells[${index}] has id ${cell?.i}; cells must be indexed by id`);
  });
}

/**
 * Reads a "Full JSON" export of Azgaar's Fantasy Map Generator. Give the text of the file to have its own
 * fingerprint; the document is never changed. A map cut down from an export says of which in `sourceFingerprint`.
 */
export function readAzgaarMap(
  source: string | AzgaarDocument,
  { mapId, name }: { mapId?: string; name?: string } = {}
): AzgaarSource {
  let document: AzgaarDocument;
  if (typeof source === 'string') {
    try {
      document = JSON.parse(source) as AzgaarDocument;
    } catch (error) {
      invalid(`JSON parse failed (${(error as Error).message})`);
    }
  } else {
    document = source;
  }
  validate(document);
  const { info } = document;
  return {
    document,
    identity: {
      mapId: mapId ?? String(info.mapId ?? info.mapName ?? 'map'),
      name: name ?? info.mapName ?? 'Unnamed map',
      sourceMapName: info.mapName ?? null,
      sourceFingerprint: document.sourceFingerprint ?? `sha256:${sha256Hex(typeof source === 'string' ? source : JSON.stringify(source))}`,
      azgaarVersion: info.version ?? null,
      seed: info.seed ?? null
    }
  };
}
