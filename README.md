# Oil Paint Mixer

**[Try it](https://krrishapatel.github.io/Oil-Paint-Mixer/)**

Give it a photo of a painting and the oil paints you own. It splits the painting into areas and tells you what to mix for each one, in parts.

- **Areas:** choose up to 18 piles. Each gets a number on the painting and a recipe such as `2 Yellow Ochre + 1 Ultramarine Blue`.
- **Any spot:** click the painting to get a recipe for the color there.
- **In your paints:** previews the painting using only the colors your tubes can make.
- **Light and dark:** shows the painting in grays, with black and white recipes for an underpainting.
- **Mixing sheet:** prints the numbered painting and every recipe to keep by your easel.
- **Next tube:** suggests a paint that would bring your piles closer.
- **Your real paint:** replace a tube's color with your own swatches.

Photos never leave your device.

## Run it

```
npm start
```

Then open http://127.0.0.1:4173. It needs Node and Python 3, with no packages to install.

```
npm test
```

## How it works

Paint mixes by absorbing and scattering light, so averaging screen colors gives the wrong answer. This uses Kubelka-Munk theory across 31 wavelengths. Each color is described by two swatches: straight from the tube, and 1 part in 4 parts titanium white.

With the 9 starter tubes it compares 51,605 mixes, then fine-tunes the best ones, preferring fewer tubes and smaller numbers of parts.

The built-in tube colors are estimates for ordinary artist-grade oils. Brands differ, so mix a small pile first and check it by eye.

## References

- Kubelka and Munk (1931), light in paint layers
- Jakob and Hanika (2019), smooth reflectance curves from colors
- Wyman, Sloan and Shirley (2013), color matching functions

## Example paintings

Both are in the public domain, from Wikimedia Commons: [Girl with a Pearl Earring](https://commons.wikimedia.org/wiki/File:1665_Girl_with_a_Pearl_Earring.jpg) by Johannes Vermeer and [The Starry Night](https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg) by Vincent van Gogh.
