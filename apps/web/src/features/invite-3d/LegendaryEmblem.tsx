// Legendary multi-layered 3D Safqa Metallic Crest (translateZ depth stack + orbiting arcs + foil shimmer).
import type { Invite3DTheme } from './themes';

interface Props {
  theme: Invite3DTheme;
  ignited: boolean;
  onIgnite?: () => void;
}

export function LegendaryEmblem({ theme, ignited, onIgnite }: Props) {
  return (
    <button
      type="button"
      className={`inv3d-crest ${ignited ? 'is-ignited' : ''}`}
      onClick={onIgnite}
      aria-label="اضغط على رمز صفقة الأسطوري لفتح الدعوة"
      data-testid="legendary-emblem"
    >
      {/* Layer 0: Breathing Volumetric Aura */}
      <span className="inv3d-crest-aura" aria-hidden="true" />

      {/* Layer 1: Outer Engraved Rotating Gold Medallion Ring */}
      <span className="inv3d-crest-ring-outer" aria-hidden="true">
        <span className="inv3d-crest-gem g-n" />
        <span className="inv3d-crest-gem g-e" />
        <span className="inv3d-crest-gem g-s" />
        <span className="inv3d-crest-gem g-w" />
      </span>

      {/* Layer 2: Counter-Rotating 3D Orbital Light Arcs */}
      <span className="inv3d-crest-orbit orbit-a" aria-hidden="true">
        <i className="inv3d-comet" />
      </span>
      <span className="inv3d-crest-orbit orbit-b" aria-hidden="true">
        <i className="inv3d-comet" />
      </span>

      {/* Layer 3: Heavy Beveled Metallic Coin Rim Stack */}
      <span className="inv3d-crest-rim rim-1" aria-hidden="true" />
      <span className="inv3d-crest-rim rim-2" aria-hidden="true" />
      <span className="inv3d-crest-rim rim-3" aria-hidden="true" />

      {/* Layer 4: Embossed Metallic Phoenix Medallion Core + Holographic Foil Sweep */}
      <span className="inv3d-crest-core" aria-hidden="true">
        <img
          src="/brand/safqa-mark-512.webp"
          alt="رمز صفقة الأسطوري"
          className="inv3d-crest-mark"
          width={76}
          height={76} decoding="async"
        />
        <span className="inv3d-crest-shimmer" />
      </span>

      {/* Layer 5: Floating Prestige Seal Tag */}
      <span className="inv3d-crest-crown" aria-hidden="true">
        {theme.badgeIcon}
      </span>
    </button>
  );
}
