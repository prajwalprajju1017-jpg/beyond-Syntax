import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface AmbientCodeField3DProps {
  resolvedTheme?: 'dark' | 'light';
  intensity?: 'subtle' | 'normal';
  className?: string;
}

export const AmbientCodeField3D: React.FC<AmbientCodeField3DProps> = ({
  resolvedTheme = 'dark',
  intensity = 'normal',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 100);
    camera.position.z = 14;

    const isDark = resolvedTheme === 'dark';
    const particleOpacity = intensity === 'subtle' ? (isDark ? 0.38 : 0.25) : isDark ? 0.58 : 0.35;
    const wireOpacity = intensity === 'subtle' ? (isDark ? 0.08 : 0.06) : isDark ? 0.14 : 0.1;

    // 1. Star/Code-node particle cloud
    const particleCount = intensity === 'subtle' ? 140 : 220;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const palette = [
      new THREE.Color(isDark ? '#22d3ee' : '#0891b2'),
      new THREE.Color(isDark ? '#10b981' : '#059669'),
      new THREE.Color(isDark ? '#818cf8' : '#4f46e5'),
    ];

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 32;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 14 - 2;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const particleMat = new THREE.PointsMaterial({
      size: intensity === 'subtle' ? 0.085 : 0.11,
      vertexColors: true,
      transparent: true,
      opacity: particleOpacity,
      depthWrite: false,
    });

    const points = new THREE.Points(particleGeo, particleMat);
    scene.add(points);

    // 2. Floating background wireframe polyhedra
    const floaters: { mesh: THREE.Mesh; speedX: number; speedY: number; baseY: number; phase: number }[] = [];
    const floaterGeos = [
      new THREE.IcosahedronGeometry(1.5, 0),
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.TetrahedronGeometry(1.0, 0),
    ];

    const floaterConfigs = [
      { x: -9.5, y: 4.5, z: -4, geoIdx: 0, color: isDark ? 0x22d3ee : 0x0891b2 },
      { x: 10.2, y: -4.2, z: -5, geoIdx: 1, color: isDark ? 0x6366f1 : 0x4f46e5 },
      { x: -7.0, y: -5.4, z: -6, geoIdx: 2, color: isDark ? 0x10b981 : 0x059669 },
      { x: 8.5, y: 5.2, z: -7, geoIdx: 0, color: isDark ? 0x38bdf8 : 0x0284c7 },
    ];

    const createdMaterials: THREE.Material[] = [];
    floaterConfigs.forEach((cfg, idx) => {
      const mat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        wireframe: true,
        transparent: true,
        opacity: wireOpacity,
      });
      createdMaterials.push(mat);
      const mesh = new THREE.Mesh(floaterGeos[cfg.geoIdx], mat);
      mesh.position.set(cfg.x, cfg.y, cfg.z);
      scene.add(mesh);
      floaters.push({
        mesh,
        speedX: 0.0014 + idx * 0.0004,
        speedY: 0.002 + idx * 0.0005,
        baseY: cfg.y,
        phase: idx * 1.4,
      });
    });

    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      pointer.targetX = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.targetY = -(e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let frameId = 0;
    let tick = 0;
    const renderLoop = () => {
      tick += 0.012;
      pointer.x += (pointer.targetX - pointer.x) * 0.04;
      pointer.y += (pointer.targetY - pointer.y) * 0.04;

      camera.position.x = pointer.x * 1.1;
      camera.position.y = pointer.y * 0.7;
      camera.lookAt(0, 0, -2);

      if (!prefersReducedMotion) {
        points.rotation.y += 0.0006;
        points.rotation.x = Math.sin(tick * 0.25) * 0.04;
        floaters.forEach((f) => {
          f.mesh.rotation.x += f.speedX;
          f.mesh.rotation.y += f.speedY;
          f.mesh.position.y = f.baseY + Math.sin(tick + f.phase) * 0.45;
        });
      }

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(renderLoop);
    };

    renderLoop();

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      particleGeo.dispose();
      particleMat.dispose();
      floaterGeos.forEach((g) => g.dispose());
      createdMaterials.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [resolvedTheme, intensity]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden ${className}`}
    />
  );
};
