import generated from '../config/simulator.generated.json';
import type { SimulatorConfig } from './world/types';

/** The rules the library ships with, made from the YAML files in `config/`, with the peoples of Ilondar. */
export const DEFAULT_CONFIG = generated as unknown as SimulatorConfig;
