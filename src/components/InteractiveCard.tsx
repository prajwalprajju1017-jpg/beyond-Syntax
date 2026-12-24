import React, { useRef, useState } from 'react';

interface InteractiveCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  tiltIntensity?: number;
  glowColor?: string;
  active?: boolean;
  asButton?: boolean;
}

export const InteractiveCard: React.FC<InteractiveCardProps> = ({
  children,
  className = '',
  tiltIntensity = 5,
  glowColor = 'rgba(34, 211, 238, 0.16)',
  active = false,
  onMouseMove,
  onMouseLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState({ x: 50, y: 50, hovering: false });
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * 100;
      const py = ((e.clientY - rect.top) / rect.height) * 100;
      setSpot({ x: px, y: py, hovering: true });

      if (tiltIntensity > 0) {
        const nx = (px - 50) / 50; // -1 to 1
        const ny = (py - 50) / 50; // -1 to 1
        setTilt({
          rx: -ny * tiltIntensity,
          ry: nx * tiltIntensity,
        });
      }
    }
    onMouseMove?.(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    setSpot((prev) => ({ ...prev, hovering: false }));
    setTilt({ rx: 0, ry: 0 });
    onMouseLeave?.(e);
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transform:
          tiltIntensity > 0 && spot.hovering
            ? `perspective(900px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateY(-2px)`
            : 'perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)',
        transition: spot.hovering
          ? 'transform 120ms ease-out, border-color 200ms ease, box-shadow 200ms ease'
          : 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1), border-color 200ms ease, box-shadow 200ms ease',
      }}
      className={`relative overflow-hidden ${active ? 'ring-1 ring-cyan-400/50' : ''} ${className}`}
      {...rest}
    >
      {/* Dynamic cursor-tracking spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: spot.hovering || active ? 1 : 0,
          background: `radial-gradient(380px circle at ${spot.x}% ${spot.y}%, ${glowColor}, transparent 65%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
};
