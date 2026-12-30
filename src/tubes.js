// Each tube is two swatches: straight from the tube, and 1 part mixed into 4 parts titanium white.
// These are estimates for ordinary artist-grade oils. Swap in your own swatches for a closer match.
const list = [
  ['white', 'Titanium White', 'whites', '#f6f4ee', null],
  ['lemon', 'Lemon Yellow', 'yellows', '#f0e130', '#f7f0a0'],
  ['cad-yellow', 'Cadmium Yellow', 'yellows', '#f4bf1c', '#f8dc8a'],
  ['naples', 'Naples Yellow', 'yellows', '#e3ba66', '#efdcb0'],
  ['cad-orange', 'Cadmium Orange', 'reds', '#e5762a', '#f0ae80'],
  ['cad-red', 'Cadmium Red', 'reds', '#d23a26', '#e59484'],
  ['alizarin', 'Alizarin Crimson', 'reds', '#5e1624', '#c07a90'],
  ['quin-rose', 'Quinacridone Rose', 'reds', '#b0254f', '#dc8cb0'],
  ['dioxazine', 'Dioxazine Purple', 'blues', '#2c1a3e', '#8872ac'],
  ['ultramarine', 'Ultramarine Blue', 'blues', '#2b2c86', '#8290c8'],
  ['cobalt', 'Cobalt Blue', 'blues', '#2f55a8', '#90aad6'],
  ['cerulean', 'Cerulean Blue', 'blues', '#3f82b3', '#9cc4dc'],
  ['prussian', 'Prussian Blue', 'blues', '#102f42', '#6a93b0'],
  ['phthalo-blue', 'Phthalo Blue', 'blues', '#0f2d52', '#5592c4'],
  ['viridian', 'Viridian', 'greens', '#1c4a40', '#84b8a8'],
  ['phthalo-green', 'Phthalo Green', 'greens', '#0b3b33', '#58ac98'],
  ['sap', 'Sap Green', 'greens', '#3f5424', '#a0ae78'],
  ['chromium', 'Chromium Oxide Green', 'greens', '#5b6b3a', '#a8b490'],
  ['ochre', 'Yellow Ochre', 'earths', '#b98a36', '#dcc190'],
  ['raw-sienna', 'Raw Sienna', 'earths', '#99692b', '#d3b184'],
  ['burnt-sienna', 'Burnt Sienna', 'earths', '#8a4428', '#cc9a82'],
  ['venetian', 'Venetian Red', 'earths', '#8a3b2e', '#c48c80'],
  ['raw-umber', 'Raw Umber', 'earths', '#5a4a38', '#a09688'],
  ['burnt-umber', 'Burnt Umber', 'earths', '#4a3022', '#9a8478'],
  ['ivory-black', 'Ivory Black', 'blacks', '#1e1b19', '#8a8a8c'],
  ['mars-black', 'Mars Black', 'blacks', '#1b1b1c', '#747476'],
  ['paynes', "Payne's Grey", 'blacks', '#2a3038', '#88909c'],
];
export const TUBES = list.map(([id, name, family, mass, tint]) => ({ id, name, family, mass, tint }));
export const STARTER = ['white', 'cad-yellow', 'ochre', 'cad-red', 'alizarin', 'ultramarine', 'burnt-sienna', 'burnt-umber', 'ivory-black'];
