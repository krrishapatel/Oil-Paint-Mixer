# Oil Paint Mixer

**[Try it](https://krrishapatel.github.io/Oil-Paint-Mixer/)**

Give it a photo of a painting and the oil paints you own. It splits the painting into areas and tells you what to mix for each one, in parts.

- **Watch it painted:** paints your picture stroke by stroke, from a thin gray start to the details, using only colors your tubes can mix. Shows the piles in use, lets you drag to any moment, and saves a video.
- **Areas:** choose up to 18 piles. Each gets a number on the painting and a recipe such as `2 Yellow Ochre + 1 Ultramarine Blue`.
- **Any spot:** click the painting to get a recipe for the color there.
- **In your paints:** previews the painting using only the colors your tubes can make.
- **Light and dark:** shows the painting in grays, with black and white recipes for an underpainting.
- **Fix my pile:** photograph your mix next to something white. It cancels the room's lighting, tells you what's off, such as "too gray", and what to add.
- **Learns your paint:** every photo corrects how it thinks your tubes behave, so your recipes follow your own paint.
- **Painting plan:** what to paint first, and how much of each tube to squeeze out for your canvas size.
- **Mixing sheet:** prints the numbered painting and every recipe to keep by your easel.
- **Next tube:** suggests a paint that would bring your piles closer.
- **Your real paint:** photograph a tube once, or pick its colors yourself.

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

Paint mixes by absorbing and scattering light, which averaging screen colors can't show. This uses Kubelka-Munk theory across 31 wavelengths. Each color is described by two swatches: straight from the tube, and 1 part in 4 parts titanium white.

With the 9 starter tubes it compares 51,605 mixes, then fine-tunes the best ones, preferring fewer tubes and smaller numbers of parts.

The match percentage is 100 minus the CIEDE2000 color difference between the painting and the predicted mix, so 100% is identical and 0% is black against white.

A photo of a pile gives its color relative to the white beside it. The app then finds the smallest change to each tube's strength and absorption that explains every pile it has seen.

For the painting, big brushes go first and smaller ones only where the picture still looks off. Strokes follow the shapes, and thin paint lets the layer below show through, using the same theory.

## Results

**Paintings.** Tested on 60 public domain oil paintings from the Cleveland Museum of Art, split into 10 piles each. With the 9 starter tubes, the middle pile is a 99% predicted match, and 88% of piles are above 95%.

**Watch it painted.** On the same 60 paintings, the finished picture is typically a 96% match to the original, comparing small patches with the 9 starter tubes. A painting takes about 23,000 strokes.

**Mixing.** Tested against five measured mixtures of Old Holland oils (Cutajar et al., University of Oslo), using each paint's measured color and the best-fitting ratio. The model came within a color difference of 1.7 on average, and averaging screen colors came within 2.3.

**Fix my pile.** Tested in simulation with 20 painters whose tubes, measuring, room light and cameras all vary. Two fixes cut the color difference from 6.3 to 3.5.

| Simulated color difference (lower is better) | Start with no photos | Photograph each tube first |
| --- | --- | --- |
| As first mixed | 6.3 | 5.3 |
| After one fix | 4.0 | 3.8 |
| After two fixes | 3.5 | 3.4 |

```
node test/simulate.js
node test/simulate.js 20 90001 swatches
```

## References

- Kubelka and Munk (1931), light in paint layers
- Jakob and Hanika (2019), smooth reflectance curves from colors
- Hertzmann (1998), painting with brushstrokes of several sizes
- Wyman, Sloan and Shirley (2013), color matching functions
- Sharma, Wu and Dalal (2005), CIEDE2000
- [Cutajar et al.](https://zenodo.org/records/13359559), measured oil paints, used for testing

## Example paintings

Both are in the public domain, from Wikimedia Commons: [Girl with a Pearl Earring](https://commons.wikimedia.org/wiki/File:1665_Girl_with_a_Pearl_Earring.jpg) by Johannes Vermeer and [The Starry Night](https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg) by Vincent van Gogh.
