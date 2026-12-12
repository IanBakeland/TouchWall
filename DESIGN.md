# Design

How TouchWall looks and behaves: the public wall, the operator screens, and how a touch on
a real wall becomes a visual response. The particle image is a port of the designer's
TouchDesigner project `Particle_Web_Final.toe` (`/project1/particle_field`), which stays the
reference for the look. Its web is the same as ThreeToTouchDesigner's, whose DESIGN.md
documents the shader-level detail (forms, folds, filaments, motion timings); this file adds
what the TD file adds: material reveals, innovation words and bridges between hands. Where the
port differs from the TD file, see §12.

## 1. Design direction

An **ambient showcase for building materials** on a 7 × 3 m wall. From a distance it is a
calm, abstract image of light; when you touch it, the material under your hand gathers
into one sharp product.

- **The wall itself is the interface.** No screen to tap, no buttons: a hand on the wall
  is the only gesture. The LiDAR makes the whole surface touch-sensitive.
- **The hand reveals.** Touch turns the soft mixed image into one product; letting go gives
  it back to the flow.
- **Calm, never busy.** Everything fades and drifts; nothing flashes, pops or cuts. A touch
  builds up over about a second, and the wall forgives jitter in the sensor.
- **Material first.** The only colours come from the 213 product photos.
- **Two audiences, two interfaces.** Visitors see only the particles and the phone zone
  tags; the QR code to join with a phone is printed next to the wall. The operator gets a separate, clearly technical layer that is
  never shown during normal operation.

## 2. The particle image

A black wall, 6 m wide in the simulation (its height follows the screen), filled by
400 000 particles:

- **Forms** (5): large gaussian clouds, each showing one product photo mapped across it,
  drifting, breathing and tilting slowly. Every 20 s each form dissolves into another
  photo.
- **Edge dust and ambient currents**: particles stream from the forms' edges and a faint web
  drifts across the whole wall.
- **Depth and folds**: forms have volume and 3D turbulence. A fabric-like fold texture is
  lit from the top left.
- **Sprites**: each particle is a tiny lit sphere, 2.4 px at 1280 px wide.
- **Grade**: vibrance, a soft S-curve, slight warmth, then a soft bloom.
- **Photo contrast**: every photo's product tones are stretched to the full range when
  loading, and a photo's background is dimmed next to its product (read from the cut-out),
  so white products on white studio backgrounds keep their shape instead of reading as a
  flat white cloud.

On top of the web, a particle layer and a text layer answer the hands:

- **Material reveal** (480 000 particles shared by all hands): the cut-out of one product,
  about 1.7 m, just above the hand, built up over ~3 s, with volume: each product's depth
  map shades it and gives it a little relief. Once in place, its particles settle on their
  spot. Now and then part of it gathers into the product's short name, in its own colours,
  and melts back. The particles stream in from the web along a few curved paths; the wall
  behind the silhouette darkens softly and grainily, so the material reads clearly without
  cutting a hole. A material stays where it formed: a hand that moves on to another spot
  leaves it to flow back and forms a new one there.
- **Innovation words** (clean text drawn on the GPU, lowercase): every word glides slowly
  along its own gently bending curve, entering past one edge of the wall and leaving past
  another, the text bent along its path and tinted a little by the web around it. A held
  material's own name fades in just above it and stays while it is held; its two most
  related innovations enter from the edges one by one. When nobody touches the wall, up to
  three names drift through, each timed to arrive in the web cloud that is about to show
  that product. Other words fade away while they pass a material, and a soft halo keeps a
  name readable on a light material.
- **Bridges**: two held hands within reach of each other are joined by a bright band of
  web particles, which grows in and fades when one lets go.

The materials and bridges share one physics model with the web: a spring to the target, a slow curl-noise
flow, repulsion from dense spots (read from a small blurred density image of the last
frame) and a wake behind a moving hand.

The simulation's 6 m width does not need to match the real wall: touches arrive as 0..1 of
the image, so they always land at the right spot. `Wall Width` in the panel (**H**) can be
set to the physical width (e.g. 7) if forms should have their real size in metres; they then
look smaller relative to the image.

## 3. Colour system

| Role | Value | Where |
|---|---|---|
| Background | `#000000` | wall, setup screens |
| Content | the product photos (25 A@W categories) | `public/photos/` |
| Accent | `#0072B6` Belgium blue (Pantone 300) | phone selection, the place on the fallback phone page; operator: current target, current stage, touch rings, calibrated area, debug panel bar |
| Text | `#FFFFFF` titles, `#8C8C8C` labels (`--muted`) | overlay, operator screens |
| Operator status | `#3FAE6A` ok, `#E0523A` problem / outside, `#5C5C5C` not yet | checklist, verify counts, rings outside the image |
| Panels | black at 72–78 % with a 3 px accent bar | debug panel (right bar) |

The accent stays a detail on the public wall. On the operator screens it marks "this is
active / this is the calibrated area". Red is only used on operator screens, never on the
public wall.

**Colour pipeline** (unchanged, see ThreeToTouchDesigner DESIGN.md §4): raw JPEG values in, raw
values out, no sRGB conversion, no tone mapping.

## 4. Material categories

25 Architect@Work subcategories (for example *Ceilings*, *Decorative panels*, *Façade and
exterior cladding*, *Fixed lighting*, *Soft flooring*, *Wall coverings*), 213 photos in
`public/photos/`, listed in `photos.csv` (id, file, group, exhibitor, title) and `groups.csv`
(group id, name, first photo, count). Photos are sorted by group, so a category is a range of
photo ids; the shader relies on that. Add photos by editing the files; no code change
(max 25 groups).

## 5. Typography

All interface text uses **Helvetica** (`'Helvetica Neue', Helvetica, Arial`):

- Public overlay (zone tags): bold uppercase titles, light running text, wide
  letter spacing for small labels; size `clamp(11px, 0.85vw, 22px)` so it reads on a laptop
  and on a 7 m wall.
- Operator screens: the same family on canvas, sized from the image width (1.2 %, 12–28 px):
  a small bold uppercase header ("TOUCHWALL · OPERATOR" and the four stages), large
  centred instructions, muted key hints at the bottom.
- Debug panel: monospace (`ui-monospace, Menlo`), 12 px, aligned columns.
- Particle text (the name hidden in a material): bold Helvetica, uppercase, the short wall
  name, rendered once into a texture and written by the particles; long names get a smaller
  size so they fit.
- Innovation words: bold Helvetica, lowercase, off-white tinted by the web (*Concept Web
  Tint*), 24 cm slices on the wall; drifting words at 55 % opacity, a material's own name at
  85 %.

## 6. Information on the wall

There are no separate "information cards". Material information appears in two places,
both from ThreeToTouchDesigner:

- **Zone tags** on the wall: the category in bold uppercase, for a phone that picked a
  subcategory. No zone number: in user tests "ZONE 03" meant nothing to visitors. They sit
  just above their zone and fade with it. A
  picked product gets no HTML tag: its name appears above the material, the same as for a
  touch, so the wall has one text style for materials.
- **On the phone**: the A@W visitor site (AAW_QR_Site, its own DESIGN.md), which the printed
  QR code opens. It shows each pick by its name (as the tag writes it) and its place on the wall
  ("Now on the wall, left"): `ZONE_PLACES` in `config.js`, from where each slot sits across
  the image (`ZONE_SLOTS`). Without internet the QR code opens `phone.html` instead: a grid
  of category cards (first photo under a dark gradient; selected = blue) and a product list
  with thumbnail, title and exhibitor.

The **QR code** is not on the wall: it is printed (`npm run qr-pdf`, an A4 PDF with the code,
"Scan the code with your phone camera." and the link), so the image has nothing on top of
it. **U** hides the zone tags.

## 7. Interaction feedback

A LiDAR touch is handled exactly like the mouse in TouchDesigner, so it has the same
feel:

| Moment | What the visitor sees | Why |
|---|---|---|
| Hand lands | After ~0.1 s (two lidar revolutions) the touch counts; the formation builds over 1.2 s (`attack`) | Confirmation rejects stray reflections; the fade hides the delay |
| Hand rests | The web gathers around it with filaments flowing out of the hand; a product in the colour you touched streams in as a sharp cut-out with volume (its name now and then); its own name fades in above it and related words glide in from the edges | TD's reveal and concepts |
| Hand on a floating word | That innovation is chosen: the hand shows one of its materials | script_reveal + script_concepts |
| Two hands near each other | A bright bridge of particles joins them; each material brings its related words | script_connect |
| A phone picks a product | That exact product forms as a material at the phone's zone, with its name above it and related words, calmly like a touch there (no energy wave); it stays while the product's page is open on the phone and flows back when the visitor leaves it | §12 *Added* |
| Hand moves | The formation follows with a 0.25 s soft delay (`followLag`) | Smooths sensor jitter (±4 mm) without feeling slow |
| Fast swipe | The formation trails behind and catches up | The tracker keeps the touch up to 8 m/s |
| Hand briefly hidden (another hand in front) | Nothing changes for 0.2 s | Dropout hold in the tracker |
| Hand lifts | The web formation dissolves over 2.5 s (`release`); the material and its words stay 7 s (`reveal.tapHold`), then flow back into the web | One tap is enough: nobody has to keep a hand on the wall |
| Touch close to someone else's material | The web reacts, but no second material forms until the first has 2 s left (`reveal.gap`, `reveal.takeOver`) | Materials and their names never overlap |
| Several people | One formation each, up to 8; a new touch takes the weakest slot, so a newcomer always gets a response | TD slot logic |
| Leaning on the wall | Nothing | Blobs wider than 35 cm are ignored |
| Touch outside the projected image | Nothing | The calibrated zone filters it |
| Sensor unplugged | Formations dissolve normally; the wall keeps flowing | All touches are released on loss |

## 8. Operator interface

One 2D canvas over the wall (`src/ops/`), black and opaque during setup, transparent in
debug mode, faded out (1.2 s) in live mode. Each screen has the same frame: header with the
four stages at the top centre (current one in blue), instructions in the middle, a scan
view near the bottom, and key hints at the bottom.

- **Setup**: a checklist: LiDAR bridge, Sensor (port · Hz · points), Empty wall, Calibration,
  Particles. Each value is green when OK, red with a plain-language problem, grey while
  waiting.
- **Calibrate**: four crosshair targets 10 % in from the image corners, numbered 1–4
  clockwise from the top left. The current one is blue, with a thick ring that fills while the
  hand is held. Captured ones are white with a dot; the rest are grey. The instruction names
  the corner ("Hold a flat hand on target 2 (top right) until the ring is full"); errors appear
  in red below it.
- **Verify**: the image border (blue) and a 10 % grid; a blue ring with `#id x, y` under
  every live touch (grey while held); a green count of touches on the image, red when one
  is outside.
- **Scan view** (all operator screens): the wall from the front as the lidar sees it: the
  lidar (white square), 1 m grid, learnt background (grey dots), new points (white), touches
  (blue ring inside the image, red outside), ignored blobs (grey ring, "ignored: too wide"),
  and the calibrated area (blue outline).
- **Debug (D)**: on top of the live particles: rings under touches, a small scan view top
  right, and a monospace panel bottom right with stage, LiDAR status, sensor, wall learning,
  corners, every touch (coordinates, points, width, held/outside), fps, particle count and
  the keys.
- **Offline dot**: in live mode, when the LiDAR has been unavailable for 5 s, a small
  pulsing blue dot appears bottom right. A passing operator notices it; visitors see a dot.

## 8a. The launcher (desktop app)

The selection screen of **Architect@Work Experience** (`electron/launcher/`): an operator chooses which
experience this computer shows. It is a tool, not an attraction, so it uses the ARCHITECT@WORK
identity at its plainest (brand book 2024) and nothing of the particle look.

- **Colour:** black `#000000` background, white `#FFFFFF` text, `#8C8C8C` for descriptions and labels,
  `#2A2A2A` hairlines. One accent, Belgium blue `#0072B6` (as the operator screens): the chosen
  experience while it starts, the focus ring. Errors in `#E0523A` (operator status). No gradients,
  shadows, glass or transparency; the brand combines black and white with one colour at a time.
- **Typography:** Helvetica (`'Helvetica Neue', Helvetica, Arial`). The A@W logo is typographic: bold,
  capitals, two lines with tight fixed leading, left aligned, top left. Title *Choose an experience* in
  Light at 32–56 px (scales with the window). Experience names Bold 24 px; descriptions Regular 15 px
  (line height 1.45); labels 12–13 px capitals with 0.08 em tracking. The tagline *architect meets
  innovations* in the footer, lower case as in the brand book.
- **Layout and spacing:** everything aligned left on an 8 px unit; page margins 40 × 56 px; three equal
  columns with 32 px gaps (one column, visual beside the text, under 1100 px). Each experience: a
  visual in the brand's **8 / 5** ratio (its stacked-cards proportion), a hairline with the number
  (01–03) and its input (LiDAR + distance sensor, Phones, Kinect v2 or Webcam), the name, two lines of
  text and one button. No cards with borders or backgrounds: the hairline and the image make the group.
- **Visuals:** a still of each experience itself (`wall.jpg`, `portal.jpg`, `hallway.jpg`, 800 × 500),
  taken from the running pages; no illustrations.
- **Components:** one button style: a 1 px white outline, square corners, bold label; hover fills it
  white with black text; disabled grey while an experience runs; the one starting turns blue with
  *Starting…*. Below the columns a status line (*Hallway is starting… ⌘ ⇧ L returns here.* + **Stop**)
  under a blue hairline, or an error under a red one: what happened, the experience's last log lines and
  **Open its settings and logs**.
- **Interaction:** click or **1 · 2 · 3** starts; the launcher hides once the experience has drawn its
  first frame and comes back when it ends (closed, **⌘/Ctrl + Shift + L**, or failed). One experience at
  a time: the other buttons are disabled meanwhile. **F11** full screen. No animation or transitions:
  the state changes, the screen says so.
- **Icon** (`electron/launcher/icon.svg`, rendered by `npm run launcher-icon`): the A@W symbol ("A" over
  "@W", bold, left aligned) in white on black, over three bars for the three experiences, the third in
  Belgium blue. A rounded square on the macOS icon grid (824 of 1024 px); `.icns`, `.ico` (16–256 px)
  and a 1024 px `.png` (window icon) come from the same drawing. The separate apps keep Electron's icon.

## 9. Public-facing interface

In live mode visitors see only the particle wall and the phone zone tags (the QR code is
printed). No cursor feedback, no touch rings, no status text, no error messages: if the
LiDAR fails, the wall keeps flowing as an ambient image until it is back. Error text
(`#message`) appears only for problems that stop the wall itself (no WebGPU, GPU reset).

## 10. Motion

All motion goes through the shader's damped spring or eased fades, on `time` rather than the
frame count. TouchWall adds two motions of its own: the operator canvas fading into the
wall (1.2 s ease-out, off under `prefers-reduced-motion`) and the offline dot pulsing every
2 s (also off under reduced motion). Calibration rings fill linearly with hold time, so
the operator can see how long to hold.

## 11. Accessibility

- The canvas has `role="img"` and a description that mentions touching the wall; the status
  line is a live region; zone tags are `aria-live`.
- No flashing: the fastest public change is a fade of about a second.
- The whole wall is the touch target; any spot, any hand size, several people at once.
- Operator screens rely on colour *and* shape and text (filled dot = done, ring progress,
  "OUTSIDE" in words, checklist values in words).
- Limit: the wall image has no non-visual equivalent; touching needs reach up to the
  calibrated area (consider the lower part of the wall for wheelchair users when placing the
  image).

## 12. Differences from the TouchDesigner file

The port follows `Particle_Web_Final.toe` line by line where it can. These are the deliberate
differences; add to this list when you add one.

**Left out**

- `phone_link` (a WebSocket to a `/live` page that does not exist, broadcast waves). Phones
  keep TouchWall's own zone system (§6). Its *forced photo id* idea is kept: a product picked
  on a phone is a hand at its zone that forms exactly that product (see *Added*).
- The presence / call-to-action text (`glsl_cta`, the "caught" text). TouchWall has its own
  call to touch (the web opens for someone the distance sensor sees, README §1, and *Added*).
- `glsl_labels` (opacity 0 in the TD file) and the label branches of the particle shaders.
- `geo_connect`: it is not rendered in the TD file, so the link age, energy and photo ids it
  needs are not computed. The bridges themselves are drawn by the web, as in TD.
- `Revealedgeturb` and `Revealbend`: parameters that no shader reads.

**Changed**

- The material reveal forms faster: formation time 2 s and travel time 1 s (TD: 5 s and
  1.8 s), so the material is complete about 3 s after a touch instead of ~7 s. Both are in
  the panel (**H**) under *Material Reveal*.
- The camera stays centred. The TD file has a frozen camera offset; here it would shift the
  particles away from where the touches land on the wall.
- The text arrays hold one coverage channel (8-bit red) instead of RGBA: a quarter of the
  memory, same shapes.
- The density image is one blur pass at 192 × 80 instead of TD's blur chain: the same
  smooth "where is it crowded" image, not bit-identical.
- Blur sizes (bloom) are TD filter sizes in pixels of a 1280 px wide image, mapped to
  a gaussian sigma; the softness is close, not identical.
- With *Material Reveal* off, its simulation is skipped instead of running invisibly.
- The colour match (`_matchPid`): TD reads the graded web image back from the GPU and
  averages it within 0.45 m of the hand. Here the same colour is worked out on the CPU from
  the web's forms (every form's weight times the colour its photo shows there, both photos
  while a form crossfades) at 9 points of that disc (`webColour()` in `materials.js`), so
  nothing has to be read back from the GPU. Close, not pixel-identical (no grade, no
  turbulence). The match itself against `colors.csv` is TD's.

**Added**

- One tap is enough: a touch keeps its material (and words) for 7 s after the hand left
  (`reveal.tapHold`, *Stay After Touch*), at the spot of the touch. In TD the material
  starts flowing back as soon as the hand leaves.
- No overlapping materials: a touch closer than one material size (`reveal.gap`, *Min Gap*)
  to another touch's material forms none, so the two images and their names never lie on
  top of each other. Only in that material's last 2 s (`reveal.takeOver`, *Take Over Last*)
  does a hand that is still there get its own. Its particles still react as usual.
- Photo contrast in the web: each photo's product tones are stretched to the full range on
  load (`field.photoContrast`, 2nd..98th percentile, at most 3x, the white studio background
  ignored), and the photo's background is dimmed next to the product using the cut-out's
  alpha (`field.photoBackground` 0.35, *Photo Background*; 1 = TD's colours).

- A product picked on a phone forms exactly that product as a material reveal at its zone,
  with its words, as if a hand touched there (TD's *ForcedPid*). Touches and phones share
  the reveal's 4 material slots (TD's slot logic: when all are busy, a new one takes the slot
  that has flowed back the furthest). Picking another product lets the old one flow back and
  forms the new one. A product stays while its page is open on the phone (`zones.productHold`
  0); leaving the page (back, the map) clears it and it lets go like a hand. When all six
  zones are busy, a new product pick takes the zone held longest (`server/zoneSessions.js`;
  in TD a 7th phone waits).
- A product pick forms calmly: the filter event's energy wave (a ring pushing outward,
  springs that overshoot and swirl) is off for products (`zones.productEnergy` 0, *Product
  Energy* in the panel; 1 = TD's burst). A subcategory pick keeps TD's wave.

- The call to touch (asked for by the user; `src/wall/invite.js`): when the ESP32 distance
  sensor sees someone arrive, the web opens for 5 s in front of the sensor. The `open` uniform
  of `particles.wgsl` (x, y, strength, radius) pushes the targets of the particles inside a
  ragged rim out past it, so the springs open the hole and close it again at the particles'
  own speed; nothing else in the web changes. The instruction inside is HTML on top
  (`overlay.js`, `#invite` in `style.css`): Helvetica bold capitals, so it does not read as one more
  innovation word; those fade while they pass through the hole. It is not a hand: no
  material, no bridges. A material standing where the hole opens moves aside, out past the
  rim (with its name and bridges), eased like the web's springs, and back when it closes
  (`network.js`).
