// Tiny event bus so any screen can ask the single <FxLayer/> (components/fx.tsx) for a confetti / hearts burst.
export type BurstKind = 'confetti' | 'hearts';
let listener: ((k: BurstKind) => void) | null = null;
export const onBurst = (f: (k: BurstKind) => void) => { listener = f; return () => { if (listener === f) listener = null; }; };
export const burst = (k: BurstKind) => listener?.(k);
