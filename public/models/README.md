# Custom 3D Models

TooweyPicker automatically loads `/models/asaro.glb` when you select **Head** above the 3D viewport (auto-centered, scaled, and shaded with the 4-light shader).

## Bundled Model

- **`public/models/asaro.glb`**: Exported from `FacetedHead.blend` (`Asaro`, `DEars`, `DBase`; 19,270 triangles, ~973 KB binary GLB, `+Z` forward, `+Y` up).

**License:** [Asaro Head](https://cults3d.com/en/3d-model/art/asaro-head) by AgentSCAD, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Full notice: `public/licenses/AsaroHead-CC-BY-SA-4.0.txt`. If you replace the model, update that notice and the credits in `web/src/windows/settings/WindowPage.tsx`.

## Replacing or Importing Custom Models

Replace `public/models/asaro.glb` with any `.glb` file, or **drag-and-drop** any `.glb`, `.gltf`, `.obj`, or `.stl` file directly onto the 3D viewport at runtime (or click **Import** above it).
