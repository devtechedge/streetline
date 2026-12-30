import * as THREE from 'three';

export interface DisposeOptions {
  skipTextures?: ReadonlySet<THREE.Texture>;
  skipMaterials?: ReadonlySet<THREE.Material>;
  skipGeometries?: ReadonlySet<THREE.BufferGeometry>;
}

/**
 * Safely disposes non-shared geometries, materials, and canvas textures inside an Object3D subtree.
 * Skips any resource explicitly listed in the skip sets or flagged with `userData.shared === true`.
 */
export function disposeObject3D(root: THREE.Object3D | null | undefined, options: DisposeOptions = {}): {
  geometriesDisposed: number;
  materialsDisposed: number;
  texturesDisposed: number;
} {
  let geometriesDisposed = 0;
  let materialsDisposed = 0;
  let texturesDisposed = 0;
  if (!root) return { geometriesDisposed, materialsDisposed, texturesDisposed };

  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  const disposeTextureMaybe = (tex: unknown) => {
    if (!tex || !(tex instanceof THREE.Texture)) return;
    if (seenTex.has(tex)) return;
    if (options.skipTextures?.has(tex)) return;
    if ((tex as THREE.Texture & { userData?: { shared?: boolean } }).userData?.shared) return;
    seenTex.add(tex);
    tex.dispose();
    texturesDisposed++;
  };

  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh & THREE.LineSegments & THREE.Points;
    const geo = anyObj.geometry;
    if (geo && !seenGeo.has(geo) && !options.skipGeometries?.has(geo) && !geo.userData?.shared) {
      seenGeo.add(geo);
      geo.dispose();
      geometriesDisposed++;
    }

    const rawMat = anyObj.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const mat of mats) {
      if (!mat || seenMat.has(mat) || options.skipMaterials?.has(mat) || mat.userData?.shared) {
        continue;
      }
      seenMat.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        if (key === 'envMap') continue;
        disposeTextureMaybe(record[key]);
      }
      mat.dispose();
      materialsDisposed++;
    }
  });

  return { geometriesDisposed, materialsDisposed, texturesDisposed };
}
