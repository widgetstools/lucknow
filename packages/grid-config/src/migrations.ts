/**
 * Layout migrations. A layout carries the schema version it was saved with; when the schema
 * changes, `LAYOUT_SCHEMA_VERSION` goes up by one and a step is added here that takes a layout
 * from the version before to it. Every layout read from outside the app (storage, files, MCP, the
 * assistant) goes through `parseLayout`, which runs the steps first, so old layouts keep opening.
 *
 * A step works on plain JSON and must not throw for anything the old schema allowed: it renames,
 * moves or fills in keys, and the schema check that follows says what is still wrong.
 */
import { LAYOUT_SCHEMA_VERSION } from './layout';

type Json = Record<string, unknown>;

/** Takes a layout of version `n` (the key) to version `n + 1`. */
export type Migration = (layout: Json) => Json;

/** The steps, by the version they start from. None yet: version 1 is the first. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export class LayoutVersionError extends Error {
  constructor(
    message: string,
    readonly version: number,
  ) {
    super(message);
    this.name = 'LayoutVersionError';
  }
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Brings a layout up to the current schema version. Anything that isn't an object, or has no
 * version, is returned as it is for the schema check to refuse. A layout from a newer version
 * throws `LayoutVersionError`: it can't be read safely, and saving over it would lose what is new.
 */
export function migrateLayout(input: unknown, steps: Readonly<Record<number, Migration>> = MIGRATIONS, target: number = LAYOUT_SCHEMA_VERSION): unknown {
  if (!isObject(input) || typeof input.schemaVersion !== 'number' || !Number.isInteger(input.schemaVersion)) return input;
  let layout = input;
  let version = input.schemaVersion;
  if (version > target) throw new LayoutVersionError(`This layout was saved by a newer version of Grid Studio (schema ${version}; this app reads up to ${target}). Update the app to open it.`, version);
  while (version < target) {
    const step = steps[version];
    if (!step) throw new LayoutVersionError(`No migration from layout schema ${version} to ${version + 1}.`, version);
    layout = { ...step(layout), schemaVersion: version + 1 };
    version++;
  }
  return layout;
}
