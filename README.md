# Lace Atelier

Aplikasi web profesional untuk desain *seamless lace trim*, pola vektor (*vector pattern*), dan sintesis tekstur PBR *real-time* (WebGL2) dengan pratinjau *3D garment viewport* (Three.js).

## Dokumentasi Spesifikasi

Seluruh spesifikasi teknis, arsitektur, kontrak data, matematika geometri, dan rencana eksekusi 4 milestone tersedia di [SPEC.md](./SPEC.md).

## Rencana Milestone

1. **Milestone 1:** Core Engine, Normalized Store, Undo/Redo (Immer Patches), IndexedDB Auto-Save, & 2D Symmetry Canvas.
2. **Milestone 2:** Pro Curve Editor, Spatial Index (RBush), SVG Import, Hybrid Boolean (Clipper2), & Procedural Lace Generators (Scallop, Tulle, Path Stamp).
3. **Milestone 3:** WebGL2 5-Pass PBR Pipeline (Toroidal JFA SDF, Height, Scharr Normal, Pseudo-AO, Edge Alpha Dilation) & Live 3D Procedural Skirt Viewport.
4. **Milestone 4:** Production Export Engine (4K PBR ZIP + 16-bit Height PNG, Clean Clipped SVG), SVG Clipboard Interop, Custom `.glb`/`.obj` 3D Drop-In, `.laceproj` I/O, Command Palette, & Status Bar.
