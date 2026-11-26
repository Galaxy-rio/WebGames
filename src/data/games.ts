import type { GameDefinition } from '../lib/game-library';
import { chroma } from '../games/chroma/info';
import { landroidExtended } from '../games/landroid-extended/info';
import { numberDefense } from '../games/number-defense/info';

// Each game owns its assets and copy. Add its definition here to list it in the hub.
export const games: readonly GameDefinition[] = [
  chroma,
  landroidExtended,
  numberDefense,
];
