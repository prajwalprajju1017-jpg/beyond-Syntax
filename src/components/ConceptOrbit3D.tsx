import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Boxes,
  Compass,
  Cpu,
  Dna,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AstTreeNode, AstTreeResult } from '../types';

export interface ConceptNode3D {
  id: string;
  label: string;
  badge?: string;
  description?: string;
  color?: string;
  metric?: string;
  status?: 'locked' | 'learning' | 'mastered';
  masteryPercent?: number;
  relatedIds?: string[];
  prerequisiteIds?: string[];
  dependentIds?: string[];
  orderIndex?: number;
  newlyCompleted?: boolean;
}

export type ModelPreset3D = 'core' | 'lattice' | 'helix';

interface ConceptOrbit3DProps {
  nodes: ConceptNode3D[];
  selectedId?: string | null;
  onSelectNode?: (node: ConceptNode3D) => void;
  astTree?: AstTreeResult | null;
  selectedAstId?: string | null;
  collapsedAstIds?: string[];
  onSelectAstNode?: (node: AstTreeNode) => void;
  onModeChange?: (mode: ModelPreset3D) => void;
  resolvedTheme?: 'dark' | 'light';
  heightClass?: string;
  initialPreset?: ModelPreset3D;
  compact?: boolean;
  caption?: string;
  liveStatus?: 'connecting' | 'live' | 'offline' | 'error';
  overallProgressPercent?: number;
}

const AST_KIND_COLORS: Record<AstTreeNode['kind'], string> = {
  module: '#22d3ee', // cyan
  definition: '#a78bfa', // violet
  control: '#f59e0b', // amber
  statement: '#38bdf8', // sky
  expression: '#10b981', // emerald
  symbol: '#fb7185', // rose
};

const DEFAULT_COLORS = [
  '#22d3ee', // cyan
  '#f59e0b', // amber
  '#818cf8', // indigo
  '#10b981', // emerald
  '#a78bfa', // violet
  '#38bdf8', // sky
  '#fb7185', // rose
  '#34d399', // teal
];

function getVisibleAstNodes(
  tree: AstTreeResult | null | undefined,
  collapsedIds: string[]
): AstTreeNode[] {
  if (!tree || !tree.valid || tree.nodes.length === 0) return [];
  const collapsed = new Set(collapsedIds);
  const byId = new Map<string, AstTreeNode>();
  for (const n of tree.nodes) byId.set(n.id, n);

  const isHidden = (node: AstTreeNode): boolean => {
    let curParent = node.parentId;
    while (curParent) {
      if (collapsed.has(curParent)) return true;
      curParent = byId.get(curParent)?.parentId ?? null;
    }
    return false;
  };

  return tree.nodes.filter((n) => !isHidden(n));
}

export const ConceptOrbit3D: React.FC<ConceptOrbit3DProps> = ({
  nodes,
  selectedId,
  onSelectNode,
  astTree,
  selectedAstId,
  collapsedAstIds = [],
  onSelectAstNode,
  onModeChange,
  resolvedTheme = 'dark',
  heightClass = 'h-[360px] sm:h-[410px]',
  initialPreset = 'core',
  compact = false,
  caption = 'Drag to rotate · Scroll to zoom · Click any 3D node',
  liveStatus,
  overallProgressPercent,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<ModelPreset3D>(initialPreset);
  const [autoRotate, setAutoRotate] = useState(true);
  const [hoveredInfo, setHoveredInfo] = useState<{
    badge: string;
    metric?: string;
    label: string;
    description?: string;
    x: number;
    y: number;
  } | null>(null);
  const [webglReady, setWebglReady] = useState(true);

  const selectedIdRef = useRef<string | null | undefined>(selectedId);
  const selectedAstIdRef = useRef<string | null | undefined>(selectedAstId);
  const autoRotateRef = useRef(autoRotate);
  const onSelectRef = useRef(onSelectNode);
  const onSelectAstRef = useRef(onSelectAstNode);
  const zoomTargetRef = useRef(compact ? 8.4 : 7.8);
  const resetSignalRef = useRef(0);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    selectedAstIdRef.current = selectedAstId;
  }, [selectedAstId]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    onSelectRef.current = onSelectNode;
  }, [onSelectNode]);

  useEffect(() => {
    onSelectAstRef.current = onSelectAstNode;
  }, [onSelectAstNode]);

  const handleSetPreset = (next: ModelPreset3D) => {
    setPreset(next);
    setHoveredInfo(null);
    onModeChange?.(next);
  };

  const handleZoom = (delta: number) => {
    zoomTargetRef.current = Math.max(4.5, Math.min(13.5, zoomTargetRef.current + delta));
  };

  const handleReset = () => {
    zoomTargetRef.current = compact ? 8.4 : 7.8;
    resetSignalRef.current += 1;
  };

  const visibleAstCount = getVisibleAstNodes(astTree, collapsedAstIds).length;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return;
    }

    setWebglReady(true);
    const width = container.clientWidth || 520;
    const height = container.clientHeight || 380;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    camera.position.set(0, preset === 'lattice' ? 0.3 : 0.65, zoomTargetRef.current);

    const isDark = resolvedTheme === 'dark';
    scene.add(new THREE.AmbientLight(isDark ? 0xdbeafe : 0xffffff, isDark ? 0.72 : 1.0));
    const keyLight = new THREE.DirectionalLight(0x22d3ee, isDark ? 1.5 : 1.1);
    keyLight.position.set(5, 6, 6);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x10b981, isDark ? 2.0 : 1.3, 18);
    rimLight.position.set(-5, -3, 3);
    scene.add(rimLight);
    const accentLight = new THREE.PointLight(0x818cf8, isDark ? 1.4 : 0.9, 18);
    accentLight.position.set(3, -4, -3);
    scene.add(accentLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    // Subtle ambient particle dust
    const pCount = 90;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const r = 3.8 + Math.random() * 2.8;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pPos[i * 3 + 1] = r * Math.cos(ph) * 0.7;
      pPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const pGeo = track(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = track(
      new THREE.PointsMaterial({
        color: isDark ? 0x38bdf8 : 0x0284c7,
        size: 0.032,
        transparent: true,
        opacity: isDark ? 0.35 : 0.25,
      })
    );
    rootGroup.add(new THREE.Points(pGeo, pMat));

    interface PickableItem {
      kind: 'concept' | 'ast';
      id: string;
      badge: string;
      metric?: string;
      label: string;
      description?: string;
      mesh: THREE.Mesh;
      halo?: THREE.Mesh;
      basePos: THREE.Vector3;
      baseScale: number;
      newlyCompleted?: boolean;
      concept?: ConceptNode3D;
      ast?: AstTreeNode;
    }

    const pickables: PickableItem[] = [];
    const pickableMeshes: THREE.Mesh[] = [];
    const sphereGeo = track(new THREE.SphereGeometry(0.24, 24, 24));
    const boxGeo = track(new THREE.BoxGeometry(0.36, 0.36, 0.36));
    const octGeo = track(new THREE.OctahedronGeometry(0.28, 0));
    const haloGeo = track(new THREE.RingGeometry(0.32, 0.4, 32));

    const safeNodes = nodes.length > 0 ? nodes : [{ id: 'core', label: 'No Concepts Yet' }];
    const activeEdges: { a: THREE.Mesh; b: THREE.Mesh; mat: THREE.LineBasicMaterial; isHighlight: boolean }[] = [];

    const addLine = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      colorHex: number,
      opacity: number,
      aMesh?: THREE.Mesh,
      bMesh?: THREE.Mesh
    ) => {
      const geo = track(new THREE.BufferGeometry().setFromPoints([from, to]));
      const mat = track(new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity }));
      const line = new THREE.Line(geo, mat);
      rootGroup.add(line);
      if (aMesh && bMesh) activeEdges.push({ a: aMesh, b: bMesh, mat, isHighlight: false });
      return line;
    };

    const makeNodeMesh = (
      geo: THREE.BufferGeometry,
      hex: string,
      opts: { locked?: boolean; mastered?: boolean; scale?: number; pos: THREE.Vector3 }
    ) => {
      const color = new THREE.Color(hex);
      const mat = track(
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: opts.mastered ? 0.72 : opts.locked ? 0.1 : 0.44,
          metalness: opts.locked ? 0.1 : 0.35,
          roughness: opts.locked ? 0.7 : 0.22,
          transparent: Boolean(opts.locked),
          opacity: opts.locked ? 0.52 : 1,
        })
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(opts.pos);
      mesh.scale.setScalar(opts.scale ?? 1);
      rootGroup.add(mesh);

      const haloMat = track(
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: opts.mastered ? 0.55 : opts.locked ? 0.12 : 0.34,
        })
      );
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.copy(opts.pos);
      halo.scale.setScalar(opts.scale ?? 1);
      rootGroup.add(halo);
      return { mesh, halo };
    };

    // =====================================================
    // MODE 1: CONCEPT CORE — Centered Relationship Map
    // Selected concept at (0,0,0), Prerequisites LEFT,
    // Dependents RIGHT, Other related concepts outer ring
    // =====================================================
    if (preset === 'core') {
      const centerNode =
        safeNodes.find((n) => n.id === selectedIdRef.current) || safeNodes[0];
      const prereqSet = new Set(centerNode.prerequisiteIds || []);
      const depSet = new Set(centerNode.dependentIds || []);
      const relatedSet = new Set(centerNode.relatedIds || []);

      const prereqs = safeNodes.filter((n) => n.id !== centerNode.id && prereqSet.has(n.id));
      const deps = safeNodes.filter((n) => n.id !== centerNode.id && depSet.has(n.id));
      const others = safeNodes.filter(
        (n) => n.id !== centerNode.id && !prereqSet.has(n.id) && !depSet.has(n.id)
      );

      // Draw subtle coordinate ring guides
      const innerRingGeo = track(new THREE.RingGeometry(2.12, 2.15, 64));
      const innerRingMat = track(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isDark ? 0.14 : 0.2,
        })
      );
      const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
      innerRing.rotation.x = Math.PI / 2;
      rootGroup.add(innerRing);

      // Signature Concept Core centerpiece: wireframe icosahedron shell + dual tilted orbital rings
      const coreOuterGeo = track(new THREE.IcosahedronGeometry(1.15, 1));
      const coreOuterMat = track(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          wireframe: true,
          transparent: true,
          opacity: isDark ? 0.34 : 0.42,
        })
      );
      const coreOuter = new THREE.Mesh(coreOuterGeo, coreOuterMat);
      rootGroup.add(coreOuter);

      const gyroAGeo = track(new THREE.TorusGeometry(1.52, 0.014, 12, 90));
      const gyroAMat = track(
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.48 })
      );
      const gyroA = new THREE.Mesh(gyroAGeo, gyroAMat);
      gyroA.rotation.x = Math.PI / 2.6;
      gyroA.rotation.y = 0.4;
      rootGroup.add(gyroA);

      const gyroBGeo = track(new THREE.TorusGeometry(1.88, 0.011, 12, 90));
      const gyroBMat = track(
        new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0.36 })
      );
      const gyroB = new THREE.Mesh(gyroBGeo, gyroBMat);
      gyroB.rotation.x = -Math.PI / 3.2;
      gyroB.rotation.z = 0.55;
      rootGroup.add(gyroB);

      // Center concept node (glowing octahedron crystal inside the wireframe shell)
      const cColor =
        centerNode.color ||
        (centerNode.status === 'mastered'
          ? '#10b981'
          : centerNode.status === 'locked'
          ? '#64748b'
          : '#22d3ee');
      const cPos = new THREE.Vector3(0, 0, 0);
      const cObj = makeNodeMesh(octGeo, cColor, {
        mastered: centerNode.status === 'mastered',
        locked: centerNode.status === 'locked',
        scale: 1.95,
        pos: cPos,
      });
      cObj.mesh.userData = { pickIndex: pickables.length };
      pickableMeshes.push(cObj.mesh);
      pickables.push({
        kind: 'concept',
        id: centerNode.id,
        badge: `${centerNode.badge || 'SELECTED'} · CENTER`,
        metric: centerNode.metric,
        label: centerNode.label,
        description: centerNode.description,
        mesh: cObj.mesh,
        halo: cObj.halo,
        basePos: cPos,
        baseScale: 1.55,
        newlyCompleted: centerNode.newlyCompleted,
        concept: centerNode,
      });

      // Prerequisites arc on LEFT (x < 0) — amber lines into center
      prereqs.forEach((node, i) => {
        const spread = prereqs.length === 1 ? 0 : (i / (prereqs.length - 1) - 0.5) * 1.4;
        const pos = new THREE.Vector3(-2.35, spread * 1.5, Math.sin(spread) * 0.6);
        const obj = makeNodeMesh(
          sphereGeo,
          node.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
          {
            mastered: node.status === 'mastered',
            locked: node.status === 'locked',
            scale: 1.05,
            pos,
          }
        );
        addLine(pos, cPos, 0xf59e0b, 0.72, obj.mesh, cObj.mesh);
        obj.mesh.userData = { pickIndex: pickables.length };
        pickableMeshes.push(obj.mesh);
        pickables.push({
          kind: 'concept',
          id: node.id,
          badge: `PREREQUISITE · ${node.badge || ''}`,
          metric: node.metric,
          label: node.label,
          description: node.description,
          mesh: obj.mesh,
          halo: obj.halo,
          basePos: pos,
          baseScale: 1.05,
          newlyCompleted: node.newlyCompleted,
          concept: node,
        });
      });

      // Dependents / advanced arc on RIGHT (x > 0) — emerald lines out of center
      deps.forEach((node, i) => {
        const spread = deps.length === 1 ? 0 : (i / (deps.length - 1) - 0.5) * 1.4;
        const pos = new THREE.Vector3(2.35, spread * 1.5, -Math.sin(spread) * 0.6);
        const obj = makeNodeMesh(
          sphereGeo,
          node.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
          {
            mastered: node.status === 'mastered',
            locked: node.status === 'locked',
            scale: 1.05,
            pos,
          }
        );
        addLine(cPos, pos, 0x10b981, 0.72, cObj.mesh, obj.mesh);
        obj.mesh.userData = { pickIndex: pickables.length };
        pickableMeshes.push(obj.mesh);
        pickables.push({
          kind: 'concept',
          id: node.id,
          badge: `UNLOCKS · ${node.badge || ''}`,
          metric: node.metric,
          label: node.label,
          description: node.description,
          mesh: obj.mesh,
          halo: obj.halo,
          basePos: pos,
          baseScale: 1.05,
          newlyCompleted: node.newlyCompleted,
          concept: node,
        });
      });

      // Other related / curriculum concepts on outer back ring
      others.forEach((node, i) => {
        const angle = (i / Math.max(1, others.length)) * Math.PI * 1.25 - Math.PI * 0.625;
        const pos = new THREE.Vector3(
          Math.sin(angle) * 2.5,
          Math.cos(angle * 2) * 0.7 + (i % 2 === 0 ? 1.15 : -1.15),
          -1.65 - Math.cos(angle) * 0.5
        );
        const isRelated = relatedSet.has(node.id);
        const obj = makeNodeMesh(
          sphereGeo,
          node.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
          {
            mastered: node.status === 'mastered',
            locked: node.status === 'locked',
            scale: isRelated ? 0.92 : 0.76,
            pos,
          }
        );
        if (isRelated) {
          addLine(cPos, pos, 0x38bdf8, 0.42, cObj.mesh, obj.mesh);
        }
        obj.mesh.userData = { pickIndex: pickables.length };
        pickableMeshes.push(obj.mesh);
        pickables.push({
          kind: 'concept',
          id: node.id,
          badge: isRelated ? `RELATED · ${node.badge || ''}` : node.badge || 'CONCEPT',
          metric: node.metric,
          label: node.label,
          description: node.description,
          mesh: obj.mesh,
          halo: obj.halo,
          basePos: pos,
          baseScale: isRelated ? 0.92 : 0.76,
          newlyCompleted: node.newlyCompleted,
          concept: node,
        });
      });
    }

    // =====================================================
    // MODE 2: AST LATTICE — Real Hierarchical Source Code Tree
    // Translucent wireframe lattice enclosure + distinct geometry per AST kind
    // =====================================================
    if (preset === 'lattice') {
      // Signature subtle wireframe lattice frame framing the real AST tree
      const cageGeo = track(new THREE.BoxGeometry(6.8, 4.8, 2.2));
      const cageEdges = track(new THREE.EdgesGeometry(cageGeo));
      const cageMat = track(
        new THREE.LineBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: isDark ? 0.14 : 0.22,
        })
      );
      rootGroup.add(new THREE.LineSegments(cageEdges, cageMat));

      const visible = getVisibleAstNodes(astTree, collapsedAstIds);
      if (visible.length > 0) {
        const byDepth = new Map<number, AstTreeNode[]>();
        let maxDepth = 0;
        for (const n of visible) {
          if (n.depth > maxDepth) maxDepth = n.depth;
          const arr = byDepth.get(n.depth) || [];
          arr.push(n);
          byDepth.set(n.depth, arr);
        }

        const meshById = new Map<string, THREE.Mesh>();
        const posById = new Map<string, THREE.Vector3>();
        const depthSpacing = maxDepth > 0 ? Math.min(1.15, 4.2 / maxDepth) : 1;
        const yTop = (maxDepth * depthSpacing) / 2;

        for (const n of visible) {
          const siblings = byDepth.get(n.depth) || [n];
          const idx = siblings.indexOf(n);
          const xSpan = Math.min(6.4, Math.max(2.0, siblings.length * 0.95));
          const x =
            siblings.length === 1 ? 0 : (idx / (siblings.length - 1) - 0.5) * xSpan;
          const y = yTop - n.depth * depthSpacing;
          const z = (idx % 2 === 0 ? 1 : -1) * Math.min(0.9, n.depth * 0.14);
          const pos = new THREE.Vector3(x, y, z);
          posById.set(n.id, pos);

          const geo =
            n.kind === 'module' || n.kind === 'control'
              ? octGeo
              : n.kind === 'definition' || n.kind === 'statement'
              ? boxGeo
              : sphereGeo;
          const scale =
            n.kind === 'module'
              ? 1.15
              : n.kind === 'definition'
              ? 0.95
              : n.kind === 'control'
              ? 0.92
              : n.kind === 'statement'
              ? 0.82
              : n.kind === 'expression'
              ? 0.72
              : 0.58;

          const obj = makeNodeMesh(geo, AST_KIND_COLORS[n.kind] || '#22d3ee', {
            mastered: n.id === selectedAstIdRef.current,
            scale,
            pos,
          });
          meshById.set(n.id, obj.mesh);

          obj.mesh.userData = { pickIndex: pickables.length };
          pickableMeshes.push(obj.mesh);
          pickables.push({
            kind: 'ast',
            id: n.id,
            badge: `AST · ${n.type.toUpperCase()}`,
            metric: n.line ? `L${n.line}` : undefined,
            label: n.label,
            description: n.codeLine || `${n.childCount} child node(s)`,
            mesh: obj.mesh,
            halo: obj.halo,
            basePos: pos,
            baseScale: scale,
            ast: n,
          });
        }

        // Parent -> Child structural branches
        for (const n of visible) {
          if (!n.parentId) continue;
          const fromPos = posById.get(n.parentId);
          const toPos = posById.get(n.id);
          const aMesh = meshById.get(n.parentId);
          const bMesh = meshById.get(n.id);
          if (fromPos && toPos) {
            addLine(fromPos, toPos, 0x38bdf8, 0.48, aMesh, bMesh);
          }
        }
      }
    }

    // =====================================================
    // MODE 3: MASTERY HELIX — True Ascending 3D Learning Spiral
    // Beginner (bottom) → Advanced (top), size & glow = mastery
    // =====================================================
    if (preset === 'helix') {
      const ordered = [...safeNodes].sort(
        (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
      );
      const count = ordered.length;
      const spinePoints: THREE.Vector3[] = [];
      const counterPoints: THREE.Vector3[] = [];

      ordered.forEach((node, idx) => {
        const t = count <= 1 ? 0.5 : idx / (count - 1);
        const angle = t * Math.PI * 3.0;
        const radius = 1.9;
        const y = -2.0 + t * 4.0;
        const pos = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        const opp = new THREE.Vector3(-Math.cos(angle) * radius, y, -Math.sin(angle) * radius);
        spinePoints.push(pos);
        counterPoints.push(opp);

        const mastery = Math.max(0, Math.min(100, node.masteryPercent ?? 0));
        const nodeScale = 0.72 + (mastery / 100) * 0.85;
        const hex =
          node.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];

        const obj = makeNodeMesh(sphereGeo, hex, {
          mastered: node.status === 'mastered',
          locked: node.status === 'locked',
          scale: nodeScale,
          pos,
        });

        // Horizontal progress rung across helix diameter (vibrant per-node color)
        const rungColor = new THREE.Color(hex).getHex();
        addLine(pos, opp, rungColor, mastery > 0 ? 0.62 : 0.28);

        obj.mesh.userData = { pickIndex: pickables.length };
        pickableMeshes.push(obj.mesh);
        pickables.push({
          kind: 'concept',
          id: node.id,
          badge: `STAGE ${idx + 1} · ${node.badge || ''}`,
          metric: `${mastery}%`,
          label: node.label,
          description: node.description,
          mesh: obj.mesh,
          halo: obj.halo,
          basePos: pos,
          baseScale: nodeScale,
          newlyCompleted: node.newlyCompleted,
          concept: node,
        });
      });

      if (spinePoints.length >= 2) {
        const curveA = new THREE.CatmullRomCurve3(spinePoints);
        const curveB = new THREE.CatmullRomCurve3(counterPoints);
        const tubeA = track(new THREE.TubeGeometry(curveA, 72, 0.04, 10, false));
        const tubeB = track(new THREE.TubeGeometry(curveB, 72, 0.032, 10, false));
        const matA = track(
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.78 })
        );
        const matB = track(
          new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.65 })
        );
        rootGroup.add(new THREE.Mesh(tubeA, matA), new THREE.Mesh(tubeB, matB));
      }
    }

    // Pointer interaction
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(-99, -99);
    let isDragging = false;
    let dragDistance = 0;
    let lastPointer = { x: 0, y: 0 };
    const rotVelocity = { x: 0, y: 0 };
    const targetRot = { x: preset === 'lattice' ? 0.08 : 0.16, y: 0.0 };
    let hoveredIndex = -1;
    let lastResetSignal = resetSignalRef.current;

    const canvas = renderer.domElement;
    canvas.style.touchAction = 'none';

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragDistance = 0;
      lastPointer = { x: e.clientX, y: e.clientY };
      updatePointer(e.clientX, e.clientY);
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
      if (!isDragging) return;
      const dx = e.clientX - lastPointer.x;
      const dy = e.clientY - lastPointer.y;
      dragDistance += Math.abs(dx) + Math.abs(dy);
      lastPointer = { x: e.clientX, y: e.clientY };
      targetRot.y += dx * 0.009;
      targetRot.x = Math.max(-1.1, Math.min(1.1, targetRot.x + dy * 0.007));
      rotVelocity.x = dy * 0.0018;
      rotVelocity.y = dx * 0.0022;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && dragDistance < 6 && hoveredIndex >= 0) {
        const picked = pickables[hoveredIndex];
        if (picked?.kind === 'concept' && picked.concept) {
          onSelectRef.current?.(picked.concept);
        } else if (picked?.kind === 'ast' && picked.ast) {
          onSelectAstRef.current?.(picked.ast);
        }
      }
      isDragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    };

    const onPointerLeave = () => {
      isDragging = false;
      hoveredIndex = -1;
      pointerNdc.set(-99, -99);
      setHoveredInfo(null);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      handleZoom(e.deltaY > 0 ? 0.55 : -0.55);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 10 && h > 10) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let time = 0;
    const tempVec = new THREE.Vector3();

    const animate = () => {
      time += 0.015;

      if (resetSignalRef.current !== lastResetSignal) {
        lastResetSignal = resetSignalRef.current;
        targetRot.x = preset === 'lattice' ? 0.08 : 0.16;
        targetRot.y = 0;
        rotVelocity.x = 0;
        rotVelocity.y = 0;
      }

      camera.position.z += (zoomTargetRef.current - camera.position.z) * 0.08;

      if (!isDragging) {
        targetRot.y += rotVelocity.y;
        targetRot.x = Math.max(-1.1, Math.min(1.1, targetRot.x + rotVelocity.x));
        rotVelocity.x *= 0.92;
        rotVelocity.y *= 0.92;
        if (autoRotateRef.current) {
          targetRot.y += preset === 'lattice' ? 0.0018 : preset === 'helix' ? 0.005 : 0.003;
        }
      }

      rootGroup.rotation.y += (targetRot.y - rootGroup.rotation.y) * 0.1;
      rootGroup.rotation.x += (targetRot.x - rootGroup.rotation.x) * 0.1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      const nextHovered = hits.length > 0 ? (hits[0].object.userData.pickIndex as number) : -1;
      if (nextHovered !== hoveredIndex) {
        hoveredIndex = nextHovered;
        canvas.style.cursor = hoveredIndex >= 0 ? 'pointer' : isDragging ? 'grabbing' : 'grab';
      }

      pickables.forEach((item, idx) => {
        const bob = Math.sin(time * 1.5 + idx) * (preset === 'lattice' ? 0.03 : 0.06);
        item.mesh.position.y = item.basePos.y + bob;
        if (item.halo) {
          item.halo.position.set(item.mesh.position.x, item.mesh.position.y, item.mesh.position.z);
          item.halo.lookAt(camera.position);
        }

        const isSelected =
          item.kind === 'ast'
            ? selectedAstIdRef.current === item.id
            : selectedIdRef.current === item.id;
        const isHovered = hoveredIndex === idx;
        const pulse = item.newlyCompleted ? 0.18 + Math.sin(time * 7.0) * 0.12 : 0;
        const targetS =
          item.baseScale * (isSelected ? 1.28 : isHovered ? 1.18 : 1.0) + pulse;
        item.mesh.scale.lerp(new THREE.Vector3(targetS, targetS, targetS), 0.16);
        if (item.halo) {
          item.halo.scale.lerp(
            new THREE.Vector3(targetS * (isSelected ? 1.2 : 1.0), targetS * (isSelected ? 1.2 : 1.0), 1),
            0.16
          );
        }
      });

      if (hoveredIndex >= 0 && pickables[hoveredIndex]) {
        const item = pickables[hoveredIndex];
        item.mesh.getWorldPosition(tempVec);
        tempVec.project(camera);
        const w = container.clientWidth || 520;
        const h = container.clientHeight || 380;
        const x = Math.max(85, Math.min(w - 85, (tempVec.x * 0.5 + 0.5) * w));
        const y = Math.max(58, Math.min(h - 32, (-tempVec.y * 0.5 + 0.5) * h - 20));
        setHoveredInfo({
          badge: item.badge,
          metric: item.metric,
          label: item.label,
          description: item.description,
          x,
          y,
        });
      } else {
        setHoveredInfo(null);
      }

      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [nodes, astTree, collapsedAstIds, preset, resolvedTheme, selectedId]);

  const presetItems: { id: ModelPreset3D; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'core', label: 'Concept Core', icon: Cpu },
    { id: 'lattice', label: 'AST Lattice', icon: Boxes },
    { id: 'helix', label: 'Mastery Helix', icon: Dna },
  ];

  return (
    <div className="relative w-full max-w-full min-w-0 rounded-2xl border border-slate-200/80 dark:border-slate-800/90 bg-gradient-to-br from-slate-100/90 via-white/80 to-cyan-50/40 dark:from-[#0B121B]/95 dark:via-[#0E1722]/90 dark:to-[#0A131C]/95 backdrop-blur-md overflow-hidden select-none">
      {/* Top Bar: Distinct Mode Switcher & Camera Controls */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 px-2.5 sm:px-3 py-2 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/60 dark:bg-[#0D1520]/80 min-w-0 max-w-full">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#090F17] border border-slate-300/60 dark:border-slate-800 w-full sm:w-auto max-w-full overflow-x-auto no-scrollbar">
          {presetItems.map((item) => {
            const Icon = item.icon;
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSetPreset(item.id)}
                className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-medium flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            title={autoRotate ? 'Pause 3D rotation' : 'Resume 3D rotation'}
            className="p-2 sm:p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
          >
            {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-0.9)}
            title="Zoom in"
            className="p-2 sm:p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(0.9)}
            title="Zoom out"
            className="p-2 sm:p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Reset 3D camera"
            className="p-2 sm:p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mode-Specific Compact Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 border-b border-slate-200/50 dark:border-slate-800/60 bg-white/40 dark:bg-[#0A111A]/60 text-[10px] font-mono text-slate-500 dark:text-slate-400">
        {preset === 'core' && (
          <>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" />Mastered</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400" />Learning</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-500" />Not Started</span>
            <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-amber-400" />Prerequisite → Center</span>
            <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-emerald-400" />Center → Unlocks</span>
          </>
        )}
        {preset === 'lattice' && (
          <>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400" />Module</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 bg-violet-400" />Def/Class</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" />If/Loop</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 bg-sky-400" />Statement</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" />Expr/Call</span>
          </>
        )}
        {preset === 'helix' && (
          <>
            <span className="inline-flex items-center gap-1">Bottom → Top: Beginner to Advanced</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" />Mastered (Large Glow)</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400" />In Progress</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-500" />Not Started</span>
          </>
        )}
      </div>

      {/* 3D WebGL Viewport */}
      <div className={`relative w-full ${heightClass}`}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(34,211,238,0.12),rgba(99,102,241,0.05)_45%,transparent_72%)]"
        />

        {preset === 'lattice' && (!astTree || !astTree.valid || visibleAstCount === 0) ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-400 p-6 text-center">
            <Boxes className="w-7 h-7 text-cyan-400/70" />
            <div className="font-medium text-slate-300">
              {astTree?.error || 'No Python source code AST loaded yet.'}
            </div>
            <div className="text-[11px] text-slate-500 max-w-xs">
              Run a Python program in Code Studio to visualise its real Abstract Syntax Tree structure here.
            </div>
          </div>
        ) : webglReady ? (
          <div ref={mountRef} className="w-full h-full" />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-400 p-6 text-center">
            <Compass className="w-7 h-7 text-cyan-400 animate-spin" />
            <span>Interactive 3D canvas requires WebGL support.</span>
          </div>
        )}

        {hoveredInfo && (
          <div
            style={{
              left: `${hoveredInfo.x}px`,
              top: `${hoveredInfo.y}px`,
              transform: 'translate(-50%, -100%)',
            }}
            className="pointer-events-none absolute z-30 px-3 py-1.5 rounded-lg bg-slate-900/95 dark:bg-[#0B1117]/95 border border-cyan-400/40 shadow-lg backdrop-blur-md text-left min-w-[140px] max-w-[230px]"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-cyan-400">
              <span className="truncate">{hoveredInfo.badge}</span>
              {hoveredInfo.metric && <span>{hoveredInfo.metric}</span>}
            </div>
            <div className="text-xs font-semibold text-white truncate">{hoveredInfo.label}</div>
            {hoveredInfo.description && (
              <div className="text-[10px] text-slate-300 line-clamp-2 mt-0.5">
                {hoveredInfo.description}
              </div>
            )}
          </div>
        )}

        {/* Bottom HUD */}
        <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 dark:bg-[#0B1117]/75 border border-slate-200/70 dark:border-slate-800/80 backdrop-blur-xs truncate">
            <Maximize2 className="w-3 h-3 text-cyan-500 shrink-0" />
            <span className="truncate">{caption}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-full bg-white/80 dark:bg-[#0B1117]/75 border border-slate-200/70 dark:border-slate-800/80 font-mono text-[10px] text-cyan-600 dark:text-cyan-400 shrink-0">
            {liveStatus && preset !== 'lattice' && (
              <span className="inline-flex items-center gap-1">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveStatus === 'live'
                      ? 'bg-emerald-400 animate-pulse'
                      : liveStatus === 'offline'
                      ? 'bg-amber-400'
                      : 'bg-slate-400'
                  }`}
                />
                <span
                  className={
                    liveStatus === 'live'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : liveStatus === 'offline'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {liveStatus === 'live'
                    ? 'LIVE'
                    : liveStatus === 'offline'
                    ? 'OFFLINE'
                    : liveStatus === 'error'
                    ? 'RETRYING'
                    : 'SYNCING'}
                </span>
              </span>
            )}
            {preset === 'lattice' ? (
              <span>AST: {visibleAstCount} nodes</span>
            ) : typeof overallProgressPercent === 'number' ? (
              <span>Overall: {overallProgressPercent}%</span>
            ) : (
              <span>{nodes.length} Nodes</span>
            )}
          </span>
        </div>
      </div>
    </div>
  );
};
